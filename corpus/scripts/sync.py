#!/usr/bin/env python3
"""Pousse les graphes Enssib extraits vers Railway (chunks) puis Neo4j (graphe).

Les deux projets — Borges (Fiction, Doleances) et SemanticRag — partagent la
meme instance Neo4j et le meme service Railway. La separation est logique :
genre `Ecoscience` sur les noeuds BOOK, prefixe `Ecoscience::` sur les
identifiants d'entites, liens SAME_AS bornes au corpus, labels de relation
restreints au vocabulaire de l'ontologie.

Ordre impose par le pipeline : les chunks d'abord (sync_to_railway, pour que
la provenance puisse afficher les verbatims), le graphe ensuite (sync_to_neo4j).

Usage :
    # le pipeline est ../api ; surcharger avec PIPELINE=... si besoin
    api/.venv/bin/python corpus/scripts/sync.py --only entretien_n2
    api/.venv/bin/python corpus/scripts/sync.py --skip-railway   # Neo4j seul
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENSSIB = HERE.parent  # dossier corpus/
GRAPH_DIR = ENSSIB / "data" / "graph"
PIPELINE = Path(os.environ.get(
    "PIPELINE", HERE.parent.parent / "api"))
PY = PIPELINE / ".venv" / "bin" / "python"
GENRE = "Ecoscience"
# Service qui expose /admin/upload-book-data. La variable GRAPHRAG_API_URL de
# Railway designe un autre service (borgesgraph, MCP doleances) : on epingle.
RECONCILIATION_API = "https://reconciliation-api-production.up.railway.app"
# Identifiants Aura : fichier telecharge a la creation de l'instance, hors depot.
AURA_CREDS = Path.home() / "Downloads" / "Neo4j-1cb26d6e-Created-2026-08-27.txt"


def env_with_secrets() -> dict:
    """Environnement du sous-processus : .env du pipeline + identifiants Aura."""
    env = dict(os.environ)
    for f in (PIPELINE / ".env", AURA_CREDS):
        if not f.exists():
            continue
        for line in f.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip())
    # Le client lit NEO4J_USER ; le fichier Aura fournit NEO4J_USERNAME.
    if "NEO4J_USER" not in env and "NEO4J_USERNAME" in env:
        env["NEO4J_USER"] = env["NEO4J_USERNAME"]
    env["GRAPHRAG_API_URL"] = RECONCILIATION_API
    # Python.org ne charge pas ses certificats racine : Aura en neo4j+s echoue sans ca.
    env.setdefault("SSL_CERT_FILE", subprocess.run(
        [str(PY), "-m", "certifi"], capture_output=True, text=True).stdout.strip())
    # Les scripts sont lances par chemin et non via `-m cli.X` : le paquet
    # `cli` importe ingest_book, qui tire Flask, inutile ici. PYTHONPATH rend
    # `services.*` importable depuis la racine du pipeline.
    env["PYTHONPATH"] = str(PIPELINE)
    return env


def run(cmd: list, env: dict) -> bool:
    print("   $", " ".join(str(c) for c in cmd[2:]))
    r = subprocess.run(cmd, cwd=PIPELINE, env=env)
    return r.returncode == 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="motif a chercher dans le nom du graphe")
    ap.add_argument("--ontology", default=str(ENSSIB / "ontology" / "v1.1.json"))
    ap.add_argument("--skip-railway", action="store_true")
    ap.add_argument("--skip-neo4j", action="store_true")
    args = ap.parse_args()

    # Un repertoire sans metadata.json est une extraction avortee : on l'ignore.
    dirs = sorted(d for d in GRAPH_DIR.iterdir()
                  if d.is_dir() and (d / "graph_chunk_entity_relation.graphml").exists()
                  and (d / "metadata.json").exists())
    if args.only:
        dirs = [d for d in dirs if args.only in d.name]
    if not dirs:
        sys.exit("aucun graphe extrait a synchroniser")

    env = env_with_secrets()
    for k in ("NEO4J_URI", "NEO4J_PASSWORD", "ADMIN_API_KEY"):
        if k not in env:
            sys.exit(f"{k} introuvable (ni dans {PIPELINE / '.env'} ni dans {AURA_CREDS})")

    ok = 0
    for i, d in enumerate(dirs, 1):
        meta = json.loads((d / "metadata.json").read_text(encoding="utf-8"))
        title = meta.get("titre") or d.name
        author = meta.get("institution") or ("Enssib - entretien" if meta.get("type") == "entretien" else "Enssib")
        print(f"[{i}/{len(dirs)}] {d.name}")

        if not args.skip_railway:
            if not run([str(PY), str(PIPELINE / "cli" / "sync_to_railway.py"), "--book-dir", str(d)], env):
                print("   ECHEC railway, on n'envoie pas le graphe sans ses chunks")
                continue
        if not args.skip_neo4j:
            if not run([str(PY), str(PIPELINE / "cli" / "sync_to_neo4j.py"),
                        "--book-dir", str(d), "--title", title, "--author", author,
                        "--genre", GENRE, "--namespace-entities", GENRE,
                        "--ontology", args.ontology,
                        "--metadata", str(d / "metadata.json")], env):
                print("   ECHEC neo4j")
                continue
        ok += 1

    print(f"\n{ok}/{len(dirs)} graphe(s) synchronise(s) — genre={GENRE}")


if __name__ == "__main__":
    main()
