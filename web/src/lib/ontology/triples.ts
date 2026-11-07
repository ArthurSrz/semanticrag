/**
 * La structure ontologique d'un résultat : les instances agrégées par type.
 * Un triple = (classe source, prédicat, classe cible) avec le nombre de relations qui l'instancient.
 * C'est ce qui rend l'ontologie lisible dans un graphe d'instances (sinon : un nuage de points).
 */
import { normalizeType, type DisplayRegistry } from './registry'

export const UNTYPED = 'RELATED_TO'
export const UNKNOWN_CLASS = 'Non typé'
/** Liens techniques du pipeline (document → entité, chunk, communauté) : de la provenance, pas des relations. */
export const STRUCTURAL = new Set(['CONTAINS_ENTITY', 'HAS_CHUNK', 'EXTRACTED_FROM', 'EXTRAIT_DE', 'HAS_COMMUNITY', 'BELONGS_TO', 'MEMBER_OF', 'SAME_AS'])
export const isStructural = (type: unknown) => STRUCTURAL.has(String(type || '').trim().toUpperCase())

/** Prédicat de l'ontologie (MAJUSCULES_SOULIGNÉES) ; tout autre libellé (phrase, lien technique) est non typé. */
export function predicateOf(type: unknown): string {
  const raw = String(type || '').trim()
  // « porte_sur », « situé dans » : même prédicat que PORTE_SUR, SITUE_DANS (une phrase reste non typée)
  const t = raw.split(/\s+/).length <= 4 ? normalizeType(raw.replace(/[\s-]+/g, '_')) : raw
  return /^[A-Z][A-Z0-9_]*$/.test(t) && !['GRAPHRAG_PATH', 'RELATED'].includes(t) && !STRUCTURAL.has(t)
    ? t : UNTYPED
}

export const predicateLabel = (p: string) => p.toLowerCase().replace(/_/g, ' ')

// Ni rouge ni orange : le rouge est réservé aux relations qui contredisent l'ontologie
const PALETTE = ['#4e79a7', '#59a14f', '#b07aa1', '#edc948', '#76b7b2', '#ff9da7', '#9c755f', '#a0cbe8', '#8cd17d', '#bab0ac']
export const NONCONFORM_COLOR = '#ffffff' // blanc pointillé + ⚠ : aucune classe n'est blanche
const colors = new Map<string, string>()
/** Couleurs fixées par le rang des prédicats dans l'ontologie : un prédicat garde sa couleur d'une requête à l'autre. */
export function primePredicateColors(onto?: { relations: Array<{ name: string }> }) {
  colors.clear()
  onto?.relations.forEach((r, i) => colors.set(normalizeType(r.name), PALETTE[i % PALETTE.length]))
}
/** Couleur stable par prédicat ; hors ontologie : repli par ordre d'apparition ; non typé : gris. */
export function predicateColor(type: unknown): string {
  const p = predicateOf(type)
  if (!colors.has(p)) colors.set(p, p === UNTYPED ? '#666666' : PALETTE[(colors.size + 5) % PALETTE.length])
  return colors.get(p)!
}

type AnyNode = { id: string | number; labels?: string[]; properties?: Record<string, any> }
type AnyRel = { id?: string; source: string | number; target: string | number; type?: string; properties?: Record<string, any> }

/** Classe d'affichage d'un nœud : libellé de l'ontologie, « Documents » pour un document, sinon « Non typé ». */
export function classOf(node: AnyNode, reg: DisplayRegistry): string {
  const k = normalizeType(node.properties?.entity_type)
  if (reg.labels[k]) return reg.labels[k]
  const id = String(node.id)
  if (node.labels?.includes('BOOK') || node.labels?.includes('Book') || id.startsWith('DOC::') || id.startsWith('LIVRE_')) return reg.labels.BOOK
  if (node.labels?.includes('Chunk') && reg.labels.CHUNK) return reg.labels.CHUNK
  return UNKNOWN_CLASS
}

export interface Triple {
  s: string; p: string; t: string
  n: number
  relIds: string[]
  /** extraits qui fondent ces relations, avec leur document */
  chunks: Array<{ id: string; book: string }>
  /** documents d'où viennent ces relations */
  books: string[]
  /** nombre de relations par document */
  byBook: Record<string, number>
}

/** Identifiant d'une relation : deux prédicats entre les mêmes entités restent deux relations. */
export const relId = (r: AnyRel) => `${r.id ?? `${r.source}->${r.target}`}#${predicateOf(r.type)}`
export const bookOf = (x: { properties?: Record<string, any> } | undefined) =>
  String(x?.properties?.books?.[0] ?? x?.properties?.book_id ?? x?.properties?.book_dir ?? '')

export function computeTriples(data: { nodes: AnyNode[]; relationships: AnyRel[] }, reg: DisplayRegistry): Triple[] {
  const cls = new Map(data.nodes.map(n => [String(n.id), classOf(n, reg)]))
  const allowed = allowedTriples(reg.ontology)
  const out = new Map<string, Triple & { chunkSet: Map<string, string>; bookSet: Set<string> }>()
  for (const r of data.relationships) {
    if (isStructural(r.type)) continue
    const p = predicateOf(r.type)
    if (p === UNTYPED) continue // hors ontologie : comptée par countUntyped, jamais affichée comme relation
    let s = cls.get(String(r.source)), t = cls.get(String(r.target))
    if (!s || !t) continue
    // Le graphe GraphRAG n'est pas orienté : une relation lue à l'envers est remise dans le sens déclaré
    if (!allowed.has(`${s}|${p}|${t}`) && allowed.has(`${t}|${p}|${s}`)) [s, t] = [t, s]
    const k = `${s}|${p}|${t}`
    const tr = out.get(k) ?? { s, p, t, n: 0, relIds: [] as string[], chunks: [] as Triple['chunks'], books: [] as string[], byBook: {} as Record<string, number>, chunkSet: new Map<string, string>(), bookSet: new Set<string>() }
    tr.n++
    tr.relIds.push(relId(r))
    const book = bookOf(r)
    if (book) { tr.bookSet.add(book); tr.byBook[book] = (tr.byBook[book] ?? 0) + 1 }
    for (const c of String(r.properties?.graphml_source_chunks ?? '').split('<SEP>')) if (c) tr.chunkSet.set(c, book)
    out.set(k, tr)
  }
  return Array.from(out.values())
    .map(({ chunkSet, bookSet, ...tr }) => ({
      ...tr,
      chunks: Array.from(chunkSet.entries()).map(([id, book]) => ({ id, book })),
      books: Array.from(bookSet),
    }))
    .sort((a, b) => b.n - a.n)
}

/** Nombre d'entités par classe, classes les plus peuplées d'abord. */
export function classCounts(data: { nodes: AnyNode[] }, reg: DisplayRegistry): Array<[string, number]> {
  const m = new Map<string, number>()
  for (const n of data.nodes) { const c = classOf(n, reg); m.set(c, (m.get(c) ?? 0) + 1) }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1])
}

/** Lignes de /graph/schema (agrégat Neo4j par document) → classes et triples du corpus, sans instances. */
export function fromSchemaRows(
  rows: { classes: Array<{ c: string; book: string; n: number }>; triples: Array<{ s: string; p: string; t: string; book: string; n: number }> },
  reg: DisplayRegistry,
): { classes: Array<[string, number]>; triples: Triple[] } {
  const label = (c: string) => reg.labels[normalizeType(c)] ?? UNKNOWN_CLASS
  const cm = new Map<string, number>()
  for (const r of rows.classes) { const c = label(r.c); cm.set(c, (cm.get(c) ?? 0) + r.n) }
  const tm = new Map<string, Triple & { bookSet: Set<string> }>()
  const allowed = allowedTriples(reg.ontology)
  for (const r of rows.triples) {
    let s = label(r.s), t = label(r.t)
    const p = predicateOf(r.p)
    if (p === UNTYPED || isStructural(r.p)) continue
    if (!allowed.has(`${s}|${p}|${t}`) && allowed.has(`${t}|${p}|${s}`)) [s, t] = [t, s]
    const k = `${s}|${p}|${t}`
    const tr = tm.get(k) ?? { s, p, t, n: 0, relIds: [] as string[], chunks: [] as Triple['chunks'], books: [] as string[], byBook: {} as Record<string, number>, bookSet: new Set<string>() }
    tr.n += r.n
    if (r.book) { tr.bookSet.add(r.book); tr.byBook[r.book] = (tr.byBook[r.book] ?? 0) + r.n }
    tm.set(k, tr)
  }
  return {
    classes: Array.from(cm.entries()).sort((a, b) => b[1] - a[1]),
    triples: Array.from(tm.values()).map(({ bookSet, ...tr }) => ({ ...tr, books: Array.from(bookSet) })).sort((a, b) => b.n - a.n),
  }
}

/** Relations extraites sans prédicat de l'ontologie : un chiffre de qualité d'extraction, pas des relations à montrer. */
export const countUntyped = (data: { relationships: Array<{ type?: string }> }) =>
  data.relationships.filter(r => !isStructural(r.type) && predicateOf(r.type) === UNTYPED).length

/** Triples permis par l'ontologie (classe source, prédicat, classe cible). Vide si l'ontologie est inconnue. */
export function allowedTriples(onto?: { relations: Array<{ name: string; domain?: string[]; range?: string[] }> }): Set<string> {
  const out = new Set<string>()
  for (const r of onto?.relations ?? [])
    for (const d of r.domain ?? []) for (const c of r.range ?? []) out.add(`${d}|${normalizeType(r.name)}|${c}`)
  return out
}
/** Un triple est conforme s'il respecte le domaine et le co-domaine déclarés du prédicat. */
export const isConform = (t: { s: string; p: string; t: string }, allowed: Set<string>) =>
  allowed.size === 0 || allowed.has(`${t.s}|${t.p}|${t.t}`) || allowed.has(`${t.t}|${t.p}|${t.s}`)
