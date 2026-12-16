# SemanticRag

GraphRAG contraint par une **ontologie éditable**, construit pour l'équipe de recherche de l'Enssib
(Larroche, Guyon, Davat, Jacquemin) sur le corpus *écoresponsabilité et science ouverte* :
documents institutionnels et entretiens anonymisés.

L'idée : au lieu de laisser le modèle inventer ses types d'entités, l'équipe **déclare** une ontologie
(classes, relations, propriétés), la **teste** sur un extrait réel, compare avant/après, la **versionne**,
puis l'**évalue** sur ses questions de recherche. Le graphe produit est navigable jusqu'au passage de
texte qui fonde chaque réponse.

- Interface : https://semanticrag.vercel.app (éditeur d'ontologie : `/ontologie`)
- Mise en débat : https://arthursrz.github.io/semanticrag/ (trois ontologies, le même entretien, les mêmes questions)
- API : https://api-production-2979.up.railway.app (`/health`, `/api/ontology`, …)

## Architecture

```
web/   Next.js 16 ─────► api/   Flask + nano-graphrag ─────► Neo4j 5 (Railway)
(éditeur, explorateur)   │  extraction sous ontologie        (documents BOOK, entités, chunks)
                         │  mini-index GraphRAG par extrait
                         └─► Albert (Etalab)  ──repli──► OpenRouter
                             mistral-small 24b, bge-m3        mistral-small 3.2
```

| Dossier | Rôle |
|---|---|
| `api/` | API Flask + pipeline nano-graphrag forké (extraction contrainte, relations typées, repli de modèle), CLI de synchronisation. Python 3.11. |
| `web/` | Interface Next.js : éditeur d'ontologie (test sur extrait, versionnage, évaluation sur questions), explorateur 3D du graphe, requêtes GraphRAG avec provenance. |
| `corpus/` | Appariement manifeste ↔ fichiers, conversion en texte, ingestion, synchronisation ; ontologie v1.1 ; manifestes. **Le corpus lui-même reste hors dépôt.** |
| `docs/` | Architecture, ontologie et évaluation, corpus, déploiement, notes de séance. |

## Démarrage rapide

```bash
# API
cd api && python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env            # renseigner Neo4j, Albert, ADMIN_API_KEY
.venv/bin/python reconciliation_api.py   # http://localhost:5002

# Interface
cd web && npm ci && cp .env.example .env.local   # pointer sur l'API locale
npm run dev                      # http://localhost:3000 ; éditeur sur /ontologie
```

Sans Neo4j ni clé de modèle, l'API démarre quand même : les routes d'ontologie
(`/api/ontology`, `/api/ontology/questions`) lisent et écrivent sur disque (`ONTOLOGY_DIR`).

## Ce que fait l'éditeur d'ontologie

1. **Éditer** classes, propriétés (type, source : extraction / manifeste / thésaurus), relations
   (domaine, codomaine, inverse, propriétés « à instruire »).
2. **Tester sur un extrait** : l'ontologie affichée, enregistrée ou non, est envoyée au modèle sur 1 à 3
   chunks d'un document ; le résultat est un graphe (orange : relation hors domaine, rouge : prédicat hors
   vocabulaire, gris : classe non déclarée), avec le prompt exact et l'empreinte carbone de l'appel.
3. **Comparer** avant/après une modification, schéma appliqué et graphe extrait côte à côte.
4. **Versionner** : révisions immuables signées (auteur, message), détection de conflit, historique
   comparable et restaurable, dérivation d'une version stable.
5. **Évaluer** une révision : plusieurs passages agrégés (conformité, violations, carbone) et, pour chaque
   question de recherche cochée, une vraie requête nano-graphrag sur un mini-index construit à partir de
   l'extrait, comparée à la réponse attendue quand l'équipe l'a rédigée.

Détails : [docs/ontologie.md](docs/ontologie.md).

## État (4 octobre 2026)

- 19 documents extraits sous l'ontologie v1.1 et synchronisés : 15 documents du manifeste, 4 entretiens.
- Ontologie v1.1 stable, v1.2 en brouillon avec trois révisions.
- Jeu de questions semé avec les cinq questions de la séance du 21 septembre ; réponses attendues à rédiger
  par l'équipe (attendues le 17 novembre).

## Limites connues

- **Quota Albert : 1 000 requêtes/jour** sur la clé Enssib ; un document coûte 90 à 200 requêtes. Au-delà,
  le repli OpenRouter prend le relais automatiquement (modèle effectif journalisé), mais **le carbone n'est
  mesuré que sur Albert**.
- Un passage d'évaluation avec cinq questions dure 3 à 5 minutes ; le proxy Vercel expire à 5 minutes, le
  serveur termine et enregistre quand même.
- Les relations `influence` (pondération) et `a_une_opinion_sur` (polarité) sont déclarées « à instruire »
  dans l'ontologie : aucune méthode n'est arrêtée.

## Liens

| Élément | URL |
|---|---|
| Dépôt GitHub (public) | https://github.com/ArthurSrz/semanticrag |
| Page de mise en débat (GitHub Pages, source : `site/debat/`) | https://arthursrz.github.io/semanticrag/ |
| CI GitHub Actions | https://github.com/ArthurSrz/semanticrag/actions |
| Interface (Vercel) | https://semanticrag.vercel.app |
| Éditeur d'ontologie | https://semanticrag.vercel.app/ontologie |
| Projet Vercel (tableau de bord) | https://vercel.com/arthursrzs-projects/semanticrag |
| API : état | https://api-production-2979.up.railway.app/health |
| API : documents du corpus | https://api-production-2979.up.railway.app/books?genre=Ecoscience |
| API : ontologies | https://api-production-2979.up.railway.app/api/ontology |
| API : questions de recherche | https://api-production-2979.up.railway.app/api/ontology/questions |
| API : évaluations de la v1.2 | https://api-production-2979.up.railway.app/api/ontology/1.2/evaluations |
| Projet Railway (tableau de bord) | https://railway.com/project/3ddbadf7-4c38-430a-990e-a4fe87ae9d7c |
| Service Railway `api` | https://railway.com/project/3ddbadf7-4c38-430a-990e-a4fe87ae9d7c/service/1a4770c9-349b-4fbd-bc9e-059fc07485de |
| Service Railway `neo4j` | https://railway.com/project/3ddbadf7-4c38-430a-990e-a4fe87ae9d7c/service/1e3417bc-c2c3-4bff-8aca-ab77fb2ba6aa |
| Albert (API Etalab) | https://albert.api.etalab.gouv.fr |
| OpenRouter (repli) | https://openrouter.ai |
| nano-graphrag (projet d'origine du pipeline) | https://github.com/gusye1234/nano-graphrag |

## Documentation

- [docs/architecture.md](docs/architecture.md) : pipeline, extraction contrainte, modèle Neo4j, API
- [docs/ontologie.md](docs/ontologie.md) : format JSON, éditeur, versionnage, évaluation, questions
- [docs/corpus.md](docs/corpus.md) : manifeste, conversion, ingestion, synchronisation
- [docs/deploiement.md](docs/deploiement.md) : Railway, Vercel, variables, secrets, passation
- [docs/seances/](docs/seances/) : notes et captures des séances
