"""Stockage des ontologies versionnees, a cote du graphe.

L'editeur d'ontologie de l'interface (Next.js) tourne sur Vercel, dont le
systeme de fichiers est en lecture seule. L'ontologie doit pourtant etre
partagee entre les chercheurs et persister : elle vit donc ici, sur le volume
du service API, et l'interface y accede par proxy.

Routes (sans authentification en lecture, cle admin en ecriture) :
    GET  /api/ontology              -> liste des versions
    GET  /api/ontology/<version>    -> une ontologie
    POST /api/ontology              -> enregistre (refuse de reecrire une version stable)
    GET/POST /api/ontology/questions -> jeu de questions de recherche (partage entre versions)
    POST /api/ontology/test         -> extraction d'essai ; `questions` evalue aussi les reponses
"""
import json
import os
import re
from pathlib import Path

from flask import Blueprint, jsonify, request

ontology_bp = Blueprint("ontology", __name__)

VERSION_RE = re.compile(r"^[0-9]+(\.[0-9]+)*$")


def _dir() -> Path:
    base = os.environ.get("RAILWAY_VOLUME_MOUNT_PATH") or os.environ.get("ONTOLOGY_DIR") or "./ontology"
    d = Path(base) / "ontology"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _path(version: str) -> Path:
    if not VERSION_RE.match(version):
        raise ValueError(f"version invalide : {version}")
    return _dir() / f"v{version}.json"


def _version_key(v: str):
    return [int(x) for x in v.split(".")]


def _history_dir(version: str) -> Path:
    d = _dir() / "history" / f"v{version}"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _slug(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", (value or "anonyme").strip())[:40] or "anonyme"


def _head_revision(version: str) -> str | None:
    try:
        return json.loads(_path(version).read_text(encoding="utf-8")).get("revision")
    except Exception:
        return None


def _summary(raw: dict, fname: str) -> dict:
    return {
        "revision": raw.get("revision") or fname.rsplit(".", 1)[0],
        "version": str(raw.get("version")),
        "status": raw.get("status", "brouillon"),
        "author": raw.get("author", ""),
        "saved_at": raw.get("saved_at", ""),
        "message": raw.get("message", ""),
        "classes": len(raw.get("classes", [])),
        "relations": len(raw.get("relations", [])),
    }


def _authorized() -> bool:
    expected = os.environ.get("ADMIN_API_KEY")
    return bool(expected) and request.headers.get("X-Admin-API-Key") == expected


@ontology_bp.route("/api/ontology", methods=["GET"])
def list_ontologies():
    out = []
    for f in _dir().glob("v*.json"):
        try:
            raw = json.loads(f.read_text(encoding="utf-8"))
            out.append({"version": str(raw.get("version")), "label": raw.get("label", f.name),
                        "status": raw.get("status", "brouillon"), "parent": raw.get("parent"),
                        "revision": raw.get("revision"), "author": raw.get("author", ""),
                        "saved_at": raw.get("saved_at", "")})
        except Exception:
            continue
    out.sort(key=lambda o: _version_key(o["version"]))
    return jsonify({"versions": out})


@ontology_bp.route("/api/ontology/<version>", methods=["GET"])
def get_ontology(version):
    try:
        p = _path(version)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if not p.exists():
        return jsonify({"error": f"ontologie v{version} introuvable"}), 404
    return jsonify(json.loads(p.read_text(encoding="utf-8")))


@ontology_bp.route("/api/ontology", methods=["POST"])
def save_ontology():
    if not _authorized():
        return jsonify({"error": "cle admin requise (X-Admin-API-Key)"}), 401
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "corps JSON invalide"}), 400
    version = str(body.get("version", ""))
    try:
        p = _path(version)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    # Une version stabilisee est un point de reference : on ne la reecrit pas.
    if p.exists():
        try:
            existing = json.loads(p.read_text(encoding="utf-8"))
            if existing.get("status") == "stable" and body.get("status") == "stable":
                return jsonify({"error": f"la version {version} est deja stabilisee ; derivez-en une nouvelle"}), 409
        except Exception:
            pass
    # Edition collaborative : le client declare la revision sur laquelle il
    # travaillait. Si la tete a bouge entre-temps, on refuse plutot que
    # d'ecraser en silence le travail d'un collegue.
    head = _head_revision(version)
    base = body.get("base_revision")
    if head and base and base != head:
        return jsonify({"error": "conflit : quelqu'un a enregistre cette version depuis votre chargement",
                        "head_revision": head}), 409

    from datetime import datetime, timezone
    # A la microseconde : deux enregistrements du meme auteur dans la meme
    # seconde ne doivent jamais partager un identifiant de revision.
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    author = _slug(body.get("author", ""))
    revision = f"{stamp}-{author}"
    body = {k: v for k, v in body.items() if k != "base_revision"}
    body["revision"] = revision
    body["saved_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    body["author"] = body.get("author", "") or "anonyme"
    body["message"] = body.get("message", "")
    payload = json.dumps(body, ensure_ascii=False, indent=2) + "\n"
    # La revision d'abord (immuable), la tete ensuite : si la seconde ecriture
    # echoue, l'historique est quand meme complet.
    (_history_dir(version) / f"{revision}.json").write_text(payload, encoding="utf-8")
    p.write_text(payload, encoding="utf-8")
    return jsonify({"ok": True, "version": version, "revision": revision, "path": str(p)})


@ontology_bp.route("/api/ontology/<version>/history", methods=["GET"])
def list_history(version):
    try:
        _path(version)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    out = []
    for f in sorted(_history_dir(version).glob("*.json"), reverse=True):
        try:
            out.append(_summary(json.loads(f.read_text(encoding="utf-8")), f.name))
        except Exception:
            continue
    return jsonify({"version": version, "head": _head_revision(version), "revisions": out})


@ontology_bp.route("/api/ontology/<version>/history/<revision>", methods=["GET"])
def get_revision(version, revision):
    try:
        _path(version)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    if not re.match(r"^[0-9TZ]+-[A-Za-z0-9_-]+$", revision):
        return jsonify({"error": "revision invalide"}), 400
    f = _history_dir(version) / f"{revision}.json"
    if not f.exists():
        return jsonify({"error": "revision introuvable"}), 404
    return jsonify(json.loads(f.read_text(encoding="utf-8")))


# ---------------------------------------------------------------------------
# Test d'une ontologie sur un extrait du corpus.
#
# C'est la boucle promise a l'equipe : modifier le schema dans l'editeur, puis
# voir sur un echantillon reel ce que l'extraction produit — classes, predicats,
# ecarts, et le prompt exact que recoit le modele. Rien n'est ecrit en base.
# ---------------------------------------------------------------------------
import asyncio
import time


def _volume() -> Path:
    return Path(os.environ.get("RAILWAY_VOLUME_MOUNT_PATH") or os.environ.get("BOOK_DATA_DIR") or ".")


@ontology_bp.route("/api/ontology/samples", methods=["GET"])
def list_samples():
    """Documents du volume disposant de chunks, utilisables comme echantillon."""
    out = []
    for d in sorted(_volume().iterdir()) if _volume().exists() else []:
        chunks = d / "kv_store_text_chunks.json"
        if not d.is_dir() or not chunks.exists():
            continue
        try:
            n = len(json.loads(chunks.read_text(encoding="utf-8")))
        except Exception:
            continue
        titre = d.name
        meta = d / "metadata.json"
        if meta.exists():
            try:
                titre = json.loads(meta.read_text(encoding="utf-8")).get("titre") or titre
            except Exception:
                pass
        out.append({"slug": d.name, "titre": titre, "chunks": n})
    return jsonify({"documents": out})



# --- Jeu de questions de recherche ---------------------------------------
# Un seul fichier, partage par toutes les versions d'ontologie : c'est ce qui
# rend les evaluations comparables d'une version a l'autre.

def _questions_path() -> Path:
    return _dir() / "questions.json"


def _seed_questions() -> list:
    """Semis depuis `questions_de_recherche` de la version la plus haute."""
    heads = sorted((f for f in _dir().glob("v*.json")), key=lambda f: _version_key(f.stem[1:]))
    for f in reversed(heads):
        try:
            qs = json.loads(f.read_text(encoding="utf-8")).get("questions_de_recherche") or []
        except Exception:
            continue
        if qs:
            return [{"id": f"q{i + 1}", "question": q, "reponse_attendue": "", "verbatims": []} for i, q in enumerate(qs)]
    return []


def _load_questions() -> dict:
    f = _questions_path()
    if f.exists():
        return json.loads(f.read_text(encoding="utf-8"))
    doc = {"revision": "seed", "saved_at": "", "author": "seed", "questions": _seed_questions()}
    f.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return doc


@ontology_bp.route("/api/ontology/questions", methods=["GET"])
def get_questions():
    return jsonify(_load_questions())


@ontology_bp.route("/api/ontology/questions", methods=["POST"])
def save_questions():
    if not _authorized():
        return jsonify({"error": "cle admin requise (X-Admin-API-Key)"}), 401
    body = request.get_json(silent=True) or {}
    qs = body.get("questions")
    if not isinstance(qs, list):
        return jsonify({"error": "questions manquantes"}), 400
    clean, seen = [], set()
    for i, q in enumerate(qs):
        qid = str(q.get("id") or f"q{i + 1}").strip()
        text = str(q.get("question") or "").strip()
        if not text:
            return jsonify({"error": f"question vide ({qid})"}), 400
        if qid in seen:
            return jsonify({"error": f"identifiant en double : {qid}"}), 400
        seen.add(qid)
        clean.append({
            "id": qid, "question": text,
            "reponse_attendue": str(q.get("reponse_attendue") or "").strip(),
            "verbatims": [str(v).strip() for v in (q.get("verbatims") or []) if str(v).strip()],
        })
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    author = _slug(str(body.get("author") or ""))
    doc = {"revision": f"{now.strftime('%Y%m%dT%H%M%S%fZ')}-{author}",
           "saved_at": now.isoformat(timespec="seconds"), "author": author, "questions": clean}
    f = _questions_path()
    if f.exists():
        h = _dir() / "questions_history"
        h.mkdir(parents=True, exist_ok=True)
        prev = _load_questions()
        (h / f"{prev.get('revision') or 'seed'}.json").write_text(json.dumps(prev, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    f.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return jsonify(doc)


# --- Evaluation sur les questions ----------------------------------------

def _norm(s: str) -> str:
    from nano_graphrag.ontology import ascii_key
    return re.sub(r"\s+", " ", ascii_key(re.sub(r"[’'`]", " ", s or "")).replace("_", " ")).strip()


def _lexical_f1(ref: str, answer: str) -> float:
    """F1 unigramme sur tokens normalises (metrique SQuAD) : stable sur des textes longs."""
    from collections import Counter
    a, b = Counter(ref.split()), Counter(answer.split())
    common = sum((a & b).values())
    if not common:
        return 0.0
    p, r = common / sum(b.values()), common / sum(a.values())
    return 2 * p * r / (p + r)


_REFUS = re.compile(r"^(INSUFFISANT|JE SUIS DESOLE|DESOLE|SORRY)|NE (CONTIEN\w*|DISPOSE\w*|FOURNI\w*|MENTIONN\w*) (AUCUNE?|PAS D)|AUCUNE INFORMATION|PAS D INFORMATION|NO INFORMATION|NOT (DIRECTLY )?ADDRESS|DOES NOT (CONTAIN|PROVIDE|MENTION)")


def _score_question(q: dict, answer: str, passage: str) -> dict:
    """Metriques sans appel reseau ; la similarite semantique est ajoutee par l'appelant."""
    ref = (q.get("reponse_attendue") or "").strip()
    verbs = q.get("verbatims") or []
    npass, nans = _norm(passage), _norm(answer)
    return {
        "id": q["id"], "reponse": answer,
        "insuffisant": bool(_REFUS.search(nans)),
        "reference_disponible": bool(ref),
        "lexical": round(_lexical_f1(_norm(ref), nans), 3) if ref else None,
        "semantique": None,
        "verbatims_attendus": len(verbs),
        "verbatims_dans_passage": sum(1 for v in verbs if _norm(v) in npass),
        "verbatims_dans_reponse": sum(1 for v in verbs if _norm(v) in nans),
    }


@ontology_bp.route("/api/ontology/test", methods=["POST"])
def test_ontology():
    if not _authorized():
        return jsonify({"error": "cle admin requise (X-Admin-API-Key)"}), 401
    body = request.get_json(silent=True) or {}
    onto_data = body.get("ontology")
    slug = str(body.get("document", ""))
    max_chunks = max(1, min(int(body.get("max_chunks", 1)), 3))
    if not isinstance(onto_data, dict):
        return jsonify({"error": "ontology manquante"}), 400
    if "/" in slug or ".." in slug or not slug:
        return jsonify({"error": "document invalide"}), 400
    if body.get("hints") and body.get("record"):
        # Une evaluation enregistree mesure l'ontologie seule, pas des corrections ponctuelles.
        return jsonify({"error": "corrections et enregistrement d'evaluation sont incompatibles"}), 400

    from nano_graphrag.ontology import Ontology, parse_extraction, render_prompt
    from nano_graphrag.llm_providers import chat_completion, default_model, reset_clients

    try:
        onto = Ontology.from_dict(onto_data)
    except ValueError as e:
        return jsonify({"error": f"ontologie invalide : {e}"}), 400

    chunks_file = _volume() / slug / "kv_store_text_chunks.json"
    if not chunks_file.exists():
        return jsonify({"error": f"aucun chunk pour {slug}"}), 404
    chunks = json.loads(chunks_file.read_text(encoding="utf-8"))
    ordered = sorted(chunks.values(), key=lambda c: c.get("chunk_order_index", 0))
    # On saute le tout premier chunk : sur un entretien c'est souvent l'en-tete
    # et les salutations, peu representatifs.
    sample = ordered[1:1 + max_chunks] if len(ordered) > max_chunks else ordered[:max_chunks]
    text = "\n\n".join(c["content"] for c in sample)
    prompt = render_prompt(onto, text, hints=str(body.get("hints") or "")[:4000])

    async def run():
        return await chat_completion(
            default_model(), [{"role": "user", "content": prompt}],
            temperature=0, max_tokens=6000)

    # Chaque requete ouvre sa propre boucle asyncio : un client HTTP garde de
    # la requete precedente leverait « Event loop is closed ».
    reset_clients()
    t0 = time.time()
    try:
        resp, used_model = asyncio.run(run())
    except Exception as e:
        return jsonify({"error": f"appel LLM echoue : {type(e).__name__}: {str(e)[:200]}"}), 502
    duration = round(time.time() - t0, 1)
    output = resp.choices[0].message.content or ""
    usage = resp.usage.model_dump() if resp.usage else {}
    impacts = usage.get("impacts") or {}

    result = parse_extraction(output, onto)

    # Evaluation sur les questions de recherche : le vrai pipeline nano-graphrag
    # (extraction sous ontologie, communautes, index vectoriel) sur l'extrait
    # seul, dans un mini working_dir conserve sur le volume, puis une requete
    # locale par question. Les reponses sont comparees a la reference quand
    # l'equipe l'a redigee.
    q_block = None
    wanted = body.get("questions")
    if wanted:
        from datetime import datetime, timezone
        import numpy as np
        from nano_graphrag import GraphRAG, QueryParam
        from nano_graphrag.ontology import apply_ontology
        from nano_graphrag.llm_providers import carbon_ledger, provider_embedding, provider_functions

        dataset = _load_questions()
        qs = [q for q in dataset["questions"] if wanted is True or q["id"] in wanted]
        bench_dir = (_dir() / "benchmark" / f"v{onto_data.get('version') or 'brouillon'}"
                     / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
        apply_ontology(onto)

        def co2():
            return sum(v.get("kgCO2eq") or 0.0 for v in carbon_ledger().values())

        async def bench():
            best, cheap, embed = provider_functions()
            rag = GraphRAG(working_dir=str(bench_dir), best_model_func=best, cheap_model_func=cheap,
                           embedding_func=embed, best_model_max_async=2, cheap_model_max_async=2,
                           embedding_func_max_async=2, enable_llm_cache=False)
            c0 = co2()
            await rag.ainsert(text)
            c1 = co2()

            async def ask(q):
                try:
                    ans = await rag.aquery(q["question"], param=QueryParam(mode="local", response_type="plusieurs paragraphes, en francais"))
                except Exception as e:
                    return {"id": q["id"], "erreur": f"{type(e).__name__}: {str(e)[:120]}"}
                sc = _score_question(q, ans, text)
                if sc["reference_disponible"]:
                    try:
                        va, vb = await provider_embedding([q["reponse_attendue"], ans])
                        sc["semantique"] = round(float(va @ vb / (np.linalg.norm(va) * np.linalg.norm(vb))), 3)
                    except Exception:
                        pass
                return sc

            # Les questions sont independantes : en parallele, le carbone n'est
            # donc mesure que globalement (index, puis requetes).
            par_question = list(await asyncio.gather(*(ask(q) for q in qs)))
            out = {"index_kgCO2eq": c1 - c0, "requetes_kgCO2eq": co2() - c1, "par_question": par_question}
            return out

        reset_clients()
        t1 = time.time()
        try:
            res = asyncio.run(bench())
        except Exception as e:
            return jsonify({"error": f"benchmark GraphRAG echoue : {type(e).__name__}: {str(e)[:200]}"}), 502
        q_block = {"dataset_revision": dataset.get("revision"), "index": str(bench_dir.relative_to(_dir())),
                   "modele": default_model(), "duree_s": round(time.time() - t1, 1), **res}

    record = None
    if body.get("record"):
        # Evaluation rattachee a la revision exacte de l'ontologie testee ;
        # sans revision (brouillon jamais enregistre), on refuse d'evaluer :
        # une mesure doit pouvoir etre reliee a ce qu'elle mesure.
        revision = str(onto_data.get("revision") or "")
        version = str(onto_data.get("version") or "")
        if not revision or not re.match(r"^[0-9TZ]+-[A-Za-z0-9_-]+$", revision) or not VERSION_RE.match(version):
            return jsonify({"error": "enregistrez d'abord cette version : une evaluation se rattache a une revision"}), 400
        from datetime import datetime, timezone
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
        record = {
            "version": version, "revision": revision, "evaluated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "document": slug, "chunks": len(sample), "caracteres": len(text), "modele": used_model, "duree_s": duration,
            "entites": len(result["entities"]), "relations": len(result["relations"]),
            "par_classe": result["par_classe"], "par_predicat": result["par_predicat"],
            "classes_hors_ontologie": result["classes_hors_ontologie"],
            "predicats_hors_ontologie": result["predicats_hors_ontologie"],
            "violations": len(result["violations_domaine"]),
            "violations_par_relation": {},
            "kgCO2eq": impacts.get("kgCO2eq"), "kWh": impacts.get("kWh"),
            "questions": q_block,
        }
        for v in result["violations_domaine"]:
            record["violations_par_relation"][v["relation"]] = record["violations_par_relation"].get(v["relation"], 0) + 1
        d = _dir() / "evaluations" / f"v{version}"
        d.mkdir(parents=True, exist_ok=True)
        (d / f"{stamp}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return jsonify({
        "evaluation": record,
        "document": slug,
        "chunks_utilises": len(sample),
        "caracteres": len(text),
        "modele": used_model,
        "duree_s": duration,
        "carbone": {"kWh": impacts.get("kWh"), "kgCO2eq": impacts.get("kgCO2eq"),
                    "prompt_tokens": usage.get("prompt_tokens"),
                    "completion_tokens": usage.get("completion_tokens")},
        "prompt": prompt,
        "sortie_brute": output,
        "resultat": result,
        "questions": q_block,
    })


@ontology_bp.route("/api/ontology/<version>/evaluations", methods=["GET"])
def list_evaluations(version):
    """Evaluations d'une version, et leur agregat par revision.

    L'agregat est ce qui compte : le modele ne rend jamais deux fois la meme
    extraction, seule la recurrence d'un ecart sur plusieurs passages est
    imputable a l'ontologie.
    """
    try:
        _path(version)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    d = _dir() / "evaluations" / f"v{version}"
    runs = []
    for f in sorted(d.glob("*.json")) if d.exists() else []:
        try:
            runs.append(json.loads(f.read_text(encoding="utf-8")))
        except Exception:
            continue
    by_rev: dict = {}
    for r in runs:
        a = by_rev.setdefault(r["revision"], {
            "revision": r["revision"], "passages": 0, "conformes": 0, "entites": 0, "relations": 0,
            "violations": 0, "violations_par_relation": {}, "predicats_hors_ontologie": {}, "classes_hors_ontologie": {},
            "kgCO2eq": 0.0, "documents": set(), "questions": {}, "dataset_revisions": set()})
        a["passages"] += 1
        if r.get("questions"):
            a["dataset_revisions"].add(r["questions"].get("dataset_revision"))
            for pq in r["questions"]["par_question"]:
                if "erreur" in pq:
                    continue
                q = a["questions"].setdefault(pq["id"], {"runs": 0, "avec_reference": 0, "lexical": 0.0, "semantique": 0.0,
                                                          "n_semantique": 0, "verbatims_passage": 0, "verbatims_reponse": 0,
                                                          "insuffisant": 0, "kgCO2eq": 0.0})
                q["runs"] += 1
                q["insuffisant"] += int(pq.get("insuffisant") or False)
                q["kgCO2eq"] += (r["questions"].get("requetes_kgCO2eq") or 0.0) / max(1, len(r["questions"]["par_question"]))
                q["verbatims_passage"] += pq.get("verbatims_dans_passage") or 0
                q["verbatims_reponse"] += pq.get("verbatims_dans_reponse") or 0
                if pq.get("reference_disponible"):
                    q["avec_reference"] += 1
                    q["lexical"] += pq.get("lexical") or 0.0
                    if pq.get("semantique") is not None:
                        q["semantique"] += pq["semantique"]; q["n_semantique"] += 1
        a["entites"] += r["entites"]; a["relations"] += r["relations"]; a["violations"] += r["violations"]
        a["kgCO2eq"] += r.get("kgCO2eq") or 0.0
        a["documents"].add(r["document"])
        if not r["violations"] and not r["predicats_hors_ontologie"] and not r["classes_hors_ontologie"]:
            a["conformes"] += 1
        for k, v in r.get("violations_par_relation", {}).items():
            a["violations_par_relation"][k] = a["violations_par_relation"].get(k, 0) + v
        for k in r.get("predicats_hors_ontologie", []):
            a["predicats_hors_ontologie"][k] = a["predicats_hors_ontologie"].get(k, 0) + 1
        for k in r.get("classes_hors_ontologie", []):
            a["classes_hors_ontologie"][k] = a["classes_hors_ontologie"].get(k, 0) + 1
    agg = []
    for a in by_rev.values():
        n = a["passages"]
        qagg = {}
        for qid, q in a["questions"].items():
            k = q["runs"]
            qagg[qid] = {"runs": k, "taux_insuffisant": round(q["insuffisant"] / k, 2), "kgCO2eq_moy": q["kgCO2eq"] / k,
                         "verbatims_passage_moy": round(q["verbatims_passage"] / k, 2),
                         "verbatims_reponse_moy": round(q["verbatims_reponse"] / k, 2),
                         "lexical_moy": round(q["lexical"] / q["avec_reference"], 3) if q["avec_reference"] else None,
                         "semantique_moy": round(q["semantique"] / q["n_semantique"], 3) if q["n_semantique"] else None}
        lex = [v["lexical_moy"] for v in qagg.values() if v["lexical_moy"] is not None]
        sem = [v["semantique_moy"] for v in qagg.values() if v["semantique_moy"] is not None]
        ins = [v["taux_insuffisant"] for v in qagg.values()]
        a["questions"] = qagg
        a["dataset_revisions"] = sorted(x for x in a["dataset_revisions"] if x)
        a["questions_lexical_moy"] = round(sum(lex) / len(lex), 3) if lex else None
        a["questions_semantique_moy"] = round(sum(sem) / len(sem), 3) if sem else None
        a["questions_taux_insuffisant"] = round(sum(ins) / len(ins), 2) if ins else None
        agg.append({**a, "documents": sorted(a["documents"]),
                    "taux_conformite": round(a["conformes"] / n, 2),
                    "entites_moy": round(a["entites"] / n, 1), "relations_moy": round(a["relations"] / n, 1),
                    "violations_moy": round(a["violations"] / n, 2), "kgCO2eq_moy": a["kgCO2eq"] / n})
    agg.sort(key=lambda a: a["revision"], reverse=True)
    return jsonify({"version": version, "runs": runs, "par_revision": agg})
