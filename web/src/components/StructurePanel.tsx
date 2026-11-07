'use client'

import type { DisplayRegistry } from '@/lib/ontology/registry'
import { allowedTriples, isConform, NONCONFORM_COLOR, predicateColor, predicateLabel, type Triple } from '@/lib/ontology/triples'

/**
 * « Structure révélée » : les classes instanciées et les triples (classe, prédicat, classe)
 * du résultat, comptés. Cliquer un triple met en avant ses arêtes dans le graphe ; survoler une
 * classe allume son secteur. La part de relations non typées est un résultat en soi.
 */
export default function StructurePanel({
  triples, registry, active, onSelect, onOpenChunks, className = '', documents,
}: {
  /** conservé pour compatibilité ; les classes sont nommées et comptées dans le catalogue */
  classes?: Array<[string, number]>
  triples: Triple[]
  registry: DisplayRegistry
  active: Triple | null
  onSelect: (t: Triple | null) => void
  onOpenChunks?: (t: Triple) => void
  className?: string
  /** documents cochés : au-delà d'un, une colonne de comptes par document */
  documents?: Array<{ id: string; name: string }>
}) {
  const compare = (documents?.length ?? 0) > 1 ? documents! : null
  const allowed = allowedTriples(registry.ontology)
  const total = triples.reduce((a, t) => a + t.n, 0)
  const nonConform = triples.filter(t => !isConform(t, allowed)).reduce((a, t) => a + t.n, 0)
  const max = Math.max(1, ...triples.map(t => t.n))
  const shown = triples
  const key = (t: Triple) => `${t.s}|${t.p}|${t.t}`

  return (
    <div className={`srag-panel text-xs text-srag-light ${className}`} data-tour="structure">
      <div className="flex items-center justify-between px-3 pt-2">
        <span className="text-srag-muted">
          Conformité à l&apos;ontologie : <span className="text-srag-light">{total ? Math.round((100 * (total - nonConform)) / total) : 100} %</span>
          {nonConform > 0 && <span style={{ color: NONCONFORM_COLOR }}> · {nonConform} relation{nonConform > 1 ? 's' : ''} hors domaine ou co-domaine</span>}
        </span>
      </div>

      {compare && (
        <div className="flex justify-end gap-1 px-3 text-[10px] text-srag-muted">
          {compare.map(d => <span key={d.id} className="w-10 truncate text-right" title={d.name}>{d.name.slice(0, 8)}</span>)}
          <span className="w-14" /><span className="w-[7.5rem]" />
        </div>
      )}
      <div className="max-h-56 overflow-y-auto px-1 pb-1">
        {shown.length === 0 && <p className="px-2 py-2 text-srag-muted">Aucune relation typée par l&apos;ontologie dans ce résultat.</p>}
        {shown.map(t => {
          const isActive = active ? key(active) === key(t) : false
          return (
            <div key={key(t)}
              className={`group grid grid-cols-[1fr_auto] items-center gap-2 rounded px-2 py-1 cursor-pointer hover:bg-srag-dark-hover ${isActive ? 'bg-srag-dark-hover ring-1 ring-srag-border' : ''}`}
              onClick={() => onSelect(isActive ? null : t)}
              title="Mettre en avant ces relations dans le graphe">
              <div className="truncate" title={isConform(t, allowed) ? undefined : `« ${predicateLabel(t.p)} » n'est pas déclaré de ${t.s} vers ${t.t} dans l'ontologie`}>
                {!isConform(t, allowed) && <span className="mr-1" style={{ color: NONCONFORM_COLOR }}>⚠</span>}
                <span style={{ color: registry.colors[t.s] }}>{t.s}</span>
                <span className="mx-1" style={{ color: isConform(t, allowed) ? predicateColor(t.p) : NONCONFORM_COLOR }}>─{predicateLabel(t.p)}→</span>
                <span style={{ color: registry.colors[t.t] }}>{t.t}</span>
              </div>
              <div className="flex items-center gap-2">
                {compare && (
                  <span className="flex items-center gap-1 tabular-nums">
                    {compare.map(d => (
                      <span key={d.id} className="w-10 text-right" title={d.name}
                        style={{ opacity: t.byBook?.[d.id] ? 1 : 0.35 }}>{t.byBook?.[d.id] ?? 0}</span>
                    ))}
                    <span className="w-14 text-[10px] text-[#E8C872]">
                      {compare.filter(d => t.byBook?.[d.id]).length > 1 ? 'commun' : ''}
                    </span>
                  </span>
                )}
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

    </div>
  )
}
