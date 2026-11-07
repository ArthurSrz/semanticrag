'use client'

/**
 * Schéma instancié : l'ontologie telle que les documents l'activent.
 * Classe = cercle dont la taille suit le nombre d'entités mobilisées ; prédicat = arc dont l'épaisseur
 * suit le nombre de relations, avec le compte écrit dessus. Arc prévu par l'ontologie mais jamais
 * instancié : pointillé gris. Relation observée hors ontologie : orange. Vue principale d'un résultat.
 */
import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import type { DisplayRegistry } from '@/lib/ontology/registry'
import { predicateColor, predicateLabel, UNTYPED, type Triple } from '@/lib/ontology/triples'

const W = 640
const H = 600
const AUX = new Set(['Documents', 'Livres', 'Communautés', 'Extraits'])

export default function SchemaView({
  registry, classes, triples, active, onArcClick, onClassClick, className = '',
}: {
  registry: DisplayRegistry
  classes: Array<[string, number]>
  triples: Triple[]
  active: Triple | null
  onArcClick?: (t: Triple | null) => void
  onClassClick?: (label: string | null) => void
  className?: string
}) {
  const ref = useRef<SVGSVGElement | null>(null)
  const simRef = useRef<d3.Simulation<any, any> | null>(null)
  // Les rappels et la sélection vivent dans des refs : ni l'un ni l'autre ne relance la physique.
  const cbRef = useRef({ onArcClick, onClassClick })
  cbRef.current = { onArcClick, onClassClick }
  const activeRef = useRef(active)
  const restyleRef = useRef<() => void>(() => {})

  useEffect(() => { activeRef.current = active; restyleRef.current() }, [active])

  useEffect(() => {
    if (!ref.current) return
    const svg = d3.select(ref.current)
    svg.selectAll('*').remove()

    const counts = new Map(classes)
    const onto = registry.ontology
    const declared = (onto?.classes ?? []).map((c) => c.name).filter((n) => !/^thesaurus/i.test(n))
    const observed = classes.map(([c]) => c).filter((c) => !AUX.has(c))
    const names = Array.from(new Set([...declared, ...observed]))
    if (names.length === 0) return

    type N = d3.SimulationNodeDatum & { id: string; n: number }
    type L = d3.SimulationLinkDatum<N> & { p: string; n: number; status: 'ok' | 'vide' | 'hors'; triple?: Triple; rank: number }
    const previous = new Map((simRef.current?.nodes() ?? []).map((d: any) => [d.id, d]))
    const nodes: N[] = names.map((id, i) => ({
      id, n: counts.get(id) ?? 0,
      x: previous.get(id)?.x ?? W / 2 + Math.cos((i / names.length) * 2 * Math.PI) * 200,
      y: previous.get(id)?.y ?? H / 2 + Math.sin((i / names.length) * 2 * Math.PI) * 200,
    }))
    const byName = new Set(names)

    // Arcs : les triples observés (typés), puis les prédicats déclarés jamais vus (pointillés).
    const links: L[] = []
    const seen = new Set<string>()
    const pairRank = new Map<string, number>()
    const push = (s: string, p: string, t: string, n: number, status: L['status'], triple?: Triple) => {
      const k = `${s}|${p}|${t}`
      if (seen.has(k) || !byName.has(s) || !byName.has(t)) return
      seen.add(k)
      const pk = [s, t].sort().join('|')
      const rank = pairRank.get(pk) ?? 0
      pairRank.set(pk, rank + 1)
      links.push({ source: s, target: t, p, n, status, triple, rank })
    }
    const allowed = new Set<string>()
    for (const r of onto?.relations ?? []) for (const s of r.domain ?? []) for (const t of r.range ?? []) allowed.add(`${s}|${r.name.toUpperCase()}|${t}`)
    for (const tr of triples) {
      if (tr.p === UNTYPED || AUX.has(tr.s) || AUX.has(tr.t)) continue
      const ok = allowed.size === 0 || allowed.has(`${tr.s}|${tr.p}|${tr.t}`)
      push(tr.s, tr.p, tr.t, tr.n, ok ? 'ok' : 'hors', tr)
    }
    for (const r of onto?.relations ?? []) for (const s of r.domain ?? []) for (const t of r.range ?? []) push(s, r.name.toUpperCase(), t, 0, 'vide')

    const maxN = Math.max(1, ...links.map((l) => l.n))
    const maxC = Math.max(1, ...nodes.map((d) => d.n))
    const radius = (d: N) => Math.max(28 + 32 * Math.sqrt(d.n / maxC), 4.2 * d.id.length + 8)
    const width = (l: L) => (l.n ? 1.5 + 9 * (l.n / maxN) : 1)
    const stroke = (l: L) => (l.status === 'vide' ? '#4b5563' : l.status === 'hors' ? '#f59e0b' : predicateColor(l.p))
    const isActive = (l: L) => { const a = activeRef.current; return !!a && !!l.triple && l.triple.s === a.s && l.triple.p === a.p && l.triple.t === a.t }
    const dim = (l: L) => (activeRef.current && !isActive(l) ? 0.2 : 1)

    const defs = svg.append('defs')
    const markers = new Set(links.map(stroke))
    markers.forEach((c) => {
      defs.append('marker').attr('id', `arrow-${c.replace('#', '')}`).attr('viewBox', '0 -5 10 10')
        .attr('refX', 9).attr('refY', 0).attr('markerWidth', 12).attr('markerHeight', 12).attr('markerUnits', 'userSpaceOnUse').attr('orient', 'auto')
        .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', c)
    })

    const g = svg.append('g')
    const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([0.4, 3])
      .filter((e: Event) => e.type !== 'wheel' || (e as WheelEvent).ctrlKey || (e as WheelEvent).metaKey)
      .wheelDelta((e: WheelEvent) => -e.deltaY * 0.002)
      .on('zoom', (e) => g.attr('transform', e.transform))
    svg.call(zoom as never)

    const link = g.append('g').selectAll('path').data(links).join('path')
      .attr('fill', 'none').attr('stroke', stroke).attr('stroke-width', width)
      .attr('stroke-dasharray', (l) => (l.status === 'vide' ? '4 5' : null))
      .attr('stroke-opacity', dim)
      .attr('marker-end', (l) => `url(#arrow-${stroke(l).replace('#', '')})`)
      .style('cursor', (l) => (l.triple ? 'pointer' : 'default'))
      .on('click', (_e, l) => { if (l.triple) cbRef.current.onArcClick?.(isActive(l) ? null : l.triple) })
    link.append('title').text((l) => (l.n ? `${predicateLabel(l.p)} · ${l.n} relation${l.n > 1 ? 's' : ''}` : `${predicateLabel(l.p)} : prévu par l'ontologie, jamais instancié ici`))

    const hit = g.append('g').selectAll('path').data(links.filter((l) => !!l.triple)).join('path')
      .attr('fill', 'none').attr('stroke', 'transparent').attr('stroke-width', 14).style('cursor', 'pointer')
      .on('click', (_e, l) => cbRef.current.onArcClick?.(isActive(l) ? null : l.triple!))
    const labelled = new Set(links.filter((l) => l.n > 0).sort((a, b) => b.n - a.n).slice(0, 14))
    const labelG = g.append('g').selectAll('g').data(links.filter((l) => labelled.has(l))).join('g')
      .style('cursor', 'pointer').attr('opacity', dim)
      .on('click', (_e, l) => { if (l.triple) cbRef.current.onArcClick?.(isActive(l) ? null : l.triple) })
    labelG.append('rect').attr('fill', '#0b0b0c').attr('fill-opacity', 0.85).attr('rx', 3)
    labelG.append('text')
      .text((l) => `${predicateLabel(l.p)} · ${l.n}`)
      .attr('font-size', 12).attr('font-weight', 600)
      .attr('fill', stroke).attr('text-anchor', 'middle').attr('dy', 4)
    labelG.each(function () {
      const t = d3.select(this).select<SVGTextElement>('text').node()!.getBBox()
      d3.select(this).select('rect').attr('x', t.x - 4).attr('y', t.y - 2).attr('width', t.width + 8).attr('height', t.height + 4)
    })

    const node = g.append('g').selectAll('g').data(nodes).join('g')
      .style('cursor', 'pointer')
      .on('click', (_e, d) => cbRef.current.onClassClick?.(d.id))
      .call(d3.drag<SVGGElement, N>()
        .on('start', (e, d) => { if (!e.active) simRef.current?.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y })
        .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y })
        .on('end', (e, d) => { if (!e.active) simRef.current?.alphaTarget(0); d.fx = e.x; d.fy = e.y }) as never)
    node.append('circle').attr('r', radius)
      .attr('fill', (d) => registry.colors[d.id] ?? '#6b7280')
      .attr('fill-opacity', (d) => (d.n ? 0.9 : 0.25))
      .attr('stroke', (d) => (d.n ? '#ffffff' : '#6b7280')).attr('stroke-width', 2)
      .attr('stroke-dasharray', (d) => (d.n ? null : '3 3'))
    node.append('text').text((d) => d.id)
      .attr('text-anchor', 'middle').attr('dy', (d) => (d.n ? -2 : 4))
      .attr('font-size', 14).attr('font-weight', 700).attr('fill', (d) => (d.n ? '#0b0b0c' : '#9ca3af'))
    node.filter((d) => d.n > 0).append('text').text((d) => `${d.n} entité${d.n > 1 ? 's' : ''}`)
      .attr('text-anchor', 'middle').attr('dy', 14).attr('font-size', 11).attr('fill', '#0b0b0c')

    const sim = d3.forceSimulation<N>(nodes)
      .force('link', d3.forceLink<N, L>(links).id((d) => d.id).distance(210).strength(0.5))
      .force('charge', d3.forceManyBody().strength(-1100))
      .force('center', d3.forceCenter(W / 2, H / 2))
      .force('x', d3.forceX(W / 2).strength(0.06))
      .force('y', d3.forceY(H / 2).strength(0.08))
      .force('collide', d3.forceCollide<N>((d) => radius(d) + 40))
    const render = () => {
        link.attr('d', (l) => {
          const s = l.source as N, t = l.target as N
          if (s === t) { const r = radius(s); return `M${s.x! - 4},${s.y! - r}A${r * 0.6},${r * 0.6} 0 1,1 ${s.x! + 4},${s.y! - r}` }
          const dx = t.x! - s.x!, dy = t.y! - s.y!
          const dist = Math.hypot(dx, dy) || 1
          const rs = radius(s), rt = radius(t)
          const sx = s.x! + (dx / dist) * rs, sy = s.y! + (dy / dist) * rs
          const tx = t.x! - (dx / dist) * (rt + 4), ty = t.y! - (dy / dist) * (rt + 4)
          const dr = dist * (1.2 + l.rank * 0.9)
          return `M${sx},${sy}A${dr},${dr} 0 0,1 ${tx},${ty}`
        })
        // zone de clic large et invisible, calquée sur chaque arc instancié
        hit.attr('d', (l) => (link.nodes()[links.indexOf(l)] as SVGPathElement).getAttribute('d') ?? '')
        labelG.attr('transform', (l) => {
          const s = l.source as N, t = l.target as N
          if (s === t) return `translate(${s.x},${s.y! - radius(s) * 1.9})`
          const mx = (s.x! + t.x!) / 2, my = (s.y! + t.y!) / 2
          const dx = t.x! - s.x!, dy = t.y! - s.y!
          const dist = Math.hypot(dx, dy) || 1
          const off = 16 + l.rank * 24
          return `translate(${mx - (dy / dist) * off},${my + (dx / dist) * off})`
        })
        node.attr('transform', (d) => `translate(${d.x},${d.y})`)
    }
    sim.on('tick', render)
    const fit = (animate: boolean) => {
      const box = g.node()?.getBBox()
      if (!box || !box.width) return
      const k = Math.min(1.1, 0.9 * Math.min(W / box.width, H / box.height))
      const t = d3.zoomIdentity.translate(W / 2, H / 2).scale(k).translate(-(box.x + box.width / 2), -(box.y + box.height / 2))
      ;(animate ? svg.transition().duration(400) : svg).call(zoom.transform as never, t)
    }
    // Disposition calculée d'un coup (pas d'attente), puis la simulation ne fait que détendre.
    sim.stop()
    for (let i = 0; i < 250; i++) sim.tick()
    render()
    fit(false)
    sim.alpha(0.1).restart()
    sim.on('end', () => fit(true))
    restyleRef.current = () => {
      link.attr('stroke-opacity', dim)
      labelG.attr('opacity', dim)
    }
    simRef.current = sim
    return () => { sim.stop() }
  }, [registry, classes, triples])

  return <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={`w-full h-full ${className}`} />
}
