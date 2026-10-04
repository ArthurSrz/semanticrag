# Architecture

## Vue d'ensemble

```
            ┌────────────────────────┐        ┌──────────────────────────────┐
navigateur ─┤ web/  Next.js (Vercel) ├──────► │ api/  Flask + nano-graphrag  │
            │ /           explorateur│ proxys │ (Railway, 1 worker gthread)  │
            │ /ontologie  éditeur    │        │                              │
            └────────────────────────┘        │  /books /graph /chunks /query│──► Neo4j 5
                                              │  /api/ontology/*             │    (Railway, volume /data)
                                              │  /admin/upload-book-data     │
                                              └──────────────┬───────────────┘
                                                             │ volume /book-data-volume
                                                             │   <slug>/kv_store_text_chunks.json …
                                                             │   ontology/ v1.1.json, history/, evaluations/, benchmark/, questions.json
                                                             ▼
                                                   Albert (Etalab) ──429/5xx/401──► OpenRouter
```

Les proxys Next.js (`web/src/app/api/*`) ne font que relayer vers l'API en ajoutant la clé admin côté
serveur : le navigateur ne voit jamais de secret.

## Pipeline d'extraction (`api/nano_graphrag/`)

Fork de nano-graphrag. Trois ajouts propres à SemanticRag :

- **`ontology.py`** : charge une ontologie JSON, l'injecte dans les prompts (`apply_ontology`), rend le prompt
  d'extraction (`render_prompt`) et analyse une sortie du modèle (`parse_extraction`) : entités, relations,
  classes et prédicats hors vocabulaire, violations de domaine/codomaine. Les comparaisons de noms passent par
  `ascii_key` (sans accents, majuscules) parce que le modèle écrit « situé » pour `situe`.
- **`_op.py`** : les relations portent un **type** (6e champ du tuple), fusionné par vote majoritaire quand
  plusieurs chunks décrivent la même arête ; le type est persisté sur l'arête du GraphML.
- **`llm_providers.py`** : fournisseurs OpenAI-compatibles (Albert par défaut), registre carbone alimenté par
  `usage.impacts` d'Albert, `chat_completion()` avec repli automatique sur OpenRouter (quota journalier, erreur
  de connexion, 5xx, clé révoquée) et repli « collant » une heure après un quota épuisé. Les embeddings restent
  sur Albert (`bge-m3`, 1024 dimensions) : changer d'espace vectoriel invaliderait les index.

Ordre d'un document : conversion en texte (`corpus/scripts/convert_corpus.py`) → `GraphRAG.ainsert` sous
ontologie (`corpus/scripts/ingest.py`) → envoi des chunks sur le volume de l'API (`cli/sync_to_railway.py`)
→ synchronisation du graphe dans Neo4j (`cli/sync_to_neo4j.py`).

## Modèle Neo4j

- `(:BOOK {id, title, author, genre, …métadonnées du manifeste})` : un nœud par document ; `genre` isole le
  corpus (`Ecoscience`). Le label `BOOK` est une contrainte héritée du pipeline, pas un choix de modélisation.
- `(:Entity {id, name, type, description})` : `id` préfixé par le corpus (`Ecoscience::…`) ; `type` est une
  classe de l'ontologie.
- Relations typées : le prédicat devient le **label** de la relation (`REALISE`, `AGIT_SUR`, `INFLUENCE`…),
  restreint au vocabulaire de l'ontologie ; hors vocabulaire → `RELATED_TO`. Propriétés : `description`,
  `weight`, `relation_type`.
- `(:Entity)-[:EXTRACTED_FROM]->(:Chunk {id, book_id, order})` : provenance ; le contenu des chunks est servi
  depuis le volume, pas depuis Neo4j.
- `SAME_AS` entre entités homonymes **borné au même genre** : les corpus hébergés sur une même instance ne se
  mélangent pas.

## API Flask (`api/reconciliation_api.py` + `api/endpoints/`)

| Route | Rôle |
|---|---|
| `GET /health`, `GET /books?genre=` | état, liste des documents |
| `GET /graph/nodes`, `/graph/relationships`, `/graph/search` | lecture du graphe |
| `GET /chunks/find/<id>` | texte d'un chunk (provenance) |
| `POST /query`, `/query/local`, `/query/multi-book` | requête GraphRAG (local / global) avec trace des entités et communautés utilisées |
| `POST /admin/upload-book-data` | dépôt des chunks d'un document sur le volume (clé admin) |
| `GET/POST /api/ontology`, `/<v>`, `/<v>/history[/<rev>]` | ontologies, révisions immuables, conflit 409 |
| `GET/POST /api/ontology/questions` | jeu de questions de recherche, partagé entre versions |
| `GET /api/ontology/samples`, `POST /api/ontology/test` | documents disponibles ; test d'une ontologie sur 1-3 chunks, option `questions` et `record` |
| `GET /api/ontology/<v>/evaluations` | agrégat par révision et par question |

Détail des formats dans [ontologie.md](ontologie.md). Le serveur tourne sous gunicorn, un worker threadé,
délai 900 s : un passage d'évaluation (extraction + mini-index + requêtes) peut dépasser 5 minutes.
