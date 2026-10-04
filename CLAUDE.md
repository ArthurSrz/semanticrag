# SemanticRag : repères pour le développement

Monorepo : `api/` (Flask + nano-graphrag forké, Python 3.11), `web/` (Next.js 16), `corpus/` (scripts et
ontologie), `docs/`. Lire `README.md` puis `docs/architecture.md` avant de modifier.

## Principes d'interface

1. **Pas de nœud orphelin** affiché : un nœud visible a toujours au moins une relation.
2. **Les documents au centre** : les nœuds documents (label `BOOK`, hérité) sont le cœur des requêtes et des vues.
3. **Les ponts d'abord** : les zones inter-documents sont ce que le GraphRAG doit investiguer en priorité.
4. **De l'espace entre les nœuds** pour lire les relations.
5. **Interprétabilité de bout en bout** : du chunk de texte jusqu'à la réponse, en passant par les nœuds et
   relations qui l'ont fondée.

## Règles de travail

- Secrets uniquement dans `api/.env` et `web/.env.local` (gitignorés) ; ne jamais les afficher ni les commiter.
- Le corpus (`corpus/data/`) reste hors dépôt.
- L'API doit tourner (Railway ou local) avant de tester l'interface ; résoudre les erreurs console avant d'aller
  plus loin ; ne pas « vider le cache » pour contourner un problème de build, chercher la cause.
- Déploiement : `railway up --service api` depuis `api/`, `vercel --prod --yes` depuis `web/`.
- Ne pas lancer de synchronisation de graphes pendant qu'une évaluation tourne dans l'éditeur.
