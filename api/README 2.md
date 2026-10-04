# api/ — API Flask et pipeline

```bash
python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/python reconciliation_api.py        # http://localhost:5002
```

- `reconciliation_api.py` — application Flask (graphe, chunks, requêtes GraphRAG, admin).
- `endpoints/ontology.py` — ontologies, révisions, questions, test et évaluation.
- `nano_graphrag/` — pipeline forké : `ontology.py`, `llm_providers.py`, relations typées dans `_op.py`.
- `cli/` — `sync_to_railway.py` (chunks vers le volume), `sync_to_neo4j.py` (graphe vers Neo4j).
- `Dockerfile`, `entrypoint.sh`, `railway.toml` — déploiement Railway.

Routes et formats : [../docs/architecture.md](../docs/architecture.md), [../docs/ontologie.md](../docs/ontologie.md).
