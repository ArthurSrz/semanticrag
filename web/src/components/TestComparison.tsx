'use client'

/**
 * Test comparatif : deux ontologies appliquees au meme extrait, cote a cote.
 *
 * L'outil sert a mettre en debat des lectures d'un corpus : on montre donc ce
 * que chacune extrait du meme passage, ce qu'elles nomment toutes les deux
 * (mais classent autrement), et leurs reponses aux memes questions.
 */

import { useEffect, useState } from 'react'
import { classColors, type Ontology } from '@/lib/ontology/schema'
import ExtractionPreview from './ExtractionPreview'
import OntologyMini from './OntologyMini'
import type { QuestionScore, TestResult } from './OntologyEditor'

export interface TestRun { label: string; ontology: Ontology; result: TestResult }
type Entity = TestResult['resultat']['entities'][number]
export interface SharedEntity { name: string; typeA: string; typeB: string }

/**
 * Entites que les deux extractions designent toutes les deux, avec la classe
 * que chaque lecture leur donne. C'est ce que le bandeau donne a debattre :
 * la meme chose du texte, rangee differemment.
 */
export function sharedEntities(a: Entity[], b: Entity[]): SharedEntity[] {
  // Meme nom une fois la casse, les accents et la ponctuation retires, ou nom de l'une
  // contenu mot pour mot dans celui de l'autre (« INSERM » / « LABORATOIRE 1, INSERM »).
  // ponytail: pas de pluriels ni de synonymes ; l'inclusion ignore les noms de moins de
  // 5 lettres (« IA ») pour eviter les faux appariements. Passer aux embeddings si ca ne suffit pas.
  const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const same = (x: string, y: string) => {
    if (x === y) return true
    const [short, long] = x.length <= y.length ? [x, y] : [y, x]
    return short.length >= 5 && ` ${long} `.includes(` ${short} `)
  }
  const out: SharedEntity[] = []
  const seen = new Set<string>()
  for (const ea of a) {
    const na = norm(ea.name)
    if (!na || seen.has(na)) continue
    const eb = b.find((e) => norm(e.name) === na) ?? b.find((e) => same(na, norm(e.name)))
    if (!eb) continue
    seen.add(na)
    out.push({ name: norm(eb.name) === na ? ea.name : `${ea.name} / ${eb.name}`, typeA: ea.type, typeB: eb.type })
  }
  return out
}

const grams = (kg: number | null | undefined) => (kg == null ? null : `${(kg * 1000).toFixed(2)} g CO₂eq`)

function Column({ run, tag }: { run: TestRun; tag: string }) {
  const r = run.result.resultat
  const names = run.ontology.classes.map((c) => c.name)
  return (
    <div className="min-w-0">
      <p className="border-b border-stone-300 pb-1 text-xs text-stone-600">
        <span className="mr-2 font-srag text-2xl font-medium text-stone-900">{tag} · {run.label}</span>
        {run.result.modele}, {run.result.duree_s} s{grams(run.result.carbone.kgCO2eq) && `, ${grams(run.result.carbone.kgCO2eq)}`}
      </p>
      <OntologyMini ontology={run.ontology} title={`Ontologie appliquée (${run.label})`} />
      <ExtractionPreview title={`Graphe extrait (${run.label})`} entities={r.entities} relations={r.relations}
        violations={r.violations_domaine} predicatsHorsOntologie={r.predicats_hors_ontologie}
        colors={classColors(run.ontology)} classNames={names} />
      {!!r.violations_domaine.length && (
        <ul className="mt-2 space-y-0.5 text-xs text-amber-700">
          {r.violations_domaine.map((v, i) => (
            <li key={i}>{v.source} ({v.source_type}) —{v.relation}→ {v.target} ({v.target_type})</li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function TestComparison({ a, b, pending, questions, onClose }: {
  a: TestRun
  b: TestRun | null
  /** Libelle de la seconde extraction tant qu'elle tourne ou si elle a echoue. */
  pending: string
  questions: Array<{ id: string; question: string }>
  onClose: () => void
}) {
  const ra = a.result.resultat
  const rb = b?.result.resultat
  const shared = rb ? sharedEntities(ra.entities, rb.entities) : []
  const rows: Array<[string, number, number | undefined]> = [
    ['entités', ra.entities.length, rb?.entities.length],
    ['relations', ra.relations.length, rb?.relations.length],
    ['hors domaine', ra.violations_domaine.length, rb?.violations_domaine.length],
    ['hors vocabulaire', ra.predicats_hors_ontologie.length, rb?.predicats_hors_ontologie.length],
  ]
  const qa = a.result.questions?.par_question ?? []
  const qb = b?.result.questions?.par_question ?? []

  return (
    <section className="mt-4 border border-stone-300 bg-[var(--card)] p-4">
      <div className="mb-3 flex items-baseline border-b border-stone-200 pb-1.5">
        <h3 className="font-srag text-xl font-medium text-stone-900">Deux lectures du même extrait</h3>
        <button className="ml-auto text-xs underline" onClick={onClose}>fermer la comparaison</button>
      </div>

      <table className="mb-2 text-xs">
        <thead><tr className="text-left text-stone-500"><th className="pr-4 font-normal" /><th className="pr-4 font-medium">{a.label}</th><th className="font-medium">{b?.label ?? pending}</th></tr></thead>
        <tbody>
          {rows.map(([k, x, y]) => (
            <tr key={k}><td className="pr-4 text-stone-600">{k}</td><td className="pr-4 tabular-nums">{x}</td><td className="tabular-nums">{y ?? '…'}</td></tr>
          ))}
        </tbody>
      </table>
      {!!shared.length && (
        <div className="mb-2 text-xs">
          <p className="font-semibold">Nommées par les deux lectures ({shared.length}) :</p>
          <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">
            {shared.map((s) => (
              <li key={s.name} className={s.typeA === s.typeB ? 'text-stone-600' : 'text-stone-900'}>
                {s.name} : {s.typeA} / {s.typeB}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mb-3 text-[11px] text-stone-500">
        Le modèle ne rend jamais deux fois exactement la même extraction : seul un écart qui persiste
        d&apos;un passage à l&apos;autre est imputable à l&apos;ontologie.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Column run={a} tag="A" />
        {b ? <Column run={b} tag="B" /> : (
          <p className="self-start border-b border-stone-300 pb-1 font-srag text-2xl text-stone-500">B · {pending}</p>
        )}
      </div>

      {(!!qa.length || !!qb.length) && (
        <div className="mt-4 space-y-3 text-xs">
          <h4 className="font-srag text-lg font-medium text-stone-900">Les mêmes questions, deux réponses</h4>
          {qa.map((pa) => {
            const pb = qb.find((x) => x.id === pa.id)
            return (
              <div key={pa.id} className="border-t border-stone-200 pt-2">
                <p className="mb-1 font-semibold">{pa.id} — {questions.find((q) => q.id === pa.id)?.question}</p>
                <div className="grid gap-4 lg:grid-cols-2">
                  {[pa, pb].map((p, i) => (
                    <div key={i}>
                      {!p ? <p className="text-stone-500">{pending}</p>
                        : p.erreur ? <p className="text-red-700">{p.erreur}</p>
                        : <p className={`whitespace-pre-wrap ${p.insuffisant ? 'text-amber-700' : 'text-stone-700'}`}>
                            {p.insuffisant && <span className="mr-2 font-medium">insuffisant</span>}{p.reponse}
                          </p>}
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

interface EvalRun { evaluated_at: string; modele: string; document: string; chunks: number; questions?: { par_question: QuestionScore[] } | null }

/**
 * Reponses deja enregistrees par les evaluations de deux versions, question par question.
 * Aucun appel au modele : on relit le dernier passage de chaque version qui a pose des questions.
 */
export function RecordedAnswers({ versionA, versionB, titleOf, questions, stamp }: {
  versionA: string
  versionB: string
  /** « v1.5 · Acteur-reseau » */
  titleOf: (version: string) => string
  questions: Array<{ id: string; question: string }>
  /** change quand une evaluation vient d'etre enregistree, pour relire */
  stamp: number
}) {
  const [runs, setRuns] = useState<Record<string, EvalRun[] | null>>({})
  useEffect(() => {
    let alive = true
    for (const v of [versionA, versionB]) {
      fetch(`/api/ontology/${v}/evaluations`, { cache: 'no-store' }).then((r) => r.json())
        .then((d) => { if (alive) setRuns((x) => ({ ...x, [v]: (d.runs ?? []).filter((r: EvalRun) => r.questions?.par_question?.length) })) })
        .catch(() => { if (alive) setRuns((x) => ({ ...x, [v]: null })) })
    }
    return () => { alive = false }
  }, [versionA, versionB, stamp])

  const last = (v: string) => [...(runs[v] ?? [])].sort((x, y) => x.evaluated_at.localeCompare(y.evaluated_at)).pop()
  const cols = [versionA, versionB].map((v) => ({ v, run: last(v), n: runs[v]?.length ?? 0 }))
  const differ = cols[0].run && cols[1].run && (cols[0].run.document !== cols[1].run.document || cols[0].run.chunks !== cols[1].run.chunks)

  return (
    <section className="mt-4 border border-stone-300 bg-[var(--card)] p-4 text-xs">
      <h3 className="mb-1 border-b border-stone-200 pb-1.5 font-srag text-xl font-medium text-stone-900">Réponses enregistrées par les évaluations</h3>
      <div className="grid gap-4 lg:grid-cols-2">
        {cols.map(({ v, run, n }) => (
          <p key={v} className="text-stone-600">
            <span className="mr-2 font-srag text-lg font-medium text-stone-900">{titleOf(v)}</span>
            {run ? <>{new Date(run.evaluated_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, {run.modele}, {run.document} ({run.chunks} chunks) — dernier de {n} passage(s)</>
              : runs[v] === undefined ? 'lecture…' : 'pas encore évaluée avec des questions : lancez son évaluation à droite.'}
          </p>
        ))}
      </div>
      {differ && <p className="mt-1 text-amber-700">Les deux évaluations ne portent pas sur le même extrait : les réponses ne sont pas comparables terme à terme.</p>}
      {(cols[0].run || cols[1].run) && questions.map((q) => {
        const cells = cols.map(({ run }) => run?.questions?.par_question.find((x) => x.id === q.id))
        if (!cells[0] && !cells[1]) return null
        return (
          <div key={q.id} className="mt-3 border-t border-stone-200 pt-2">
            <p className="mb-1 font-semibold">{q.id} — {q.question}</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {cells.map((p, i) => (
                <div key={i}>
                  {!p ? <p className="text-stone-400">question non posée</p>
                    : p.erreur ? <p className="text-red-700">{p.erreur}</p>
                    : <p className={`whitespace-pre-wrap ${p.insuffisant ? 'text-amber-700' : 'text-stone-700'}`}>
                        {p.insuffisant && <span className="mr-2 font-medium">insuffisant</span>}{p.reponse}
                      </p>}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </section>
  )
}
