/**
 * Modele d'ontologie editable et versionnee.
 *
 * L'ontologie decrite ici est le contrat partage entre trois endroits :
 *  - l'editeur graphique (`components/OntologyEditor.tsx`), ou les chercheurs
 *    la manipulent ;
 *  - le pipeline d'extraction (`nano_graphrag/ontology.py`), qui la projette
 *    dans les prompts et n'extrait que les classes et predicats declares ;
 *  - la synchronisation Neo4j, qui derive les labels de relation de son
 *    vocabulaire.
 *
 * Le versionnage suit le chainage par parent deja employe pour les requetes
 * (`types/provenance.ts`, `QueryVersion`) : une version stabilisee n'est plus
 * modifiee, on en derive la suivante.
 */

export type PropertySource = 'extraction' | 'manifeste' | 'alignement'
export type PropertyType =
  | 'texte' | 'enum' | 'date' | 'booleen' | 'reel' | 'liste' | 'reference'

/** Une propriete encore a instruire est affichee comme telle, pas comme acquise. */
export type PropertyStatus = 'requis' | 'a_instruire'

export interface OntologyProperty {
  name: string
  type: PropertyType
  valeurs?: string[]
  cible?: string
  source?: PropertySource
  statut?: PropertyStatus
  note?: string
}

export interface OntologyClass {
  name: string
  description?: string
  properties: OntologyProperty[]
  /** Position memorisee sur le canvas, pour que le schema reste reconnaissable. */
  x?: number
  y?: number
}

export interface OntologyRelation {
  name: string
  inverse?: string
  domain: string[]
  range: string[]
  bidirectionnel?: boolean
  properties?: OntologyProperty[]
  exemple?: string
  note?: string
}

export type OntologyStatus = 'brouillon' | 'stable'

export interface Ontology {
  version: string
  parent: string | null
  status: OntologyStatus
  label: string
  source?: string
  note?: string
  classes: OntologyClass[]
  relations: OntologyRelation[]
  thesauri?: Array<{ name: string; statut?: string }>
  questions_de_recherche?: string[]
  /** Metadonnees de revision, posees par le serveur a chaque enregistrement. */
  revision?: string
  author?: string
  saved_at?: string
  message?: string
}

/** Question de recherche du jeu de test, partagee par toutes les versions. */
export interface ResearchQuestion {
  id: string
  question: string
  reponse_attendue: string
  verbatims: string[]
}

/** Classe implicite : cible de `a_pour_type`, jamais editee comme les autres. */
export const THESAURUS_CLASS = 'Thesaurus'

// --- validation -----------------------------------------------------------

export interface OntologyIssue {
  severity: 'erreur' | 'avertissement'
  message: string
}

/**
 * Verifie la coherence interne. Les erreurs bloquent la stabilisation d'une
 * version : une ontologie incoherente produirait une extraction incoherente.
 */
export function validateOntology(onto: Ontology): OntologyIssue[] {
  const issues: OntologyIssue[] = []
  const known = new Set(onto.classes.map((c) => c.name).concat(THESAURUS_CLASS))

  const seen = new Set<string>()
  for (const c of onto.classes) {
    if (!c.name.trim()) issues.push({ severity: 'erreur', message: 'Une classe est sans nom.' })
    if (seen.has(c.name)) {
      issues.push({ severity: 'erreur', message: `Classe en double : « ${c.name} ».` })
    }
    seen.add(c.name)
  }

  const seenRel = new Set<string>()
  for (const r of onto.relations) {
    if (!r.name.trim()) {
      issues.push({ severity: 'erreur', message: 'Une relation est sans nom.' })
    }
    if (seenRel.has(r.name)) {
      issues.push({ severity: 'erreur', message: `Relation en double : « ${r.name} ».` })
    }
    seenRel.add(r.name)
    for (const [slot, list] of [['domaine', r.domain], ['codomaine', r.range]] as const) {
      if (!list?.length) {
        issues.push({
          severity: 'erreur',
          message: `La relation « ${r.name} » n'a pas de ${slot}.`,
        })
      }
      for (const cls of list ?? []) {
        if (!known.has(cls)) {
          issues.push({
            severity: 'erreur',
            message: `La relation « ${r.name} » vise la classe inconnue « ${cls} » en ${slot}.`,
          })
        }
      }
    }
  }

  // Principe #1 : pas de noeud orphelin. Une classe qu'aucune relation ne
  // touche produirait des entites isolees dans le graphe.
  for (const c of onto.classes) {
    const linked = onto.relations.some(
      (r) => r.domain?.includes(c.name) || r.range?.includes(c.name),
    )
    if (!linked) {
      issues.push({
        severity: 'avertissement',
        message: `La classe « ${c.name} » n'est reliee par aucune relation : elle produirait des noeuds orphelins.`,
      })
    }
  }

  return issues
}

// --- versionnage ----------------------------------------------------------

/** Increment du dernier segment : 1.1 -> 1.2, 2 -> 2.1. */
export function nextVersion(version: string): string {
  const parts = version.split('.')
  if (parts.length === 1) return `${parts[0]}.1`
  const last = Number(parts[parts.length - 1])
  if (Number.isNaN(last)) return `${version}.1`
  return [...parts.slice(0, -1), String(last + 1)].join('.')
}

/**
 * Derive un brouillon d'une version, sans la modifier. Le numero est le premier
 * libre apres la source : deriver deux fois de la v1.4 donne v1.5 puis v1.6,
 * jamais un second brouillon v1.5 qui ecraserait le premier.
 */
export function deriveDraft(onto: Ontology, taken: string[] = []): Ontology {
  let version = nextVersion(onto.version)
  while (taken.includes(version)) version = nextVersion(version)
  return {
    ...structuredClone(onto),
    version,
    parent: onto.version,
    status: 'brouillon',
    label: defaultLabel(version),
  }
}

// --- nom d'une ontologie ---------------------------------------------------

const DEFAULT_LABEL = /^Ontologie Enssib v[\d.]+$/

/** Libelle par defaut d'une version qui n'a pas (encore) de nom. */
export const defaultLabel = (version: string) => `Ontologie Enssib v${version}`

/** Nom donne a l'ontologie (« Acteur-reseau »), ou '' si elle n'a que son libelle par defaut. */
export function ontologyName(o: { label?: string | null }): string {
  // Pas de trim sur la valeur rendue : elle alimente le champ de saisie, ou l'on tape des espaces.
  const l = o.label ?? ''
  return DEFAULT_LABEL.test(l.trim()) ? '' : l
}

/** Facon de designer une version partout dans l'interface : « v1.5 · Acteur-reseau », ou « v1.5 ». */
export function versionTitle(version: string, label?: string | null): string {
  const name = ontologyName({ label }).trim()
  return name ? `v${version} · ${name}` : `v${version}`
}

/** Une lecture se designe par son nom et son auteur avant son numero : « normatif-effectif · Arthur · v1.6 ». */
export function lectureTitle(version: string, label?: string | null, author?: string | null): string {
  return [ontologyName({ label }).trim() || 'sans nom', author?.trim(), `v${version}`].filter(Boolean).join(' · ')
}

// --- comparaison de versions ---------------------------------------------

export interface OntologyDiff {
  classesAjoutees: string[]
  classesSupprimees: string[]
  classesModifiees: Array<{ name: string; proprietes: string[] }>
  relationsAjoutees: string[]
  relationsSupprimees: string[]
  relationsModifiees: Array<{ name: string; changements: string[] }>
}

export function diffOntologies(a: Ontology, b: Ontology): OntologyDiff {
  const byName = <T extends { name: string }>(xs: T[]) =>
    new Map(xs.map((x) => [x.name, x]))

  const ca = byName(a.classes)
  const cb = byName(b.classes)
  const ra = byName(a.relations)
  const rb = byName(b.relations)

  const classesModifiees: OntologyDiff['classesModifiees'] = []
  for (const [name, left] of Array.from(ca.entries())) {
    const right = cb.get(name)
    if (!right) continue
    const pa = new Set(left.properties.map((p) => p.name))
    const pb = new Set(right.properties.map((p) => p.name))
    const changes = [
      ...Array.from(pb).filter((p: string) => !pa.has(p)).map((p: string) => `+ ${p}`),
      ...Array.from(pa).filter((p: string) => !pb.has(p)).map((p: string) => `- ${p}`),
    ]
    if (left.description !== right.description) changes.push('~ description')
    if (changes.length) classesModifiees.push({ name, proprietes: changes })
  }

  const relationsModifiees: OntologyDiff['relationsModifiees'] = []
  for (const [name, left] of Array.from(ra.entries())) {
    const right = rb.get(name)
    if (!right) continue
    const changes: string[] = []
    const fmt = (xs?: string[]) => (xs ?? []).join(', ')
    if (fmt(left.domain) !== fmt(right.domain)) {
      changes.push(`domaine : ${fmt(left.domain)} -> ${fmt(right.domain)}`)
    }
    if (fmt(left.range) !== fmt(right.range)) {
      changes.push(`codomaine : ${fmt(left.range)} -> ${fmt(right.range)}`)
    }
    if (left.inverse !== right.inverse) {
      changes.push(`inverse : ${left.inverse ?? '-'} -> ${right.inverse ?? '-'}`)
    }
    if (changes.length) relationsModifiees.push({ name, changements: changes })
  }

  return {
    classesAjoutees: Array.from(cb.keys()).filter((k) => !ca.has(k)),
    classesSupprimees: Array.from(ca.keys()).filter((k) => !cb.has(k)),
    classesModifiees,
    relationsAjoutees: Array.from(rb.keys()).filter((k) => !ra.has(k)),
    relationsSupprimees: Array.from(ra.keys()).filter((k) => !rb.has(k)),
    relationsModifiees,
  }
}

export function isDiffEmpty(d: OntologyDiff): boolean {
  return (
    !d.classesAjoutees.length && !d.classesSupprimees.length &&
    !d.classesModifiees.length && !d.relationsAjoutees.length &&
    !d.relationsSupprimees.length && !d.relationsModifiees.length
  )
}

// --- palette --------------------------------------------------------------

/**
 * Registre unique des couleurs par classe.
 *
 * La palette etait jusqu'ici dupliquee dans cinq fichiers avec des valeurs
 * divergentes. Elle est derivee ici de l'ontologie : editer une classe
 * change sa couleur partout, y compris dans la legende du graphe.
 */
const PALETTE = [
  '#ff4757', '#00d2d3', '#5352ed', '#7bed9f',
  '#ffa502', '#ffd700', '#ff69b4', '#a29bfe',
]

export function classColors(onto: Ontology): Record<string, string> {
  const out: Record<string, string> = {}
  onto.classes.forEach((c, i) => {
    out[c.name] = PALETTE[i % PALETTE.length]
  })
  out[THESAURUS_CLASS] = '#95a5a6'
  return out
}
