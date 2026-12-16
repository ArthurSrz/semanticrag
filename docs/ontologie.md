# Ontologie : format, éditeur, versionnage, évaluation

## Format JSON (`corpus/ontology/v1.1.json`)

```json
{
  "version": "1.1", "parent": null, "status": "stable", "label": "Ontologie v1.1 (séance du 21/09)",
  "classes": [
    { "name": "Acteur", "description": "…",
      "properties": [ { "name": "type_acteur", "type": "enum", "source": "manifeste", "valeurs": ["…"] } ] }
  ],
  "relations": [
    { "name": "agit_sur", "inverse": "est_modifie_par", "domain": ["Activite"], "range": ["Objet"],
      "bidirectionnel": false, "example": "…",
      "properties": [ { "name": "intensite", "type": "reel", "statut": "a_instruire", "note": "…" } ] }
  ],
  "thesauri": [ { "name": "Thesaurus", "statut": "a_aligner" } ],
  "questions_de_recherche": [ "…" ]
}
```

- `status` : `brouillon` ou `stable` ; une version stable ne se réécrit pas, on en **dérive** une autre
  (`parent`).
- `source` d'une propriété : `extraction` (le modèle la renseigne), `manifeste` (vient du tableau de l'Enssib,
  jamais du modèle : type de document, date, institution), `thesaurus` (alignement).
- `statut: a_instruire` marque ce qui n'est pas résolu (pondération d'`influence`, polarité
  d'`a_une_opinion_sur`) sans le faire disparaître du schéma.
- `questions_de_recherche` est un héritage : le jeu de questions vit désormais à part (voir plus bas).

Classes v1.1 : Acteur, Activité, Objet, Document, Temporalité. Relations : réalise, agit_sur,
a_une_opinion_sur, cite_ou_ecrit, porte_sur, influence, a_pour_type.

## Comment l'ontologie contraint l'extraction

`apply_ontology()` réécrit les prompts de nano-graphrag : liste fermée de classes, liste fermée de prédicats
avec domaine/codomaine, exemples en français sur le domaine. La sortie est analysée par `parse_extraction()`
qui compte ce qui déborde. Sur le corpus, la dérive observée est nulle (aucune classe ni prédicat inventés) ;
les écarts restants sont des **violations de domaine**, par exemple un Acteur qui *agit sur* un Objet alors que
`agit_sur` est réservé aux Activités. Ce sont précisément les points que l'équipe doit arbitrer.

## L'éditeur (`web/src/components/OntologyEditor.tsx`)

- Canevas d3 : une classe est un cercle, une relation une flèche ; **on sélectionne une relation en cliquant
  sur son trait**. Panneau latéral pour éditer.
- Barre du haut : auteur (mémorisé dans le navigateur), message, Enregistrer, Stabiliser, Dériver.
- « Tester sur un extrait » : document + nombre de chunks ; résultat en graphe (`ExtractionPreview.tsx`),
  comparaison avant/après avec le schéma appliqué (`OntologyMini.tsx`).
- Test comparatif (`TestComparison.tsx`) : « Comparer à » (par défaut la version parente) lance deux extractions
  à la suite sur le même extrait et les mêmes questions, et les affiche côte à côte : écarts, entités nommées
  par les deux lectures avec la classe que chacune leur donne, réponses par question. « aucune » garde le test simple.
- « Évaluation » : préalables affichés (révision enregistrée, extrait choisi, questions cochées),
  estimation de durée et de requêtes, progression par passage, tables d'agrégat.
- Bandeau au-dessus du canevas : version affichée, et s'il s'agit du dernier enregistrement, d'un ancien
  (avec « Revenir au dernier ») ou d'un brouillon dérivé pas encore enregistré.
- « Versions » (en tête du panneau latéral) : toutes les versions, la plus récente en haut. « ouvrir » affiche
  une version dans l'éditeur, « comparer » en donne le diff. La version ouverte liste ses enregistrements
  (auteur, date, message) ; « restaurer » en charge un comme brouillon de travail, qui ne devient le dernier
  qu'après Enregistrer.
- « Questions de recherche » : édition du jeu de test, dernière réponse du GraphRAG sous chaque question,
  « Copier comme référence ».

## Versionnage collaboratif

Chaque `POST /api/ontology` écrit une révision immuable `ontology/history/v<version>/<horodatage-µs>-<auteur>.json`
puis la tête `ontology/v<version>.json`. Le client envoie `base_revision` ; si la tête a changé entre-temps,
l'API répond **409** avec la révision courante et l'éditeur propose de recharger. Une évaluation se rattache
toujours à une révision précise : un brouillon jamais enregistré ne peut pas être évalué.

## Évaluation

### Conformité (sans question)

Plusieurs passages sur le même extrait, agrégés par révision : taux de passages conformes, entités et
relations moyennes, violations moyennes et par relation, carbone. Seul un écart qui se répète est imputable
à l'ontologie plutôt qu'au modèle.

### Questions de recherche

Jeu partagé entre toutes les versions, stocké dans `ontology/questions.json` (archivé dans
`questions_history/` à chaque enregistrement), semé avec les cinq questions du 21 septembre :

```json
{ "id": "q4", "question": "Prescrit contre effectif : …", "reponse_attendue": "", "verbatims": [] }
```

Pour chaque passage avec des questions cochées, l'API construit un **mini-index nano-graphrag** à partir de
l'extrait, sous l'ontologie testée (`GraphRAG.ainsert` dans `ontology/benchmark/v<version>/<horodatage>/`,
conservé pour la provenance), puis pose chaque question en mode local (`aquery`, réponse en français).
Métriques, quand une réponse attendue existe :

| métrique | calcul |
|---|---|
| `lexical` | F1 unigramme entre réponse attendue et réponse obtenue, tokens normalisés (sans accents ni casse) |
| `semantique` | cosinus des embeddings bge-m3 (Albert) ; `null` si les embeddings sont indisponibles |
| `verbatims_dans_passage` / `verbatims_dans_reponse` | verbatims attendus retrouvés dans le passage, dans la réponse |
| `insuffisant` | la réponse est un refus (« insuffisant », « je ne dispose pas… », « no information »…) |

Sans réponse attendue : `reference_disponible: false`, métriques `null`, mais la réponse est affichée sous la
question pour aider l'équipe à rédiger la référence. Agrégat par révision × question dans
`GET /api/ontology/<v>/evaluations` (`questions`, `questions_lexical_moy`, `questions_taux_insuffisant`…).

Coût : un passage sans question ≈ 1 min et 2 requêtes ; avec questions ≈ 3-5 min et 15-25 requêtes.

### Lecture de la table question × révision

- `insuf.` : à chaque passage, le GraphRAG a répondu ne pas avoir de matière.
- `sans ref.` : il a répondu, mais aucune réponse attendue n'est rédigée.
- `·` : la question n'a été incluse dans aucun passage de cette révision.
- `0.31 / 0.78` : lexical / sémantique quand une référence existe.

Le choix de l'extrait pèse autant que l'ontologie : un chunk sur la segmentation d'images ne permet pas de
répondre sur l'écoresponsabilité, et le GraphRAG le dit.
