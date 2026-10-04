# SemanticRag — récapitulatif des questions de recherche

*Issu de la séance de cadrage du 21 septembre 2026. À compléter par l'équipe avant la séance du 6 octobre.*

Ces questions ne sont pas un ornement : elles servent de **jeu de test**. C'est à
leur aune qu'on jugera si une ontologie donnée est pertinente, et c'est sur elles
que portera la comparaison analyse manuelle / LLM seul / RAG / GraphRAG. Sans ce
point fixe, les itérations sur l'ontologie n'ont pas de critère d'arrêt.

## Les cinq questions relevées en séance

1. **Représentations de l'écoresponsabilité.** Quelles sont les représentations de
   l'écoresponsabilité selon le type d'acteur — médiateur de la donnée, institutionnel
   du ministère, acteur du numérique responsable — et comment les confronter ?

2. **Influence entre les deux communautés.** Y a-t-il influence de la communauté
   « numérique écoresponsable » vers la communauté « science ouverte » ? À partir de
   quand, et avec quelle épaisseur ? *(Sens privilégié par l'équipe ; la réciproque
   reste à vérifier.)*

3. **Zones de passation.** Quels sont les nœuds intermédiaires qui font la jonction
   entre les deux communautés ? L'analyse de ponts sur le graphe peut être confrontée
   à la pré-analyse déjà esquissée par l'équipe — sans la lui donner en entrée, pour
   ne pas orienter le résultat.

4. **Prescrit contre effectif.** Les règles institutionnelles sont-elles appliquées,
   détournées, ou devancées ? Le cas relevé en séance : des médiateurs de la donnée
   intégrant l'écoresponsabilité à leurs supports de formation par conviction
   personnelle, non par injonction.

5. **Remontée du terrain.** Le terrain influence-t-il en retour le discours
   institutionnel ? Autrement dit, à quel moment les plans officiels de la science
   ouverte se mettent-ils à parler d'environnement ?

## Questions à ajouter

> *À compléter par l'équipe — la liste ci-dessus est ce qui a été dit le 21/09,
> pas ce que le projet doit couvrir.*

-
-

## Comment on saura qu'une réponse est bonne

Point non tranché le 21 septembre. Valérie proposait de « se replonger dans les
documents » ; Ambre demandait que chaque réponse fasse remonter des **verbatims**
permettant de vérifier qu'un résumé correspond bien à ce qui a été dit.

La piste esquissée, à valider :

- l'équipe consigne ses convictions d'analyse sur un échantillon — ce qui constitue
  une référence ;
- on mesure l'écart entre cette référence et la sortie du graphe, par une distance
  lexicale (Levenshtein) et une distance sémantique (embeddings) ;
- toute réponse reste traçable jusqu'au chunk source, ce qui permet la vérification
  manuelle quelle que soit la métrique.

Cette référence manuelle est attendue pour le **17 novembre**. Sa forme — grille,
annotations, texte libre — conditionne ce qu'on peut automatiser : c'est à cadrer
maintenant, pas en novembre.

## Deux points de modélisation non résolus

Ils sont portés dans l'ontologie comme « à instruire », et non comme acquis.

**Pondération de la relation `influence`.** Aucune méthode arrêtée. Trois signaux
sont disponibles dans le corpus : la citation explicite, la reprise lexicale, et
l'antériorité — un interviewé ne peut pas citer un document postérieur à son
entretien, critère d'exclusion proposé par Ambre. Une heuristique combinant les
trois est proposable ; un score unique et opaque ne l'est pas.

**Polarité de la relation `a une opinion sur`.** L'équipe veut pouvoir dire
« ici c'est positif, là c'est négatif », et retrouver le passage. La polarité sera
donc portée comme propriété de la relation, systématiquement accompagnée du
verbatim qui la fonde.

## L'éditeur d'ontologie — ce que vous pourrez manipuler le 6 octobre

Adresse : `https://semanticrag.vercel.app/ontologie` (lien « Ontologie » depuis le graphe).

Votre ontologie v1.1 y est chargée telle que formalisée le 21 septembre : cinq
classes (Acteur, Activité, Objet, Document, Temporalité), sept relations, et les
propriétés de chacune. Sur le canevas, une classe est un cercle, une relation
une flèche nommée ; on déplace, on clique, on édite dans le panneau de droite.

Ce qu'il permet :

- **Éditer** — renommer ou ajouter une classe ; ajouter une propriété et dire qui la
  renseigne (le modèle, le manifeste du corpus, ou un alignement sur un thésaurus) ;
  tracer une relation entre deux classes, fixer son domaine et son codomaine, son
  inverse, ses propriétés — y compris celles marquées *à instruire* (polarité
  d'une opinion, intensité d'une influence).
- **Versionner** — une version *stabilisée* ne se modifie plus ; on en *dérive* une
  nouvelle pour essayer autre chose. L'historique garde la filiation (v1.1 → v1.2 →
  …), et un comparateur montre ce qui change entre deux versions.
- **Tester sur un extrait** — le point central. Le bouton envoie l'ontologie
  affichée, enregistrée ou non, au modèle sur un passage réel d'un entretien, et
  rend en une trentaine de secondes **un graphe** : chaque entité extraite est un
  nœud coloré par sa classe, chaque relation une arête portant son prédicat. Les
  écarts se voient d'un coup d'œil — arête orange pour une relation qui viole son
  domaine, rouge pour un prédicat hors vocabulaire, nœud gris pointillé pour une
  entité d'une classe non déclarée. À côté, le résumé chiffré, l'empreinte carbone
  de l'appel et le prompt exact que le modèle a reçu. Rien n'est écrit en base :
  on juge avant de figer.

Deux garde-fous intégrés : une classe qu'aucune relation ne touche est signalée
(elle produirait des nœuds orphelins — c'est le cas de *Temporalité* dans la v1.1
telle que livrée), et une version ne peut être stabilisée tant qu'elle contient
une incohérence.

Ce que les premiers tests ont montré sur l'entretien n° 2 : une dizaine d'entités
et de relations par extrait, toutes dans le vocabulaire déclaré, mais des relations
hors domaine à chaque passage — le modèle fait *agir* des chercheurs (des Acteurs)
sur des données cliniques alors que `agit_sur` est réservé aux Activités ; et dès
qu'on relie Temporalité à Activité pour corriger l'orphelin, il veut aussi dater des
Objets (« 20 ans plus tôt » → « réglementation sur les données cliniques »). C'est
exactement le type d'écart qui doit nourrir l'itération : soit la règle est trop
stricte, soit le modèle a mal classé — et c'est à vous d'en décider, pas à l'outil.

## Deux constats techniques à rapporter en séance

**Albert mesure déjà le carbone.** Chaque réponse de l'API renvoie l'énergie
consommée et les émissions de la requête (`usage.impacts` : kWh et kgCO2eq).
La bibliothèque EcoLogits annoncée dans la proposition devient inutile : la donnée
d'impact vient de l'API elle-même, officiellement, requête par requête. C'est plus
solide qu'une estimation externe, et cohérent avec une API d'État.

Premier chiffre obtenu sur un extrait d'entretien du corpus, à tâche identique :

| Modèle | Entités | Relations | Empreinte |
|---|---|---|---|
| `mistral-small-3-2-24b` | 20 | 22 | 2,1 × 10⁻⁵ kgCO₂eq |
| `gpt-oss-120b` | 26 | 0 | 1,5 × 10⁻⁴ kgCO₂eq |

Le plus gros modèle consomme **sept fois plus** et produit ici un résultat moins
utilisable : il dépense son budget de sortie en raisonnement et n'extrait aucune
relation. C'est exactement le type d'arbitrage que le projet cherche à documenter.

**Le catalogue Albert suffit à la comparaison multi-modèles.** Onze modèles sont
disponibles, dont quatre familles distinctes en génération de texte (gpt-oss,
Mistral, Gemma, DeepSeek) et un modèle d'embedding multilingue adapté au français
(`bge-m3`, dimension 1024). Le recours à OpenRouter n'est donc pas nécessaire ; il
reste branchable si un modèle précis venait à manquer.

## Ce qui est attendu de l'Enssib

- Les **entretiens restants** : 4 transcriptions anonymisées sont en main (n° 2 à 5),
  sur une douzaine réalisées en 2025, plus deux prévues en 2026 (Roussilhe, Stolh).
- Le **corpus** : 45 lignes au manifeste pour 59 fichiers livrés. 21 fichiers n'ont
  aucune ligne correspondante, 5 lignes n'ont aucun fichier, et les métadonnées
  (nature, origine, statut) manquent sur une ligne sur trois. La liste détaillée est
  jointe.
- Les **2 documents en accès réservé** : utilisables dans un graphe hébergé en cloud UE ?
- La **clé Albert**, l'accès **Resana**, et l'instruction d'un compte **Humanum / IN2P3**.
