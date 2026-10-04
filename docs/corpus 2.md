# Corpus : du manifeste au graphe

Le corpus (documents institutionnels sous droits, entretiens anonymisés) **n'est pas dans le dépôt**. Il est
fourni par l'Enssib et se dépose dans `corpus/data/` (gitignoré) :

```
corpus/data/
  Ecoscience_Corpus - version 14_09_2026.xlsx   manifeste (feuille « Corpus - description »)
  Corpus/                                        fichiers livrés (PDF, docx, odt), sous-dossiers thématiques
  entretiens/                                    transcriptions anonymisées (docx)
  manifest_overrides.csv                         arbitrages manuels d'appariement (versionné)
  manifest_mapping.csv                           résultat de l'appariement (versionné)
  corpus_txt/                                    textes convertis + ingestion_manifest.csv (généré)
  graph/<slug>/                                  sorties nano-graphrag par document (généré)
```

## 1. Appariement manifeste ↔ fichiers — `scripts/match_manifest.py`

Le manifeste n'a pas de colonne « nom de fichier ». Le script apparie titre + URL + mots communs
(normalisation NFKD, `SequenceMatcher`) et produit `manifest_mapping.csv` avec un statut `auto | manuel |
orphelin`. Les cas douteux se tranchent dans `manifest_overrides.csv` (`ligne_xlsx, fichier, confiance,
commentaire`). Attention aux chemins macOS en NFD : le script normalise en NFC.

État au 4 octobre : 40 lignes ↔ 54 fichiers uniques, 14 orphelins, 5 lignes sans fichier, 5 doublons md5.

## 2. Conversion en texte — `scripts/convert_corpus.py`

docx (python-docx), odt (odfpy), pdf (PyMuPDF). Nettoyage : tables des matières, lignes de points de
conduite, folios ; garde-fou `MIN_CHARS` contre les PDF sans couche texte (à passer par OCR). Produit
`corpus_txt/documents/L<ligne>_<slug>.txt`, `corpus_txt/entretiens/…` et `ingestion_manifest.csv` (titre,
institution, date, nature, origine, mots-clés) qui alimentera les propriétés des nœuds documents.

## 3. Ingestion — `scripts/ingest.py`

```bash
api/.venv/bin/python corpus/scripts/ingest.py --only entretien_n2
api/.venv/bin/python corpus/scripts/ingest.py --ontology-version 1.1   # ontologie lue depuis l'API
```

Applique l'ontologie, lance `GraphRAG.ainsert` par document dans `corpus/data/graph/<slug>/`, écrit
`metadata.json` et imprime la distribution des classes et prédicats. Un `asyncio.run` par document :
`reset_clients()` est appelé entre deux, sinon « Event loop is closed ». Budget : 90 à 200 requêtes par
document, soit 5 à 8 documents par jour sur le quota Albert ; au-delà, repli OpenRouter.

## 4. Synchronisation — `scripts/sync.py`

Chunks d'abord (`cli/sync_to_railway.py` → `/admin/upload-book-data`), graphe ensuite
(`cli/sync_to_neo4j.py --genre Ecoscience --namespace-entities Ecoscience --ontology … --metadata …`).
Deux cibles existent aujourd'hui : la pile dédiée SemanticRag (cible de passation) et, pour l'historique, une
instance Aura partagée avec d'autres corpus où `genre=Ecoscience` isole les documents.

Sur la pile dédiée, Neo4j n'a pas de port public : la synchronisation se fait depuis l'intérieur du service
(`railway ssh --service api -- python cli/sync_to_neo4j.py …`). Éviter les arguments entre guillemets avec
`railway ssh` ; titre et auteur sont lus dans `metadata.json`.

Ne pas synchroniser pendant qu'un chercheur lance une évaluation : c'est le même service qui travaille.
