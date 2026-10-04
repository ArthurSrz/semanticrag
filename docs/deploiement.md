# Déploiement et passation

## Liens directs

| Élément | URL |
|---|---|
| Dépôt GitHub (privé) | https://github.com/ArthurSrz/semanticrag |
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

## Pile de production (Railway, projet `semanticrag`)

| Service | Image / source | Volume | Notes |
|---|---|---|---|
| `neo4j` | `neo4j:5.26-community` | `/data` | joignable en interne : `bolt://neo4j.railway.internal:7687` ; pas de port public |
| `api` | `api/Dockerfile` (Python 3.11, torch CPU) | `/book-data-volume` | gunicorn 1 worker gthread × 4 threads, délai 900 s |

Variables du service `api` : `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD`, `ADMIN_API_KEY`, `LLM_PROVIDER=albert`,
`ALBERT_API_KEY`, `ALBERT_BASE_URL`, `ALBERT_MODEL`, `ALBERT_EMBEDDING_MODEL`, `OPENROUTER_API_KEY`,
`OPENROUTER_FALLBACK_MODEL`, `PORT=8080`, `CORS_ORIGINS`. Voir `api/.env.example`.

Déployer : `cd api && railway up --service api` (le dossier est lié au projet avec `railway link`).
`.railwayignore` exclut `.venv`, `.env*` et les données.

## Interface (Vercel, projet `semanticrag`)

Variables : `NEXT_PUBLIC_RECONCILIATION_API_URL`, `GRAPHRAG_API_URL`, `ONTOLOGY_API_URL`, `ONTOLOGY_ADMIN_KEY`,
`NEXT_PUBLIC_CORPUS_GENRE=Ecoscience`, `NEXT_PUBLIC_APP_TITLE`, `NEXT_PUBLIC_APP_SUBTITLE`. Voir `web/.env.example`.

Déployer : `cd web && vercel --prod --yes` (dossier lié au projet). `vercel.json` fixe `framework: nextjs` ;
`maxDuration = 300` sur la route de test d'ontologie.

## Déploiement automatique depuis GitHub (à activer dans les tableaux de bord)

- Railway : service `api` → Settings → Source → connecter `ArthurSrz/semanticrag`, **Root Directory `api`**,
  branche `main`.
- Vercel : projet `semanticrag` → Settings → Git → connecter le dépôt, **Root Directory `web`**.

Une fois fait, chaque push sur `main` déploie ; la CI GitHub (`.github/workflows/ci.yml`) vérifie typage et
build avant.

## Secrets

Aucun secret dans le dépôt. En local : `api/.env` et `web/.env.local` (gitignorés, mode 600). La clé Albert
est fournie par l'Enssib ; la clé OpenRouter sert de repli. Rotation : changer la variable sur Railway/Vercel
et redéployer.

## Passation

1. Transférer le dépôt GitHub (privé) à l'organisation de l'Enssib ou y ajouter les mainteneurs.
2. Transférer les projets Railway et Vercel (ou recréer : le `Dockerfile` et `vercel.json` suffisent ; les
   données du volume se régénèrent avec `corpus/scripts/ingest.py` + `sync.py`).
3. Remplacer les clés (Albert, OpenRouter, `ADMIN_API_KEY`, mot de passe Neo4j).
4. Vérifier : `GET /health` → 200, `GET /api/ontology/questions` → 5 questions, `/ontologie` → test sur un
   extrait fonctionne.

## Pannes vues et leur cause

| Symptôme | Cause | Réponse |
|---|---|---|
| 429 « 1000 requests per day exceeded » | quota Albert | repli OpenRouter automatique ; carbone non mesuré ; demander une clé à quota supérieur |
| « WORKER TIMEOUT » dans les logs, passage perdu | gunicorn sync 300 s (ancienne config) | gthread + 900 s |
| Interface : « le proxy a expiré mais le serveur a terminé » | passage > 5 min | normal ; l'agrégat compte les passages réellement enregistrés |
| « Event loop is closed » | client HTTP réutilisé entre deux `asyncio.run` | `reset_clients()` |
| Entités d'un autre corpus visibles | genre manquant à l'ingestion | toujours `--genre` + `--namespace-entities` |
