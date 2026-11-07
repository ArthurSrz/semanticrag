'use client'

import { useState } from 'react'
import type { DisplayRegistry } from '@/lib/ontology/registry'
import { predicateColor, predicateLabel, UNTYPED, type Triple } from '@/lib/ontology/triples'

/**
 * « Structure révélée » : les classes instanciées et les triples (classe, prédicat, classe)
 * du résultat, comptés. Cliquer un triple met en avant ses arêtes dans le graphe ; survoler une
 * classe allume son secteur. La part de relations non typées est un résultat en soi.
 */
export default function StructurePanel({
  classes, triples, registry, active, onSelect, onHoverClass, onOpenChunks, className = '',
}: {
  classes: Array<[string, number]>
  triples: Triple[]
  registry: DisplayRegistry
  active: Triple | null
  onSelect: (t: Triple | null) => void
  onHoverClass?: (label: string | null) => void
  onOpenChunks?: (t: Triple) => void
  className?: string
}) {
  const [showUntyped, setShowUntyped] = useState(false)
  const typed = triples.filter(t => t.p !== UNTYPED)
  const untyped = triples.filter(t => t.p === UNTYPED)
  const total = triples.reduce((a, t) => a + t.n, 0)
  const untypedN = untyped.reduce((a, t) => a + t.n, 0)
  const max = Math.max(1, ...typed.map(t => t.n))
  const shown = showUntyped ? [...typed, ...untyped] : typed
  const key = (t: Triple) => `${t.s}|${t.p}|${t.t}`

  return (
    <div className={`srag-panel text-xs text-srag-light ${className}`} data-tour="structure">
      <div className="flex items-center justify-between px-3 pt-2">
        <span className="text-sm font-medium">Structure révélée</span>
        <span className="text-srag-muted">{total} relations</span>
      </div>

      <div className="flex flex-wrap gap-1.5 px-3 py-2">
        {classes.map(([label, n]) => (
          <span key={label}
            className="flex items-center gap-1 rounded-full border border-srag-border px-2 py-0.5 cursor-default"
            style={{ fontSize: `${Math.min(14, 10 + Math.sqrt(n))}px` }}
            onMouseEnter={() => onHoverClass?.(label)} onMouseLeave={() => onHoverClass?.(null)}>
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: registry.colors[label] ?? '#888' }} />
            {label} <span className="text-srag-muted">{n}</span>
          </span>
        ))}
      </div>

      <div className="max-h-56 overflow-y-auto px-1 pb-1">
        {shown.length === 0 && <p className="px-2 py-2 text-srag-muted">Aucune relation typée par l&apos;ontologie dans ce résultat.</p>}
        {shown.map(t => {
          const isActive = active ? key(active) === key(t) : false
          return (
            <div key={key(t)}
              className={`group grid grid-cols-[1fr_auto] items-center gap-2 rounded px-2 py-1 cursor-pointer hover:bg-srag-dark-hover ${isActive ? 'bg-srag-dark-hover ring-1 ring-srag-border' : ''}`}
              onClick={() => onSelect(isActive ? null : t)}
              title="Mettre en avant ces relations dans le graphe">
              <div className="truncate">
                <span style={{ color: registry.colors[t.s] }}>{t.s}</span>
                <span className="mx-1" style={{ color: predicateColor(t.p) }}>─{predicateLabel(t.p)}→</span>
                <span style={{ color: registry.colors[t.t] }}>{t.t}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-16 h-1.5 rounded bg-srag-dark overflow-hidden">
                  <span className="block h-full" style={{ width: `${(100 * t.n) / max}%`, backgroundColor: predicateColor(t.p) }} />
                </span>
                <span className="w-6 text-right tabular-nums">{t.n}</span>
                {onOpenChunks && t.chunks.length > 0 && (
                  <button type="button" className="text-srag-muted hover:text-srag-light"
                    title={`${t.chunks.length} extrait(s) du texte fondent ces relations`}
                    onClick={e => { e.stopPropagation(); onOpenChunks(t) }}>
                    ¶{t.chunks.length}
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {untypedN > 0 && (
        <label className="flex items-center gap-2 border-t border-srag-border px-3 py-2 text-srag-muted cursor-pointer">
          <input type="checkbox" checked={showUntyped} onChange={e => setShowUntyped(e.target.checked)} />
          afficher les {untypedN} relations non typées ({Math.round((100 * untypedN) / total)} % du résultat)
        </label>
      )}
    </div>
  )
}
