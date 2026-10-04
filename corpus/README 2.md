# corpus/ — scripts, ontologie, manifestes

Flux : `match_manifest.py` (manifeste ↔ fichiers) → `convert_corpus.py` (texte + ingestion_manifest.csv)
→ `ingest.py` (extraction sous ontologie) → `sync.py` (chunks puis graphe). Détails : [../docs/corpus.md](../docs/corpus.md).

- `ontology/v1.1.json` — ontologie de la séance du 21 septembre 2026 (source de vérité initiale ; les
  versions suivantes vivent dans l'API, voir `docs/ontologie.md`).
- `data/manifest_overrides.csv`, `data/manifest_mapping.csv` — appariement, versionnés.
- `data/` — le reste (corpus, entretiens, graphes) est fourni par l'Enssib et reste hors dépôt.

Les scripts cherchent le pipeline dans `../api` (variable `PIPELINE` pour surcharger) et sa `.venv`.
