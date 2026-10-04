# État du corpus Ecoscience au 2 octobre 2026

*Annexe au récapitulatif de la séance du 6 octobre, établie à partir de
`Ecoscience_Corpus - version 14_09_2026.xlsx` et du dossier `Corpus/`.*

Le manifeste ne comporte pas de colonne « nom de fichier ». L'appariement entre
les deux a donc été reconstruit par similarité de titre et d'URL, puis arbitré à
la main. Il demande votre validation sur les points ci-dessous.

## Vue d'ensemble

- **45 lignes** au manifeste pour **54 fichiers distincts** (59 livrés, 5 doublons exacts)
- **40 lignes appariées** à un fichier, dont 3 reposant sur notre jugement
- **5 lignes sans fichier** dans le corpus
- **14 fichiers sans ligne** au manifeste
- **17 documents** portent « Indexation : Complet » — c'est le sous-ensemble retenu
  pour le premier graphe, avec les 4 entretiens anonymisés

## Métadonnées manquantes

- **Nature du document** : non renseignée sur 19 lignes sur 45
- **Origine** : non renseignée sur 19 lignes sur 45
- **Statut** : non renseignée sur 14 lignes sur 45
- **Indexation réalisée** : non renseignée sur 27 lignes sur 45

## 1. Appariements à confirmer

Ces trois rapprochements reposent sur un jugement de notre part :

- **ligne 11** — « Souveraineté, sécurité, intégrité, sobriété... Nouveaux défis pour la sc »  
  → `DipSO_Bilan_2025.pdf`  
  *DipSO INRAE - a confirmer avec l'Enssib*
- **ligne 23** — « Radiologie et Écoresponsabilité. Sur la voie de la  Green Radiology »  
  → `Ecoresponsabilité - Imagerie/Livret blanc - version web 10 dec 2021_ecoresponsabilité radiologie.pdf`  
  *Green Radiology - livret blanc SFR a confirmer*
- **ligne 44** — « Référentiel de connaissances pour un numérique éco-responsable »  
  → `referentiel.pdf`  
  *Referentiel de connaissances numerique eco-responsable - leve la collision avec L21*

## 2. Lignes du manifeste sans fichier

- **ligne 5** — « Ecoresponsabilité : des outils au service de la communauté des chercheur » — Page d'actualite INSERM - pas de fichier dans le corpus
- **ligne 16** — « Intégration et utilisation secondaire des données de santé hospitalières » — These de doctorat - dossier Donnees secondaires en sante vide
- **ligne 17** — « Usage Secondaire des données de santé » — Usage secondaire des donnees de sante - pas de fichier
- **ligne 31** — « L’éco-responsabilité en santé : les pharmaciens à la croisée des chemins » — Doublon de la ligne 32 (meme titre) - ligne manifeste redondante
- **ligne 38** — « Impacts environnementaux de la gestion et de l’ouverture des données » — Universite Paris Saclay - pas de fichier identifie

## 3. Fichiers sans ligne au manifeste

Faut-il les intégrer au corpus sans métadonnées, ou les écarter ?

- `Corpus One Health érhique déontologie.docx`
- `EcoInfo.pdf`
- `Ecoconception/Fiche pratique Open source référentiel écoconception.pdf`
- `Ecoconception/Fiche pratique données chaudes et froides Référentiel l'écoconception (1).pdf`
- `Ecoconception/Fiche pratique hébergement référentiel général d'écoconception 2024.pdf`
- `Ecoconception/doc complet referentiel_general_ecoconception_des_services_numeriques_version_2024.pdf`
- `Ecoresponsabilité INSERM.odt`
- `Ethique déontologie recherche responsable/L’avis 43 du Comets _ Ambitions et limites d’un exercice de réflexivité institutionnelle sur la responsabilité environnementale des sciences (France).pdf`
- `Ethique/Ethique environnementale et recherche/AVIS-2022-Comets enheux environnementaux recherche.pdf`
- `Ethique/Ethique environnementale et recherche/Avis-15 droits et devoirs des scientifiques urgence environnemeantale 2023.pdf`
- `Ethique/Ethique numérique en santé/JFR 2023 _ Numérique éthique et éco-responsable_Madeleine Cavet.pdf`
- `Ethique/Ethique numérique en santé/liens vers pages agence  du numérique en santé.docx`
- `Objectif-numerique-eco-responsable-Journee-detude-ABF-BPI-12-12-23-mélanie LetorrecPour-une-transition-ecologique-des-bibliotheques (1).pdf`
- `inserm institut Pasteur biomérieux.docx`

## 4. Fichiers inexploitables en l'état

**Coquilles de lien** — fichiers .docx ne contenant qu'une URL :

- `Document de communication impacts environnementaux données de la recherche.docx` (120 caractères)
- `Ecoconception/DesignerResponsables.docx` (58 caractères)

Ils sont exclus de l'ingestion : un document vide produirait un nœud sans aucune
relation. Le contenu réel est-il récupérable ?

**PDF sans couche texte** — une reconnaissance optique est nécessaire :

- `Ecoconception/AFNOR Spec-EcoConception -.pdf` (60 pages)
- `Ecoconception/Fiche pratique Open source référentiel écoconception.pdf`
- `Ecoconception/Fiche pratique hébergement référentiel général d'écoconception 2024.pdf`

## 5. Doublons exacts

Fichiers rigoureusement identiques présents dans deux dossiers :

- `Charte-francaise-de-deontologie-des-metiers-de-la-recherche-2015.pdf` — dans `Ethique/` et `Ethique déontologie recherche responsable/`
- `Avis-15.pdf` — dans `Ethique/` et `Ethique déontologie recherche responsable/`
- `Guide pratique_éthique de la recherche_2026.pdf` — dans `Ethique/` et `Ethique déontologie recherche responsable/`
- `Ethique_deontologie_IS.pdf` — dans `Ethique/` et `Ethique déontologie recherche responsable/`
- `Fiche pratique données chaudes et froides…(1).pdf` — doublon interne à `Ecoconception/`

Un seul exemplaire est ingéré, sans quoi le graphe compterait deux fois les mêmes entités.

## 6. Mise à jour Resana

Clémence a actualisé le tableau depuis la version du 14/09 analysée ici. L'appariement
sera rejoué sur la version à jour dès que nous y aurons accès.
