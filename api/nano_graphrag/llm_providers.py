"""Fournisseurs LLM interchangeables pour le pipeline d'extraction.

Le projet SemanticRag (Enssib) passe par **Albert**, l'API de l'Etat operee par
la DINUM : les cles sont fournies par l'Enssib, la facturation est nulle, et le
choix est coherent avec un projet de recherche publique francaise.

OpenRouter reste disponible derriere la meme abstraction, au cas ou le
catalogue Albert ne suffirait pas a la campagne de comparaison multi-modeles.
Les deux sont compatibles avec le protocole OpenAI : seuls l'URL de base, la
cle et le nom du modele changent.

    from nano_graphrag.llm_providers import provider_functions
    best, cheap, embed = provider_functions()
    GraphRAG(best_model_func=best, cheap_model_func=cheap, embedding_func=embed)

Selection par variables d'environnement :
    LLM_PROVIDER      albert (defaut) | openrouter | openai
    ALBERT_API_KEY    cle fournie par l'Enssib
    ALBERT_BASE_URL   https://albert.api.etalab.gouv.fr/v1
    ALBERT_MODEL      modele de generation (defaut : gemma-4-31b-it)
    ALBERT_EMBEDDING_MODEL   defaut : bge-m3
"""
from __future__ import annotations

import asyncio
import os
import time
from typing import Callable

import numpy as np
from openai import APIConnectionError, APIStatusError, AsyncOpenAI, RateLimitError
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from ._utils import compute_args_hash, wrap_embedding_func_with_attrs
from .base import BaseKVStorage

# bge-m3 : modele d'embedding multilingue, dimension 1024, fenetre 8192 tokens.
# C'est le seul du catalogue Albert reellement adapte a un corpus francais.
ALBERT_EMBEDDING_DIM = 1024
ALBERT_EMBEDDING_MAX_TOKENS = 8192

_clients: dict[str, AsyncOpenAI] = {}
_client_loops: dict[str, int] = {}

# Registre carbone. Albert renvoie dans `usage.impacts` l'energie et les
# emissions de chaque requete ; nano-graphrag ne conserve que le texte. On
# accumule ici, par modele, pour que chaque graphe produit porte son empreinte
# - c'est la donnee d'impact que le projet SemanticRag doit documenter.
_carbon: dict[str, dict] = {}


def _record_usage(model: str, usage) -> None:
    if usage is None:
        return
    u = usage if isinstance(usage, dict) else usage.model_dump()
    impacts = u.get("impacts") or {}
    slot = _carbon.setdefault(
        model, {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0,
                "kWh": 0.0, "kgCO2eq": 0.0, "cached_hits": 0})
    slot["requests"] += 1
    slot["prompt_tokens"] += u.get("prompt_tokens") or 0
    slot["completion_tokens"] += u.get("completion_tokens") or 0
    slot["kWh"] += impacts.get("kWh") or 0.0
    slot["kgCO2eq"] += impacts.get("kgCO2eq") or 0.0


def carbon_ledger() -> dict[str, dict]:
    """Empreinte cumulee depuis le demarrage du processus, par modele."""
    return {k: dict(v) for k, v in _carbon.items()}


def reset_carbon_ledger() -> None:
    _carbon.clear()


def reset_clients() -> None:
    """Oublie les clients HTTP partages.

    AsyncOpenAI porte un client httpx lie a la boucle asyncio qui l'a cree.
    Un pilote qui appelle asyncio.run() document par document ferme cette
    boucle a chaque tour : le client cache leve alors « Event loop is closed »
    des le deuxieme document. A appeler avant chaque nouvelle boucle.
    """
    _clients.clear()
    _client_loops.clear()


def _provider() -> str:
    return os.environ.get("LLM_PROVIDER", "albert").lower()


def _client(provider: str | None = None) -> AsyncOpenAI:
    """Client partage par fournisseur, instancie a la demande."""
    provider = provider or _provider()
    # Un client est lie a la boucle asyncio qui l'a cree : l'API Flask ouvre
    # une boucle par requete, on recree donc le client des que la boucle change
    # (sinon « Event loop is closed »).
    try:
        loop_key = id(asyncio.get_running_loop())
    except RuntimeError:
        loop_key = 0
    cached = _clients.get(provider)
    if cached is not None and _client_loops.get(provider) == loop_key:
        return cached
    _clients.pop(provider, None)

    if provider == "albert":
        key = os.environ.get("ALBERT_API_KEY")
        if not key:
            raise RuntimeError(
                "ALBERT_API_KEY absente. Renseignez-la dans .env (jamais dans le depot)."
            )
        client = AsyncOpenAI(
            api_key=key,
            base_url=os.environ.get(
                "ALBERT_BASE_URL", "https://albert.api.etalab.gouv.fr/v1"
            ),
        )
    elif provider == "openrouter":
        key = os.environ.get("OPENROUTER_API_KEY")
        if not key:
            raise RuntimeError("OPENROUTER_API_KEY absente.")
        client = AsyncOpenAI(
            api_key=key,
            base_url=os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
        )
    elif provider == "openai":
        client = AsyncOpenAI()
    else:
        raise ValueError(f"fournisseur LLM inconnu : {provider}")

    _clients[provider] = client
    _client_loops[provider] = loop_key
    return client


def default_model() -> str:
    provider = _provider()
    if provider == "albert":
        # mistral-small plutot que gpt-oss-120b : a extraction egale sur un
        # entretien du corpus, gpt-oss consomme son budget de sortie en
        # raisonnement et ne produit aucune relation, pour une empreinte
        # carbone 7 fois superieure (1,47e-04 contre 2,12e-05 kgCO2eq).
        return os.environ.get("ALBERT_MODEL", "gemma-4-31b-it")
    if provider == "openrouter":
        return os.environ.get("OPENROUTER_MODEL", "openai/gpt-4o-mini")
    return os.environ.get("OPENAI_MODEL", "gpt-4o-mini")


def _should_fallback(exc: Exception) -> bool:
    """Albert hors service pour la journee ou en panne : on ne reessaie pas, on bascule.

    Un 429 « per day exceeded » ne se resoudra pas en dix secondes ; une
    erreur de connexion ou un 5xx non plus. Les autres 429 (rafale) restent
    traites par la relance exponentielle de tenacity. Un 401/403 (cle revoquee) bascule aussi,
    comme un 404 : Albert retire des modeles sans preavis (mistral-small-3.2, decembre 2026).
    """
    if isinstance(exc, RateLimitError):
        return "per day" in str(exc).lower() or "quota" in str(exc).lower()
    if isinstance(exc, APIConnectionError):
        return True
    return isinstance(exc, APIStatusError) and (exc.status_code >= 500 or exc.status_code in (401, 403, 404))


def fallback_available() -> bool:
    return _provider() == "albert" and bool(os.environ.get("OPENROUTER_API_KEY"))


def fallback_model() -> str:
    return os.environ.get("OPENROUTER_FALLBACK_MODEL", "mistralai/mistral-small-3.2-24b-instruct")


_albert_down_until = 0.0


async def chat_completion(model: str, messages: list, **kwargs):
    """Appel de completion avec repli Albert -> OpenRouter.

    Retourne (reponse, nom_du_modele_effectif). Le nom effectif est prefixe
    `openrouter:` quand le repli a joue, pour que le registre carbone et les
    metadonnees d'extraction disent la verite sur ce qui a tourne.
    """
    global _albert_down_until
    # Repli « collant » : apres un quota journalier epuise, inutile de retenter
    # Albert (3 essais, ~3 s) a chaque appel pendant une heure.
    if fallback_available() and time.time() < _albert_down_until:
        alt = fallback_model()
        resp = await _client("openrouter").chat.completions.create(model=alt, messages=messages, **kwargs)
        return resp, f"openrouter:{alt}"
    try:
        resp = await _client().chat.completions.create(model=model, messages=messages, **kwargs)
        return resp, model
    except Exception as exc:
        if not (fallback_available() and _should_fallback(exc)):
            raise
        if isinstance(exc, RateLimitError):
            _albert_down_until = time.time() + 3600
        alt = fallback_model()
        print(f"[llm] Albert indisponible ({type(exc).__name__}) -> repli OpenRouter {alt}")
        resp = await _client("openrouter").chat.completions.create(model=alt, messages=messages, **kwargs)
        return resp, f"openrouter:{alt}"


@retry(
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=4, max=10),
    retry=retry_if_exception_type((RateLimitError, APIConnectionError)),
)
async def complete_if_cache(
    model: str, prompt: str, system_prompt=None, history_messages=[], **kwargs
) -> str:
    """Equivalent de `openai_complete_if_cache`, mais sur le fournisseur actif."""
    hashing_kv: BaseKVStorage = kwargs.pop("hashing_kv", None)

    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    messages.extend(history_messages)
    messages.append({"role": "user", "content": prompt})

    if hashing_kv is not None:
        # Le hash inclut le modele : changer de modele invalide le cache, ce
        # qui est indispensable pour une campagne de comparaison.
        args_hash = compute_args_hash(model, messages)
        cached = await hashing_kv.get_by_id(args_hash)
        if cached is not None:
            # Un hit de cache ne coute rien : on le compte a part pour que le
            # bilan carbone d'une re-execution reste honnete.
            _carbon.setdefault(model, {"requests": 0, "prompt_tokens": 0,
                "completion_tokens": 0, "kWh": 0.0, "kgCO2eq": 0.0, "cached_hits": 0})
            _carbon[model]["cached_hits"] += 1
            return cached["return"]

    response, used_model = await chat_completion(model, messages, **kwargs)
    # OpenRouter ne renvoie pas d'impact carbone : le registre garde quand meme
    # le compte des requetes et des tokens sous le nom du modele effectif.
    _record_usage(used_model, response.usage)
    content = response.choices[0].message.content

    if hashing_kv is not None:
        await hashing_kv.upsert({args_hash: {"return": content, "model": model}})
        await hashing_kv.index_done_callback()
    return content


async def provider_complete(prompt, system_prompt=None, history_messages=[], **kwargs) -> str:
    return await complete_if_cache(
        default_model(), prompt, system_prompt=system_prompt,
        history_messages=history_messages, **kwargs,
    )


@wrap_embedding_func_with_attrs(
    embedding_dim=ALBERT_EMBEDDING_DIM, max_token_size=ALBERT_EMBEDDING_MAX_TOKENS
)
@retry(
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=4, max=10),
    retry=retry_if_exception_type((RateLimitError, APIConnectionError)),
)
async def provider_embedding(texts: list[str]) -> np.ndarray:
    client = _client()
    model = os.environ.get("ALBERT_EMBEDDING_MODEL", "bge-m3")
    response = await client.embeddings.create(
        model=model, input=texts, encoding_format="float"
    )
    _record_usage(model, response.usage)
    return np.array([dp.embedding for dp in response.data])


def provider_functions() -> tuple[Callable, Callable, Callable]:
    """(best_model_func, cheap_model_func, embedding_func) pour `GraphRAG`.

    Albert ne propose pas de hierarchie cout/qualite comparable a celle
    d'OpenAI : le meme modele sert aux deux usages, sauf si ALBERT_CHEAP_MODEL
    designe un modele plus leger.
    """
    cheap_name = os.environ.get("ALBERT_CHEAP_MODEL")

    async def cheap(prompt, system_prompt=None, history_messages=[], **kwargs):
        return await complete_if_cache(
            cheap_name or default_model(), prompt, system_prompt=system_prompt,
            history_messages=history_messages, **kwargs,
        )

    return provider_complete, cheap, provider_embedding
