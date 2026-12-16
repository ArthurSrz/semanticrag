'use client'

/**
 * Vue compacte et figee d'une ontologie : le schema tel qu'il etait au moment
 * d'un test d'extraction. Affiche en face du graphe extrait, pour que chaque
 * resultat se lise avec la regle qui l'a produit.
 */
import { useEffect, useRef } from 'react'
import * as d3 from 'd3'
import { Ontology, THESAURUS_CLASS, classColors } from '@/lib/ontology/schema'

const W = 900
const H = 520
const R = 34

export default function OntologyMini({ ontology, title }: { ontology: Ontology; title: string }) {
  const ref = useRef<SVGSVGElement | null>(null)

  useEffect(() => {
    if (!ref.current) return
    const svg = d3.select(ref.current)
    svg.selectAll('*').remove()
    const colors = classColors(ontology)
    type N = d3.SimulationNodeDatum & { id: string; props: number }
    type L = d3.SimulationLinkDatum<N> & { name: string }
    const nodes: N[] = ontology.classes.map((c) => ({ id: c.name, props: c.properties.length }))
    const ids = new Set(nodes.map((n) => n.id))
    const seen = new Set<string>()
    const links: L[] = []
    for (const r of ontology.relations) {
      for (const s of r.domain ?? []) for (const t of r.range ?? []) {
        if (!ids.has(s) || !ids.has(t) || t === THESAURUS_CLASS) continue
        const k = `${r.name}~${[s, t].sort().join('~')}`
        if (seen.has(k)) continue
        seen.add(k)
        links.push({ source: s, target: t, name: r.name })
      }
    }
    svg.append('defs').append('marker').attr('id', 'mini-arrow').attr('viewBox', '0 -5 10 10')
      .attr('refX', 10).attr('refY', 0).attr('markerWidth', 6).attr('markerHeight', 6).attr('orient', 'auto')
      .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', '#a8a29e')
    const g = svg.append('g')
    const link = g.append('g').selectAll('path').data(links).join('path')
      .attr('fill', 'none').attr('stroke', '#a8a29e').attr('stroke-width', 1.2).attr('marker-end', 'url(#mini-arrow)')
    const label = g.append('g').selectAll('text').data(links).join('text').text((d) => d.name)
      .attr('font-size', 9).attr('fill', '#57534e').attr('text-anchor', 'middle')
    const node = g.append('g').selectAll('g').data(nodes).join('g')
    node.append('circle').attr('r', R).attr('fill', (d) => colors[d.id]).attr('opacity', 0.9).attr('stroke', '#fff').attr('stroke-width', 2)
    node.append('text').text((d) => d.id).attr('text-anchor', 'middle').attr('dy', 3).attr('font-size', 11).attr('font-weight', 600).attr('fill', '#1c1917')
    node.append('text').text((d) => (d.props ? `${d.props} prop.` : '')).attr('text-anchor', 'middle').attr('dy', 16).attr('font-size', 8).attr('fill', '#44403c')
    const sim = d3.forceSimulation<N>(nodes)
      .force('link', d3.forceLink<N, L>(links).id((d) => d.id).distance(170))
      .force('charge', d3.forceManyBody().strength(-700))
      .force('center', d3.forceCenter(W / 2, H / 2))
      .force('x', d3.forceX(W / 2).strength(0.05))
      .force('y', d3.forceY(H / 2).strength(0.05))
      .force('collide', d3.forceCollide(R * 1.8))
      .on('tick', () => {
        link.attr('d', (d) => {
          const s = d.source as N, t = d.target as N
          const dr = Math.hypot(t.x! - s.x!, t.y! - s.y!) * 1.5
          return `M${s.x},${s.y}A${dr},${dr} 0 0,1 ${t.x},${t.y}`
        })
        label.attr('x', (d) => ((d.source as N).x! + (d.target as N).x!) / 2).attr('y', (d) => ((d.source as N).y! + (d.target as N).y!) / 2 - 5)
        node.attr('transform', (d) => `translate(${d.x},${d.y})`)
      })
    return () => { sim.stop() }
  }, [ontology])

  return (
    <section className="mt-4 rounded-lg border border-stone-200 bg-white">
      <div className="border-b border-stone-100 px-4 py-2 text-xs">
        <span className="font-semibold text-stone-900">{title}</span>
        <span className="ml-2 text-stone-500">{ontology.classes.length} classes, {ontology.relations.length} relations</span>
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full" />
    </section>
  )
}
