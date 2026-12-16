'use client'

import { useEffect, useState } from 'react'

type Entity = { name: string; type: string; description?: string }
type Relation = { source: string; target: string; type: string; description?: string }

interface EntityEdit { name: string; type: string; removed: boolean }
interface RelationEdit { type: string; removed: boolean }

/** Corrections de l'utilisateur, mises en consignes pour le prompt d'extraction. */
export function correctionsToHints(
  entities: Entity[], entityEdits: EntityEdit[],
  relations: Relation[], relationEdits: RelationEdit[],
  remarks: string,
): string[] {
  const out: string[] = []
  entities.forEach((e, i) => {
    const ed = entityEdits[i]
    if (!ed) return
    if (ed.removed) { out.push(`- « ${e.name} » n'est pas une entité à extraire.`); return }
    if (ed.name.trim() && ed.name.trim() !== e.name) out.push(`- L'entité « ${e.name} » doit s'appeler « ${ed.name.trim()} ».`)
    if (ed.type !== e.type) out.push(`- « ${ed.name.trim() || e.name} » est de classe ${ed.type}, pas ${e.type}.`)
  })
  relations.forEach((r, i) => {
    const ed = relationEdits[i]
    if (!ed) return
    if (ed.removed) out.push(`- Ne pas extraire de relation ${r.type} entre « ${r.source} » et « ${r.target} ».`)
    else if (ed.type !== r.type) out.push(`- La relation entre « ${r.source} » et « ${r.target} » a pour prédicat ${ed.type}, pas ${r.type}.`)
  })
  remarks.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => out.push(`- ${l}`))
  return out
}

/**
 * Sous le graphe extrait d'un test : corriger les entités et relations (renommer, changer de classe
 * ou de prédicat, supprimer), puis relancer le même extrait avec ces corrections en consignes.
 */
export default function ExtractionCorrections({
  entities, relations, classNames, relationNames, running, onRun, onAddExample,
}: {
  entities: Entity[]
  relations: Relation[]
  classNames: string[]
  relationNames: string[]
  running: boolean
  onRun: (hints: string) => void
  /** Rend une correction de relation durable : ajout à l'exemple du prédicat dans l'ontologie. */
  onAddExample?: (relation: string, text: string) => void
}) {
  const [entityEdits, setEntityEdits] = useState<EntityEdit[]>([])
  const [relationEdits, setRelationEdits] = useState<RelationEdit[]>([])
  const [remarks, setRemarks] = useState('')

  // Nouveau résultat de test : on repart de ce que le modèle a extrait.
  useEffect(() => {
    setEntityEdits(entities.map(e => ({ name: e.name, type: e.type, removed: false })))
    setRelationEdits(relations.map(r => ({ type: r.type, removed: false })))
  }, [entities, relations])

  const hints = correctionsToHints(entities, entityEdits, relations, relationEdits, remarks)
  const field = 'rounded border border-stone-300 bg-[var(--field)] px-1 py-0.5 text-xs'
  const setEntity = (i: number, patch: Partial<EntityEdit>) =>
    setEntityEdits(prev => prev.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  const setRelation = (i: number, patch: Partial<RelationEdit>) =>
    setRelationEdits(prev => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <details className="mt-3 rounded border border-stone-200 bg-[var(--field)] p-3 text-sm" data-tour="corrections">
      <summary className="cursor-pointer font-medium text-stone-800">
        Corriger cette extraction et relancer {hints.length > 0 && <span className="text-amber-700">({hints.length} correction{hints.length > 1 ? 's' : ''})</span>}
      </summary>
      <p className="mt-2 text-xs text-stone-500">
        Les corrections sont transmises au modèle comme consignes pour ce même extrait ; elles ne modifient ni
        l&apos;ontologie ni le graphe ingéré. Pour les rendre durables, ajoutez-les à l&apos;exemple du prédicat.
      </p>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase text-stone-500">Entités ({entities.length})</h4>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {entities.map((e, i) => entityEdits[i] && (
              <div key={i} className={`flex items-center gap-1 ${entityEdits[i].removed ? 'opacity-40 line-through' : ''}`}>
                <input className={`${field} flex-1`} value={entityEdits[i].name} disabled={entityEdits[i].removed}
                  onChange={ev => setEntity(i, { name: ev.target.value })} />
                <select className={field} value={entityEdits[i].type} disabled={entityEdits[i].removed}
                  onChange={ev => setEntity(i, { type: ev.target.value })}>
                  {Array.from(new Set([e.type, ...classNames])).map(c => <option key={c}>{c}</option>)}
                </select>
                <button type="button" className="px-1 text-stone-500 hover:text-red-700"
                  title={entityEdits[i].removed ? 'Rétablir' : 'Ne pas extraire'}
                  onClick={() => setEntity(i, { removed: !entityEdits[i].removed })}>
                  {entityEdits[i].removed ? '↺' : '✕'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase text-stone-500">Relations ({relations.length})</h4>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {relations.map((r, i) => relationEdits[i] && (
              <div key={i} className={`flex items-center gap-1 text-xs ${relationEdits[i].removed ? 'opacity-40 line-through' : ''}`}>
                <span className="flex-1 truncate" title={r.description}>{r.source} → {r.target}</span>
                <select className={field} value={relationEdits[i].type} disabled={relationEdits[i].removed}
                  onChange={ev => setRelation(i, { type: ev.target.value })}>
                  {Array.from(new Set([r.type, ...relationNames])).map(n => <option key={n}>{n}</option>)}
                </select>
                {onAddExample && !relationEdits[i].removed && relationEdits[i].type !== r.type && relationNames.includes(relationEdits[i].type) && (
                  <button type="button" className="px-1 text-stone-500 hover:text-stone-900" title="Ajouter à l'exemple de ce prédicat dans l'ontologie"
                    onClick={() => onAddExample(relationEdits[i].type, `${r.source} → ${r.target}${r.description ? ` : ${r.description}` : ''}`)}>
                    ＋ex.
                  </button>
                )}
                <button type="button" className="px-1 text-stone-500 hover:text-red-700"
                  title={relationEdits[i].removed ? 'Rétablir' : 'Ne pas extraire'}
                  onClick={() => setRelation(i, { removed: !relationEdits[i].removed })}>
                  {relationEdits[i].removed ? '↺' : '✕'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <label className="mt-3 block text-xs text-stone-600">
        Remarques libres (une par ligne)
        <textarea className={`${field} mt-1 block h-16 w-full`} value={remarks} onChange={ev => setRemarks(ev.target.value)}
          placeholder="ex. : les plateformes de données sont des Objets, pas des Acteurs" />
      </label>

      {hints.length > 0 && (
        <pre className="mt-2 whitespace-pre-wrap rounded bg-stone-50 p-2 text-xs text-stone-700">{hints.join('\n')}</pre>
      )}
      <button type="button" disabled={running || hints.length === 0}
        className="mt-2 rounded bg-stone-900 px-3 py-1 text-sm text-[var(--on-ink)] disabled:opacity-40"
        onClick={() => onRun(hints.join('\n'))}>
        {running ? 'Extraction…' : 'Relancer avec ces corrections'}
      </button>
    </details>
  )
}
