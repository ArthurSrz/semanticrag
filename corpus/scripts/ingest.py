#!/usr/bin/env python3
"""Ingestion du corpus Enssib : texte -> graphe nano-graphrag, sous ontologie.

Chaque document (ou entretien) devient un repertoire de travail nano-graphrag,
c'est-a-dire un « livre » au sens du pipeline, que `cli/sync_to_neo4j.py`
pousse ensuite dans Neo4j. L'extraction est contrainte par l'ontologie
versionnee (classes et predicats declares), et chaque appel LLM passe par
Albert : l'empreinte carbone renvoyee par l'API est cumulee et ecrite a cote
du graphe, document par document.

Usage (depuis la racine du depot nano-graphrag) :
    # le pipeline est ../api ; surcharger avec PIPELINE=... si besoin
    api/.venv/bin/python corpus/scripts/ingest.py --only entretien_n2
    api/.venv/bin/python corpus/scripts/ingest.py            # tout ce qui est retenu
    api/.venv/bin/python corpus/scripts/ingest.py --ontology corpus/ontology/v1.2.json
"""
import argparse
import asyncio
import csv
import json
import os
import sys
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENSSIB = HERE.parent  # dossier corpus/
DATA = ENSSIB / "data"
MANIFEST = DATA / "corpus_txt" / "ingestion_manifest.csv"
GRAPH_DIR = DATA / "graph"
PIPELINE = Path(os.environ.get(
    "PIPELINE", HERE.parent.parent / "api"))

sys.path.insert(0, str(PIPELINE))

# Les cles Albert vivent dans le .env du depot pipeline, jamais dans celui-ci.
from dotenv import load_dotenv  # noqa: E402
load_dotenv(PIPELINE / ".env")
os.environ.setdefault("LLM_PROVIDER", "albert")

from nano_graphrag import GraphRAG  # noqa: E402
from nano_graphrag.llm_providers import (  # noqa: E402
    carbon_ledger, default_model, provider_functions, reset_carbon_ledger,
    reset_clients)
from nano_graphrag.ontology import Ontology, apply_ontology  # noqa: E402


def graph_stats(working_dir: Path) -> dict:
    """Distribution des classes et des predicats dans le GraphML produit."""
    import networkx as nx
    gml = working_dir / "graph_chunk_entity_relation.graphml"
    if not gml.exists():
        return {}
    g = nx.read_graphml(gml)
    types = Counter(d.get("entity_type", "").strip('"') for _, d in g.nodes(data=True))
    preds = Counter(d.get("relation_type", "") or "(sans type)" for _, _, d in g.edges(data=True))
    return {"noeuds": g.number_of_nodes(), "aretes": g.number_of_edges(),
            "classes": dict(types), "predicats": dict(preds)}


async def ingest_one(row: dict, ontology: Ontology, args) -> dict:
    src = DATA / "corpus_txt" / row["txt"]
    slug = Path(row["txt"]).stem
    working_dir = GRAPH_DIR / slug
    text = src.read_text(encoding="utf-8")

    # Chaque document tourne dans sa propre boucle asyncio (asyncio.run) :
    # les clients HTTP de la boucle precedente ne sont plus utilisables.
    reset_clients()
    best, cheap, embed = provider_functions()
    rag = GraphRAG(
        working_dir=str(working_dir),
        best_model_func=best,
        cheap_model_func=cheap,
        embedding_func=embed,
        # Albert n'annonce pas ses limites de debit : on reste prudent.
        best_model_max_async=args.concurrency,
        cheap_model_max_async=args.concurrency,
        embedding_func_max_async=args.concurrency,
        enable_llm_cache=True,
    )

    reset_carbon_ledger()
    t0 = time.time()
    await rag.ainsert(text)
    duration = time.time() - t0

    meta = {
        "slug": slug,
        "type": row["type"],
        "titre": row["titre"],
        "institution": row["institution"],
        "date": row["date"],
        "nature": row["nature"],
        "origine": row["origine"],
        "source": row["source"],
        "ligne_manifeste": row["ligne_xlsx"],
        "n_chars": int(row["n_chars"]),
        "ontologie": {"version": ontology.version, "label": ontology.label},
        "modele": default_model(),
        "duree_s": round(duration, 1),
        "carbone": carbon_ledger(),
        "graphe": graph_stats(working_dir),
    }
    (working_dir / "metadata.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ontology", default=str(ENSSIB / "ontology" / "v1.1.json"),
                    help="fichier JSON local d'ontologie")
    ap.add_argument("--ontology-version",
                    help="charge cette version depuis l'API (celle stabilisee dans l'editeur) "
                         "au lieu du fichier local ; ex. 1.2")
    ap.add_argument("--ontology-api", default=os.environ.get(
        "ONTOLOGY_API_URL", "https://api-production-2979.up.railway.app"))
    ap.add_argument("--only", help="ne traiter que les fichiers dont le nom contient ce motif")
    ap.add_argument("--limit", type=int, help="nombre maximal de documents")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--force", action="store_true",
                    help="re-extraire meme si un graphe existe deja")
    args = ap.parse_args()

    if not MANIFEST.exists():
        sys.exit(f"{MANIFEST} absent - lancer convert_corpus.py d'abord")
    if not os.environ.get("ALBERT_API_KEY"):
        sys.exit("ALBERT_API_KEY absente de " + str(PIPELINE / ".env"))

    if args.ontology_version:
        # L'ontologie de reference est celle que les chercheurs ont stabilisee
        # dans l'editeur : elle vit sur le volume de l'API, pas dans ce depot.
        import urllib.request
        url = f"{args.ontology_api.rstrip('/')}/api/ontology/{args.ontology_version}"
        with urllib.request.urlopen(url, timeout=30) as r:
            data = json.loads(r.read().decode("utf-8"))
        if data.get("status") != "stable":
            print(f"/!\\ l'ontologie v{args.ontology_version} est un brouillon ({data.get('status')}) ; "
                  "une extraction de reference devrait partir d'une version stabilisee")
        ontology = apply_ontology(Ontology.from_dict(data))
        print(f"ontologie chargee depuis l'API : {url}")
    else:
        ontology = apply_ontology(Ontology.load(args.ontology))
    print(f"ontologie : {ontology.label} (v{ontology.version}) — "
          f"{len(ontology.class_names)} classes, {len(ontology.relation_names)} predicats")
    print(f"modele    : {default_model()} via {os.environ['LLM_PROVIDER']}")

    rows = [r for r in csv.DictReader(open(MANIFEST, encoding="utf-8")) if r["retenu"] == "oui"]
    if args.only:
        rows = [r for r in rows if args.only in r["txt"]]
    if args.limit:
        rows = rows[: args.limit]
    GRAPH_DIR.mkdir(exist_ok=True)

    done = []
    for i, row in enumerate(rows, 1):
        slug = Path(row["txt"]).stem
        if not args.force and (GRAPH_DIR / slug / "graph_chunk_entity_relation.graphml").exists():
            print(f"[{i}/{len(rows)}] {slug} — deja extrait, ignore (--force pour refaire)")
            continue
        print(f"[{i}/{len(rows)}] {slug}  ({int(row['n_chars']):,} car.)")
        try:
            meta = asyncio.run(ingest_one(row, ontology, args))
        except Exception as exc:
            print(f"   ECHEC : {type(exc).__name__}: {str(exc)[:200]}")
            continue
        g = meta["graphe"]
        co2 = sum(v["kgCO2eq"] for v in meta["carbone"].values())
        # nano-graphrag normalise les types en majuscules (_op.py : .upper()) ;
        # la comparaison se fait donc sans tenir compte de la casse.
        declared = {c.upper() for c in ontology.class_names}
        hors = [c for c in g.get("classes", {}) if c.upper() not in declared and c != "UNKNOWN"]
        print(f"   {g.get('noeuds', 0)} noeuds, {g.get('aretes', 0)} aretes, "
              f"{meta['duree_s']} s, {co2:.2e} kgCO2eq")
        print(f"   classes   : {g.get('classes')}")
        print(f"   predicats : {g.get('predicats')}")
        if hors:
            print(f"   /!\\ classes hors ontologie : {hors}")
        done.append(meta)

    if done:
        total_co2 = sum(v["kgCO2eq"] for m in done for v in m["carbone"].values())
        print(f"\n{len(done)} document(s) extraits — {total_co2:.2e} kgCO2eq au total")
        (GRAPH_DIR / "_run_summary.json").write_text(
            json.dumps(done, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
