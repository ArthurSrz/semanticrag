/**
 * La structure ontologique d'un résultat : les instances agrégées par type.
 * Un triple = (classe source, prédicat, classe cible) avec le nombre de relations qui l'instancient.
 * C'est ce qui rend l'ontologie lisible dans un graphe d'instances (sinon : un nuage de points).
 */
import { normalizeType, type DisplayRegistry } from './registry'

export const UNTYPED = 'RELATED_TO'
export const UNKNOWN_CLASS = 'Non typé'

/** Prédicat de l'ontologie (MAJUSCULES_SOULIGNÉES) ; tout autre libellé (phrase, lien technique) est non typé. */
export function predicateOf(type: unknown): string {
  const t = String(type || '').trim()
  return /^[A-Z][A-Z0-9_]*$/.test(t) && !['GRAPHRAG_PATH', 'RELATED', 'CONTAINS_ENTITY', 'HAS_CHUNK', 'EXTRACTED_FROM', 'EXTRAIT_DE'].includes(t)
    ? t : UNTYPED
}

export const predicateLabel = (p: string) => p.toLowerCase().replace(/_/g, ' ')

const PALETTE = ['#f28e2b', '#4e79a7', '#59a14f', '#e15759', '#b07aa1', '#edc948', '#76b7b2', '#ff9da7', '#9c755f', '#bab0ac']
const colors = new Map<string, string>()
/** Couleur stable par prédicat, dans l'ordre d'apparition ; les relations non typées restent grises. */
export function predicateColor(type: unknown): string {
  const p = predicateOf(type)
  if (!colors.has(p)) colors.set(p, p === UNTYPED ? '#666666' : PALETTE[colors.size % PALETTE.length])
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
  chunks: string[]
}

export const relId = (r: AnyRel) => r.id ?? `${r.source}->${r.target}`

export function computeTriples(data: { nodes: AnyNode[]; relationships: AnyRel[] }, reg: DisplayRegistry): Triple[] {
  const cls = new Map(data.nodes.map(n => [String(n.id), classOf(n, reg)]))
  const out = new Map<string, Triple & { chunkSet: Set<string> }>()
  for (const r of data.relationships) {
    const s = cls.get(String(r.source)), t = cls.get(String(r.target))
    if (!s || !t) continue
    const p = predicateOf(r.type)
    const k = `${s}|${p}|${t}`
    const tr = out.get(k) ?? { s, p, t, n: 0, relIds: [], chunks: [], chunkSet: new Set<string>() }
    tr.n++
    tr.relIds.push(relId(r))
    for (const c of String(r.properties?.graphml_source_chunks ?? '').split('<SEP>')) if (c) tr.chunkSet.add(c)
    out.set(k, tr)
  }
  return Array.from(out.values())
    .map(({ chunkSet, ...tr }) => ({ ...tr, chunks: Array.from(chunkSet) }))
    .sort((a, b) => b.n - a.n)
}

/** Nombre d'entités par classe, classes les plus peuplées d'abord. */
export function classCounts(data: { nodes: AnyNode[] }, reg: DisplayRegistry): Array<[string, number]> {
  const m = new Map<string, number>()
  for (const n of data.nodes) { const c = classOf(n, reg); m.set(c, (m.get(c) ?? 0) + 1) }
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1])
}
