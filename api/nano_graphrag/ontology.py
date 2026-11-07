"""Contraint l'extraction nano-graphrag par une ontologie versionnee.

Par defaut, nano-graphrag impose quatre types d'entites en dur
(`PROMPTS["DEFAULT_ENTITY_TYPES"]`), ne typpe pas les relations, et demande au
modele de repondre en anglais. Pour un corpus SHS francais modelise par une
equipe de recherche, ces trois choix sont a reprendre.

Ce module charge une ontologie JSON (classes, relations, proprietes) et la
projette dans `PROMPTS`, de sorte que l'extracteur ne produise que les classes
et les predicats declares. C'est le point de jonction entre l'editeur
d'ontologie de l'interface et le pipeline d'extraction.

    from nano_graphrag.ontology import Ontology, apply_ontology
    apply_ontology(Ontology.load("enssib/ontology/v1.1.json"))
    GraphRAG(working_dir=...)   # instancier APRES

Le format d'enregistrement d'une relation gagne un champ `relation_type`
intercale avant le poids :

    ("relationship"<|>source<|>cible<|>description<|>type_relation<|>poids)

`_op.py` lit la description en position 3 et le poids en derniere position :
l'ajout reste donc retrocompatible avec les graphes deja extraits.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .prompt import PROMPTS

# Enregistre l'ontologie active, pour que le pipeline puisse la tracer dans les
# metadonnees d'un job d'ingestion (deux corpus extraits sous deux ontologies
# differentes ne sont pas comparables).
_ACTIVE: "Ontology | None" = None


@dataclass
class Ontology:
    version: str
    label: str
    classes: list[dict[str, Any]] = field(default_factory=list)
    relations: list[dict[str, Any]] = field(default_factory=list)
    raw: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def load(cls, path: str | Path) -> "Ontology":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls.from_dict(data)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Ontology":
        missing = [k for k in ("version", "classes", "relations") if k not in data]
        if missing:
            raise ValueError(f"ontologie incomplete, champs manquants : {missing}")
        onto = cls(
            version=str(data["version"]),
            label=data.get("label", f"Ontologie {data['version']}"),
            classes=data["classes"],
            relations=data["relations"],
            raw=data,
        )
        onto.validate()
        return onto

    # -- introspection ----------------------------------------------------
    @property
    def class_names(self) -> list[str]:
        return [c["name"] for c in self.classes]

    @property
    def relation_names(self) -> list[str]:
        return [r["name"] for r in self.relations]

    def validate(self) -> None:
        """Verifie que domaine et codomaine de chaque relation existent."""
        known = set(self.class_names) | {"Thesaurus"}
        for r in self.relations:
            for slot in ("domain", "range"):
                for cls_name in r.get(slot, []):
                    if cls_name not in known:
                        raise ValueError(
                            f"relation '{r['name']}' : {slot} '{cls_name}' "
                            f"n'est pas une classe declaree ({sorted(known)})")

    # -- rendu pour le prompt ---------------------------------------------
    def describe_classes(self) -> str:
        lines = []
        for c in self.classes:
            lines.append(f"- {c['name']} : {c.get('description', '').strip()}")
            props = [p for p in c.get("properties", [])
                     if p.get("source") != "manifeste"]
            if props:
                rendered = []
                for p in props:
                    if p.get("type") == "enum" and p.get("valeurs"):
                        rendered.append(f"{p['name']} (parmi : {', '.join(p['valeurs'])})")
                    else:
                        rendered.append(p["name"])
                lines.append(f"    proprietes a renseigner si le texte les donne : {'; '.join(rendered)}")
        return "\n".join(lines)

    def describe_relations(self) -> str:
        lines = []
        for r in self.relations:
            dom = " | ".join(r.get("domain", [])) or "?"
            rng = " | ".join(r.get("range", [])) or "?"
            line = f"- {r['name']} : {dom} -> {rng}"
            if r.get("inverse"):
                line += f"  (inverse : {r['inverse']})"
            lines.append(line)
            if r.get("exemple"):
                lines.append(f"    exemple : {r['exemple']}")
        return "\n".join(lines)


# ---------------------------------------------------------------------------
# Prompt d'extraction francophone et contraint par l'ontologie.
# ---------------------------------------------------------------------------
EXTRACTION_PROMPT = """-Objectif-
Tu analyses un corpus de sciences humaines et sociales en francais portant sur
l'ecoresponsabilite et les donnees de la recherche. A partir du texte fourni,
identifie toutes les entites appartenant aux classes ci-dessous, ainsi que
toutes les relations entre elles, en respectant strictement le vocabulaire
declare. Reponds EN FRANCAIS.

-Classes autorisees-
{classes_description}

-Relations autorisees-
{relations_description}

-Etapes-
1. Identifie les entites. Pour chacune, extrais :
- entity_name : le nom de l'entite, en francais, en MAJUSCULES
- entity_type : une classe et une seule parmi [{entity_types}]
- entity_description : une description complete des attributs et activites de
  l'entite, fondee uniquement sur le texte
Format : ("entity"{tuple_delimiter}<entity_name>{tuple_delimiter}<entity_type>{tuple_delimiter}<entity_description>)

2. Parmi les entites identifiees a l'etape 1, repere toutes les paires
(entite_source, entite_cible) manifestement reliees. Pour chacune, extrais :
- source_entity : nom de l'entite source, tel qu'identifie a l'etape 1
- target_entity : nom de l'entite cible, tel qu'identifie a l'etape 1
- relationship_description : ce qui justifie le lien, en citant le texte
- relationship_type : un predicat et un seul parmi [{relation_types}], en
  respectant le domaine et le codomaine declares ci-dessus
- relationship_strength : un entier de 1 a 10 indiquant la force du lien
Format : ("relationship"{tuple_delimiter}<source_entity>{tuple_delimiter}<target_entity>{tuple_delimiter}<relationship_description>{tuple_delimiter}<relationship_type>{tuple_delimiter}<relationship_strength>)

3. Renvoie en francais la liste de toutes les entites et relations des etapes 1
et 2, separees par **{record_delimiter}**.

4. Termine par {completion_delimiter}.

-Regles imperatives-
- N'utilise JAMAIS une classe absente de [{entity_types}] ni un predicat absent
  de [{relation_types}]. Si une entite ne rentre dans aucune classe, ne
  l'extrais pas.
- Respecte le domaine et le codomaine de chaque relation.
- Ne deduis rien qui ne soit pas soutenu par le texte.

######################
-Exemples-
######################
Exemple 1 :

Classes : [{entity_types}]
Texte :
Le directeur du laboratoire a lance en 2024 une evaluation de l'empreinte
carbone des activites de recherche de son unite. Il s'appuie sur le referentiel
d'ecoconception publie par la DINUM, dont il juge la demarche indispensable.
################
Sortie :
("entity"{tuple_delimiter}DIRECTEUR DU LABORATOIRE{tuple_delimiter}Acteur{tuple_delimiter}Responsable d'une unite de recherche, il engage son laboratoire dans une demarche d'evaluation environnementale et porte un jugement favorable sur l'ecoconception.){record_delimiter}
("entity"{tuple_delimiter}EVALUATION DE L'EMPREINTE CARBONE{tuple_delimiter}Activite{tuple_delimiter}Demarche lancee en 2024 visant a mesurer l'empreinte carbone des activites de recherche de l'unite.){record_delimiter}
("entity"{tuple_delimiter}EMPREINTE CARBONE DE LA RECHERCHE{tuple_delimiter}Objet{tuple_delimiter}Grandeur environnementale associee aux activites de recherche, cible de la demarche d'evaluation.){record_delimiter}
("entity"{tuple_delimiter}REFERENTIEL D'ECOCONCEPTION{tuple_delimiter}Document{tuple_delimiter}Referentiel publie par la DINUM, mobilise comme appui methodologique par le directeur du laboratoire.){record_delimiter}
("entity"{tuple_delimiter}DINUM{tuple_delimiter}Acteur{tuple_delimiter}Direction interministerielle du numerique, organisation productrice du referentiel d'ecoconception.){record_delimiter}
("entity"{tuple_delimiter}2024{tuple_delimiter}Temporalite{tuple_delimiter}Annee de lancement de l'evaluation de l'empreinte carbone.){record_delimiter}
("relationship"{tuple_delimiter}DIRECTEUR DU LABORATOIRE{tuple_delimiter}EVALUATION DE L'EMPREINTE CARBONE{tuple_delimiter}Le directeur a lance lui-meme la demarche d'evaluation en 2024.{tuple_delimiter}realise{tuple_delimiter}9){record_delimiter}
("relationship"{tuple_delimiter}EVALUATION DE L'EMPREINTE CARBONE{tuple_delimiter}EMPREINTE CARBONE DE LA RECHERCHE{tuple_delimiter}La demarche a pour objet de mesurer l'empreinte carbone des activites de recherche.{tuple_delimiter}agit_sur{tuple_delimiter}9){record_delimiter}
("relationship"{tuple_delimiter}DINUM{tuple_delimiter}REFERENTIEL D'ECOCONCEPTION{tuple_delimiter}La DINUM est l'organisation qui publie le referentiel.{tuple_delimiter}cite_ou_ecrit{tuple_delimiter}8){record_delimiter}
("relationship"{tuple_delimiter}DIRECTEUR DU LABORATOIRE{tuple_delimiter}REFERENTIEL D'ECOCONCEPTION{tuple_delimiter}Il s'appuie explicitement sur ce referentiel pour conduire sa demarche.{tuple_delimiter}cite_ou_ecrit{tuple_delimiter}7){completion_delimiter}
#############################
-Donnees reelles-
######################
Classes : [{entity_types}]
Texte : {input_text}
######################
Sortie :
"""

CONTINUE_PROMPT = (
    "De nombreuses entites ont ete oubliees lors de la derniere extraction. "
    "Ajoute-les en respectant le meme format et le meme vocabulaire de classes "
    "et de predicats. Reponds en francais.\n"
)

IF_LOOP_PROMPT = (
    "Il semble que des entites aient encore pu etre oubliees. "
    "Reponds YES ou NO si des entites restent a ajouter.\n"
)


def build_extraction_prompt(ontology: Ontology) -> str:
    """Prompt d'extraction contraint par l'ontologie, delimiteurs non substitues.

    Les delimiteurs restent des placeholders : `_op.py` les substitue au moment
    de l'appel via `context_base`. Pure : ne touche a aucun etat global, ce qui
    permet a l'API de tester une ontologie-brouillon sans perturber les
    extractions en cours.
    """
    return EXTRACTION_PROMPT.format(
        classes_description=ontology.describe_classes(),
        relations_description=ontology.describe_relations(),
        entity_types=", ".join(ontology.class_names),
        relation_types=", ".join(ontology.relation_names),
        tuple_delimiter="{tuple_delimiter}",
        record_delimiter="{record_delimiter}",
        completion_delimiter="{completion_delimiter}",
        input_text="{input_text}",
    )


REAL_DATA_MARKER = "#############################\n-Donnees reelles-"


def render_prompt(ontology: Ontology, text: str, hints: str = "") -> str:
    """Prompt pret a envoyer, avec les delimiteurs par defaut de nano-graphrag.

    `hints` : corrections saisies par l'utilisateur sur une extraction precedente (editeur,
    panneau de test). Elles s'inserent juste avant les donnees reelles, comme consignes.
    """
    prompt = build_extraction_prompt(ontology).format(
        tuple_delimiter=PROMPTS["DEFAULT_TUPLE_DELIMITER"],
        record_delimiter=PROMPTS["DEFAULT_RECORD_DELIMITER"],
        completion_delimiter=PROMPTS["DEFAULT_COMPLETION_DELIMITER"],
        input_text=text,
    )
    hints = (hints or "").strip()
    if not hints:
        return prompt
    section = (
        "#############################\n-Corrections de l'utilisateur-\n"
        "Sur une extraction precedente de ce texte, l'utilisateur a corrige les points suivants. "
        "Respecte-les strictement :\n" + hints + "\n"
    )
    return prompt.replace(REAL_DATA_MARKER, section + REAL_DATA_MARKER, 1)


def ascii_key(value: str) -> str:
    """Cle de comparaison : sans accents, en majuscules, blancs -> _."""
    import unicodedata
    base = unicodedata.normalize("NFKD", str(value or "")).encode("ascii", "ignore").decode()
    return base.strip().upper().replace(" ", "_")


def parse_extraction(output: str, ontology: Ontology) -> dict:
    """Relit une sortie d'extraction et mesure sa conformite a l'ontologie.

    Meme grammaire que `_op.py` (enregistrements tuple-delimites), mais sans
    rien ecrire : sert au test d'une ontologie sur un extrait.
    """
    import re
    td = re.escape(PROMPTS["DEFAULT_TUPLE_DELIMITER"])
    rd = PROMPTS["DEFAULT_RECORD_DELIMITER"]
    entities, relations = [], []
    for rec in output.split(rd):
        rec = rec.strip()
        m = re.search(r"\((.*)\)", rec, re.S)
        if not m:
            continue
        fields = [f.strip().strip('"') for f in re.split(td, m.group(1))]
        if fields[0] == "entity" and len(fields) >= 4:
            entities.append({"name": fields[1], "type": fields[2], "description": fields[3]})
        elif fields[0] == "relationship" and len(fields) >= 6:
            relations.append({"source": fields[1], "target": fields[2],
                              "description": fields[3], "type": fields[4],
                              "strength": fields[5]})
        elif fields[0] == "relationship" and len(fields) == 5:
            relations.append({"source": fields[1], "target": fields[2],
                              "description": fields[3], "type": "", "strength": fields[4]})
    # Le modele ecrit volontiers « situé_dans_le_temps » pour « situe_dans_le_temps » :
    # on compare sans accents ni casse, comme le fera le label Neo4j.
    classes = {ascii_key(c) for c in ontology.class_names}
    preds = {ascii_key(n) for n in ontology.relation_names} | {
        ascii_key(r["inverse"]) for r in ontology.relations if r.get("inverse")}
    by_class, by_pred = {}, {}
    for e in entities:
        by_class[e["type"]] = by_class.get(e["type"], 0) + 1
    for r in relations:
        by_pred[r["type"] or "(sans type)"] = by_pred.get(r["type"] or "(sans type)", 0) + 1
    # Verification de domaine/codomaine : une relation typee doit relier des
    # classes autorisees. C'est le signal le plus utile pour juger une ontologie.
    ent_type = {e["name"]: e["type"] for e in entities}
    rel_spec = {ascii_key(r["name"]): r for r in ontology.relations}
    violations = []
    for r in relations:
        spec = rel_spec.get(ascii_key(r["type"]))
        if not spec:
            continue
        st, tt = ent_type.get(r["source"], "?"), ent_type.get(r["target"], "?")
        dom = {ascii_key(d) for d in spec.get("domain", [])}
        rng = {ascii_key(d) for d in spec.get("range", [])}
        if (dom and ascii_key(st) not in dom) or (rng and ascii_key(tt) not in rng):
            violations.append({"relation": r["type"], "source": r["source"], "source_type": st,
                               "target": r["target"], "target_type": tt})
    return {
        "entities": entities, "relations": relations,
        "par_classe": by_class, "par_predicat": by_pred,
        "classes_hors_ontologie": sorted(k for k in by_class if ascii_key(k) not in classes),
        "predicats_hors_ontologie": sorted(k for k in by_pred if ascii_key(k) not in preds and k != "(sans type)"),
        "violations_domaine": violations,
    }


def apply_ontology(ontology: Ontology) -> Ontology:
    """Projette l'ontologie dans `PROMPTS`.

    `PROMPTS` est un dict au niveau module, et `_op.py` le lit a chaque
    extraction : muter ce dict suffit a contraindre le pipeline, sans toucher
    a la signature de `GraphRAG`. A appeler AVANT d'instancier `GraphRAG`.
    """
    global _ACTIVE

    PROMPTS["DEFAULT_ENTITY_TYPES"] = ontology.class_names
    PROMPTS["DEFAULT_RELATION_TYPES"] = ontology.relation_names
    PROMPTS["entity_extraction"] = build_extraction_prompt(ontology)
    PROMPTS["entiti_continue_extraction"] = CONTINUE_PROMPT
    PROMPTS["entiti_if_loop_extraction"] = IF_LOOP_PROMPT

    _ACTIVE = ontology
    return ontology


def active_ontology() -> "Ontology | None":
    """Ontologie courante, a journaliser avec tout graphe produit."""
    return _ACTIVE
