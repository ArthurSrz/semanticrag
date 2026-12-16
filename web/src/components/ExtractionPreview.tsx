'use client'

/**
 * Graphe du resultat d'un test d'extraction.
 *
 * Ce que l'ontologie fait produire au modele sur un extrait, rendu comme un
 * petit graphe : une entite par noeud, coloree par sa classe avec la meme
 * palette que le schema ; une relation par arete, nommee par son predicat.
 * Les ecarts sont visibles d'un coup d'oeil : arete orange = relation qui
 * viole son domaine ou codomaine, arete rouge = predicat hors vocabulaire,
 * noeud gris pointille = entite d'une classe non declaree (ou jamais declaree
 * comme entite, seulement citee dans une relation).
 */
import { useEffect, useMemo, useRef } from 'react'
import * as d3 from 'd3'

export interface ExtractedEntity { name: string; type: string; description: string }
export interface ExtractedRelation { source: string; target: string; description: string; type: string; strength: string }
export interface DomainViolation { relation: string; source: string; target: string }

interface Props {
  entities: ExtractedEntity[]
  relations: ExtractedRelation[]
  violations: DomainViolation[]
  predicatsHorsOntologie: string[]
  /** libelle de classe -> couleur (classColors de l'ontologie) */
  colors: Record<string, string>
  classNames: string[]
  title: string
}

interface N extends d3.SimulationNodeDatum {
  id: string; type: string; description: string; color: string; declared: boolean; degree: number
}
interface L extends d3.SimulationLinkDatum<N> {
  predicate: string; description: string; status: 'ok' | 'violation' | 'hors'
}

const W = 900
const H = 520

/** cle sans accents ni casse, pour rapprocher « Activité », « ACTIVITE », « activite » */
const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase()

export default function ExtractionPreview({
  entities, relations, violations, predicatsHorsOntologie, colors, classNames, title,
}: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null)

  const { nodes, links } = useMemo(() => {
    const classByKey = new Map(classNames.map((c) => [key(c), c]))
    const nodeMap = new Map<string, N>()
    const add = (name: string, type: string, description: string, declared: boolean) => {
      if (nodeMap.has(name)) return
      const cls = classByKey.get(key(type))
      nodeMap.set(name, {
        id: name, type: cls ?? type, description,
        color: cls ? colors[cls] ?? '#d6d3d1' : '#d6d3d1',
        declared: declared && !!cls, degree: 0,
      })
    }
    for (const e of entities) add(e.name, e.type, e.description, true)
    // Une relation peut citer une entite jamais declaree : on la montre quand
    // meme, en gris, parce que c'est une information sur la qualite de l'extraction.
    for (const r of relations) { add(r.source, '?', '', false); add(r.target, '?', '', false) }

    const violationKeys = new Set(violations.map((v) => `${v.source}|${v.relation}|${v.target}`))
    const hors = new Set(predicatsHorsOntologie)
    const links: L[] = relations.map((r) => ({
      source: r.source, target: r.target, predicate: r.type || '?', description: r.description,
      status: violationKeys.has(`${r.source}|${r.type}|${r.target}`) ? 'violation'
        : hors.has(r.type) || !r.type ? 'hors' : 'ok',
    }))
    for (const l of links) {
      nodeMap.get(l.source as string)!.degree++
      nodeMap.get(l.target as string)!.degree++
    }
    return { nodes: Array.from(nodeMap.values()), links }
  }, [entities, relations, violations, predicatsHorsOntologie, colors, classNames])

  useEffect(() => {
    if (!svgRef.current) return
    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()
    const nodesCopy: N[] = nodes.map((n) => ({ ...n }))
    const linksCopy: L[] = links.map((l) => ({ ...l }))

    const defs = svg.append('defs')
    for (const [id, color] of [['ok', '#a8a29e'], ['violation', '#d97706'], ['hors', '#dc2626']] as const) {
      defs.append('marker').attr('id', `arr-${id}`).attr('viewBox', '0 -5 10 10').attr('refX', 9)
        .attr('refY', 0).attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
        .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', color)
    }
    const g = svg.append('g')
    svg.call(d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.3, 3])
      .filter((e: Event) => e.type !== 'wheel' || (e as WheelEvent).ctrlKey || (e as WheelEvent).metaKey)
      .wheelDelta((e: WheelEvent) => -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002))
      .on('zoom', (e) => g.attr('transform', e.transform)) as never)

    const stroke = (s: L['status']) => (s === 'violation' ? '#d97706' : s === 'hors' ? '#dc2626' : '#a8a29e')
    const link = g.append('g').selectAll('line').data(linksCopy).join('line')
      .attr('stroke', (d) => stroke(d.status))
      .attr('stroke-width', (d) => (d.status === 'ok' ? 1.2 : 2))
      .attr('stroke-dasharray', (d) => (d.status === 'hors' ? '4 3' : null))
      .attr('marker-end', (d) => `url(#arr-${d.status})`)
    link.append('title').text((d) => `${d.predicate}\n${d.description}`)

    const linkLabel = g.append('g').selectAll('text').data(linksCopy).join('text')
      .text((d) => d.predicate).attr('font-size', 9).attr('text-anchor', 'middle')
      .attr('fill', (d) => stroke(d.status)).style('pointer-events', 'none')

    const r = (d: N) => 10 + Math.min(d.degree, 8) * 2
    const node = g.append('g').selectAll('g').data(nodesCopy).join('g').style('cursor', 'grab')
      .call(d3.drag<SVGGElement, N>()
        .on('start', (e, d) => { if (!e.active) sim.alphaTarget(0.3).restart(); d.fx = d.x; d.fy = d.y })
        .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y })
        .on('end', (e, d) => { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null }) as never)
    node.append('circle').attr('r', r)
      .attr('fill', (d) => d.color).attr('fill-opacity', (d) => (d.declared ? 0.9 : 0.5))
      .attr('stroke', (d) => (d.declared ? '#fff' : '#78716c'))
      .attr('stroke-dasharray', (d) => (d.declared ? null : '3 2')).attr('stroke-width', 1.5)
    node.append('title').text((d) => `${d.id} — ${d.type}\n${d.description}`)
    node.append('text').text((d) => (d.id.length > 28 ? d.id.slice(0, 26) + '…' : d.id))
      .attr('font-size', 10).attr('dy', (d) => r(d) + 11).attr('text-anchor', 'middle')
      .attr('fill', '#1c1917').style('pointer-events', 'none')

    const sim = d3.forceSimulation<N>(nodesCopy)
      .force('link', d3.forceLink<N, L>(linksCopy).id((d) => d.id).distance(110))
      .force('charge', d3.forceManyBody().strength(-260))
      .force('center', d3.forceCenter(W / 2, H / 2))
      .force('x', d3.forceX(W / 2).strength(0.05))
      .force('y', d3.forceY(H / 2).strength(0.05))
      .force('collide', d3.forceCollide<N>((d) => r(d) + 18))
      .on('tick', () => {
        link.attr('x1', (d) => (d.source as N).x!).attr('y1', (d) => (d.source as N).y!)
          .attr('x2', (d) => (d.target as N).x!).attr('y2', (d) => (d.target as N).y!)
        linkLabel.attr('x', (d) => ((d.source as N).x! + (d.target as N).x!) / 2)
          .attr('y', (d) => ((d.source as N).y! + (d.target as N).y!) / 2 - 4)
        node.attr('transform', (d) => `translate(${d.x},${d.y})`)
      })
    return () => { sim.stop() }
  }, [nodes, links])

  const present = classNames.filter((c) => nodes.some((n) => n.type === c))
  const undeclared = nodes.filter((n) => !n.declared).length

  return (
    <section className="mt-4 rounded-lg border border-stone-200 bg-[var(--field)]">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-100 px-4 py-2 text-xs">
        <span className="font-semibold text-stone-900">{title}</span>
        <span className="text-stone-500">{nodes.length} entites, {links.length} relations</span>
        <span className="ml-auto flex flex-wrap gap-2">
          {present.map((c) => (
            <span key={c} className="flex items-center gap-1 text-stone-600">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors[c] }} />{c}
            </span>
          ))}
          {undeclared > 0 && (
            <span className="flex items-center gap-1 text-stone-600">
              <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-stone-500 bg-stone-200" />
              non declaree ({undeclared})
            </span>
          )}
          <span className="text-amber-700">— orange : hors domaine</span>
          <span className="text-red-700">— rouge : predicat hors vocabulaire</span>
        </span>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="w-full" />
      <p className="px-4 pb-2 text-[11px] text-stone-500">
        Survolez un noeud ou une arete pour lire la description extraite ; glissez pour reorganiser, Ctrl/⌘ + molette pour zoomer.
      </p>
    </section>
  )
}
