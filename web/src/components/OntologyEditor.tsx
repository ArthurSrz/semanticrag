'use client'

/**
 * Editeur graphique d'ontologie : un atelier plein ecran (en-tete, tiroirs, barre flottante, pied),
 * deux vues « Ma lecture » et « Confronter » masquees sans etre demontees.
 *
 * Demande de l'equipe Enssib (seance du 21/09) : pouvoir tester plusieurs
 * representations et voir ce que chacune change a l'analyse, sans ecrire de
 * RDF ni toucher au code. On manipule donc des classes et des predicats
 * directement sur un canvas, et on publie (fige) des versions successives.
 *
 * Le canvas reprend le force-layout d3 deja present dans le projet
 * (GraphVisualizationD3), mais sur le schema et non sur les instances : un
 * noeud est une CLASSE, une arete un TYPE de relation.
 */

import { downloadSvg, downloadSvgAsPng, downloadText, stamp } from '@/lib/utils/download'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as d3 from 'd3'
import ExtractionPreview from './ExtractionPreview'
import ExtractionCorrections from './ExtractionCorrections'
import GuidedTour, { type TourStep } from './GuidedTour'
import AppNav, { AppBrand } from './AppNav'
import { useSearchParams } from 'next/navigation'

// Les textes d'explication qui etaient sur la page (introduction, role de chaque panneau) vivent ici.
const ONTOLOGY_TOUR: TourStep[] = [
  { title: 'Une lecture par chercheur', text: 'Chaque chercheur construit sa lecture du corpus ; l’outil sert ensuite à confronter ces lectures sur les mêmes textes et les mêmes questions. Une lecture est une ontologie : chaque classe est un type d’entité que l’extraction a le droit de produire, chaque flèche un prédicat autorisé.' },
  { target: 'navigation', title: 'Trois vues, une navigation', text: '« Graphe » explore le corpus, « Ma lecture » construit votre schéma, « Confronter » met deux lectures face au même extrait. La vue et les lectures A et B sont dans l’adresse : le bouton Retour fonctionne et un lien ouvre directement une confrontation.' },
  { target: 'version', title: 'La lecture ouverte', text: 'Une lecture se désigne par son nom, son auteur, puis son numéro. Nommez la vôtre ici (Entrée enregistre le nom) ; le menu en ouvre une autre. « Dériver » crée votre lecture à partir de celle qui est ouverte. En vue « Confronter », on choisit ici les lectures A et B, et ⇄ les inverse.' },
  { target: 'versions', title: 'Le tiroir « Lectures »', text: 'Toutes les lectures, avec leur auteur et leur statut. « Créer ma lecture à partir de celle-ci » est le geste d’entrée. « ouvrir » affiche une lecture, « comparer » la place face à la vôtre. Dessous, les enregistrements successifs de la lecture ouverte : comparer, ou restaurer un état antérieur.' },
  { target: 'schema', title: 'Le schéma', text: 'Cliquez une classe ou une flèche : son édition s’ouvre dans le tiroir de droite (Échap le referme, Suppr retire la sélection). Ctrl/⌘ + molette ou pincement pour zoomer, glisser le fond pour se déplacer. Pendant une comparaison, votre lecture (A) reste éditable à gauche, l’autre (B) s’affiche à droite, et un bandeau dit ce qui n’est que dans A, dans les deux, ou que dans B.' },
  { target: 'edition', title: 'La barre du schéma', text: '« Classe » ajoute une classe, « Relation » relie deux classes (cliquez le départ, puis la cible ; Échap annule). « Recentrer » cadre tout le schéma, les classes sans relation peuvent être masquées, « Exporter » produit un SVG, un PNG ou le JSON de la lecture.' },
  { target: 'enregistrer', title: 'Enregistrer, puis publier', text: 'L’icône disquette enregistre le brouillon : elle demande pourquoi vous modifiez (un point ambre signale des modifications en attente). « Publier » fige la lecture : elle ne pourra plus être modifiée, seulement dérivée, et les autres chercheurs pourront la confronter à la leur.' },
  { target: 'pied', title: 'Le pied', text: 'En vue « Ma lecture » : nombre de classes et de relations, et les alertes du schéma (erreurs, classes orphelines), à déplier. En vue « Confronter » : progression en cours, dernier test, dernier passage enregistré.' },
  { target: 'reglages', title: 'Confronter : les réglages', text: 'Le tiroir « Réglages » choisit l’extrait (document et nombre de chunks) et les questions de recherche. Ce jeu de questions est partagé par toutes les lectures : cochez celles à poser au GraphRAG ; la réponse attendue et les verbatims servent de référence.' },
  { target: 'lancer', title: 'Confronter sur un extrait', text: '« Confronter sur cet extrait » envoie les lectures A et B, l’une après l’autre, au modèle sur le même passage du corpus et montre ce que chacune en extrait ; rien n’est écrit en base. Il ne s’agit pas de juger laquelle est la bonne. « Évaluer cette lecture » enregistre trois passages de la lecture A : le modèle ne rend jamais deux fois la même extraction, seul un écart qui se répète est imputable à l’ontologie. « Détail » ouvre les statistiques, les relations et le prompt du dernier test.' },
  { target: 'sections', title: 'Trois sections', text: '« Test comparatif » : les deux lectures du même extrait, côte à côte. « Réponses enregistrées » : le dernier passage évalué de A et de B, question par question. « Évaluations » : conformité et scores de la lecture A, par révision.' },
  { target: 'corrections', title: 'Corriger l’extraction', text: 'Sous le graphe extrait : renommez une entité, changez sa classe ou le prédicat d’une relation, supprimez ce qui est faux, puis « Relancer avec ces corrections ». Une correction de prédicat peut devenir un exemple de la relation.' },
  { target: 'theme', title: 'Thème', text: 'Sombre comme l’explorateur, ou clair : le choix est mémorisé sur ce poste.' },
]
import OntologyMini from './OntologyMini'
import TestComparison, { RecordedAnswers } from './TestComparison'
import { relationCurve } from '@/lib/ontology/curve'
import {
  Ontology,
  OntologyClass,
  OntologyProperty,
  OntologyRelation,
  PropertyType,
  THESAURUS_CLASS,
  classColors,
  deriveDraft,
  diffOntologies,
  isDiffEmpty,
  validateOntology,
  type ResearchQuestion,
  defaultLabel,
  ontologyName,
  versionTitle,
  lectureTitle,
} from '@/lib/ontology/schema'

interface SimClass extends OntologyClass {
  vx?: number; vy?: number; fx?: number | null; fy?: number | null
}
interface SimLink {
  source: string | SimClass
  target: string | SimClass
  relation: OntologyRelation
  /** Index parmi les aretes partageant le meme couple, pour les ecarter. */
  rank: number
}

export interface QuestionScore {
  id: string
  reponse?: string
  erreur?: string
  insuffisant?: boolean
  reference_disponible?: boolean
  lexical?: number | null
  semantique?: number | null
  verbatims_attendus?: number
  verbatims_dans_passage?: number
  verbatims_dans_reponse?: number
}
export interface QuestionsBlock {
  dataset_revision: string
  index: string
  modele: string
  duree_s: number
  index_kgCO2eq: number
  requetes_kgCO2eq: number
  par_question: QuestionScore[]
}
interface QuestionAggregate {
  runs: number; taux_insuffisant: number; lexical_moy: number | null; semantique_moy: number | null
  verbatims_passage_moy: number; verbatims_reponse_moy: number; kgCO2eq_moy: number
}

export interface TestResult {
  questions?: QuestionsBlock | null
  document: string
  chunks_utilises: number
  caracteres: number
  modele: string
  duree_s: number
  carbone: { kWh: number | null; kgCO2eq: number | null; prompt_tokens: number | null; completion_tokens: number | null }
  prompt: string
  sortie_brute: string
  resultat: {
    entities: Array<{ name: string; type: string; description: string }>
    relations: Array<{ source: string; target: string; description: string; type: string; strength: string }>
    par_classe: Record<string, number>
    par_predicat: Record<string, number>
    classes_hors_ontologie: string[]
    predicats_hors_ontologie: string[]
    violations_domaine: Array<{ relation: string; source: string; source_type: string; target: string; target_type: string }>
  }
}

interface Revision {
  revision: string; version: string; status: string; author: string; saved_at: string; message: string
  classes: number; relations: number
}
interface EvalAggregate {
  revision: string; passages: number; conformes: number; taux_conformite: number
  entites_moy: number; relations_moy: number; violations_moy: number; kgCO2eq_moy: number
  violations_par_relation: Record<string, number>; predicats_hors_ontologie: Record<string, number>
  classes_hors_ontologie: Record<string, number>; documents: string[]
  questions?: Record<string, QuestionAggregate>; dataset_revisions?: string[]
  questions_lexical_moy?: number | null; questions_semantique_moy?: number | null; questions_taux_insuffisant?: number | null
}

const PROPERTY_TYPES: PropertyType[] = ['texte', 'enum', 'date', 'booleen', 'reel', 'liste', 'reference']

const WIDTH = 900
const HEIGHT = 560
const R = 46

type VersionEntry = { version: string; label: string; status: string; parent?: string | null; author?: string | null }
const entryOf = (o: Ontology): VersionEntry => ({ version: o.version, label: o.label, status: o.status, parent: o.parent, author: o.author })

export default function OntologyEditor({
  initial,
  versions,
  onLoadVersion,
}: {
  initial: Ontology
  versions: VersionEntry[]
  onLoadVersion: (version: string) => Promise<Ontology>
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const testRef = useRef<HTMLElement | null>(null)
  const questionsRef = useRef<HTMLElement | null>(null)
  // Ouvre le tiroir « Reglages » puis y amene le bloc voulu (le tiroir replie n'a pas de geometrie).
  const reveal = (r: React.RefObject<HTMLElement | null>) => {
    setLeftOpen(true)
    requestAnimationFrame(() => r.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const simRef = useRef<d3.Simulation<SimClass, undefined> | null>(null)
  // Le graphe est redessiné à chaque sélection : le cadrage est conservé d'un dessin à l'autre.
  const zoomTransformRef = useRef<d3.ZoomTransform | null>(null)
  const fitRef = useRef<() => void>(() => {})
  const [hideOrphans, setHideOrphans] = useState(false)
  // Tiroir gauche (versions, puis reglages) et menu d'export : fermes par defaut, Echap les referme.
  const [leftOpen, setLeftOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  // Vue Evaluer : sous-onglet affiche et tiroir de detail du dernier test.
  const [evalTab, setEvalTab] = useState<'test' | 'reponses' | 'evaluations'>('test')
  const [detailOpen, setDetailOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setLeftOpen(false); setExportOpen(false); setDetailOpen(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Theme : sombre par defaut, comme l'explorateur. L'etat est lu apres l'hydratation (localStorage
  // n'existe pas au rendu serveur) ; un script en ligne pose la classe avant, voir le rendu.
  const [theme, setTheme] = useState<'dark' | 'light'>('dark')
  useEffect(() => {
    try { if (localStorage.getItem('srag-theme') === 'light') setTheme('light') } catch { /* navigation privee */ }
  }, [])
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try { localStorage.setItem('srag-theme', next) } catch { /* idem */ }
  }

  const [onto, setOnto] = useState<Ontology>(initial)
  const [selected, setSelected] = useState<string | null>(null)
  const [selectedRelation, setSelectedRelation] = useState<string | null>(null)
  const [linkFrom, setLinkFrom] = useState<string | null>(null)
  // Creation d'une relation depuis le canevas : on choisit d'abord la classe de depart
  // (pickSource), puis la cible (linkFrom). Echap annule.
  const [pickSource, setPickSource] = useState(false)
  const cancelLink = () => { setPickSource(false); setLinkFrom(null) }
  // Lu par les clics du canevas sans reconstruire le schema a chaque changement de mode.
  const linkState = useRef({ pickSource, linkFrom })
  linkState.current = { pickSource, linkFrom }
  useEffect(() => {
    if (!pickSource && !linkFrom) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cancelLink() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickSource, linkFrom])
  const [saving, setSaving] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  // La meme fenetre sert a enregistrer le brouillon ou a publier (figer) la lecture.
  const [publishing, setPublishing] = useState(false)
  const [loadingVersion, setLoadingVersion] = useState<string | null>(null)
  // Versions de cette session absentes de la liste servie au chargement : brouillons
  // derives (draft = leur contenu, rien n'est encore sur le serveur) et versions
  // enregistrees depuis. Sans cela, ouvrir une autre version effacait le brouillon.
  // ponytail: memoire de l'onglet seulement ; un rechargement perd les brouillons non enregistres.
  const [local, setLocal] = useState<Record<string, { entry: VersionEntry; draft?: Ontology }>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [compareWith, setCompareWith] = useState<Ontology | null>(null)
  // Ancien enregistrement affiche a la place du dernier (null : on regarde la tete).
  const [viewing, setViewing] = useState<Revision | null>(null)
  // Etat de reference pour savoir si des modifications seraient perdues en changeant d'affichage.
  const cleanRef = useRef(JSON.stringify(initial))
  const show = (o: Ontology) => { cleanRef.current = JSON.stringify(o); zoomTransformRef.current = null; setOnto(o) }

  // Test sur un extrait : la boucle editer -> extraire -> juger.
  const [samples, setSamples] = useState<Array<{ slug: string; titre: string; chunks: number }>>([])
  const [sampleSlug, setSampleSlug] = useState('')
  const [maxChunks, setMaxChunks] = useState(1)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<TestResult | null>(null)
  // Le test precedent reste affiche a cote du nouveau : c'est la comparaison
  // avant/apres une modification qui fait de l'outil un instrument.
  const [previousResult, setPreviousResult] = useState<TestResult | null>(null)
  const [previousLabel, setPreviousLabel] = useState<string>('')
  const [testOntology, setTestOntology] = useState<Ontology | null>(null)
  const [previousOntology, setPreviousOntology] = useState<Ontology | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  // Test comparatif : la version confrontee a celle ouverte ('' = test simple). En mode
  // comparatif (pairMode), l'emplacement « precedent » porte l'autre version, pas l'essai d'avant.
  const [compareTo, setCompareTo] = useState('')
  // Deux temps sur la page : construire une ontologie, puis la confronter a une autre.
  // On masque (sans demonter) pour garder le canevas, les resultats et les saisies en cours.
  // La vue de depart vient de l'adresse (/ontologie?vue=confronter) ; le serveur lit la meme, pas d'ecart a l'hydratation.
  const searchParams = useSearchParams()
  const [mode, setMode] = useState<'construire' | 'evaluer'>(searchParams.get('vue') === 'confronter' ? 'evaluer' : 'construire')
  const [pairMode, setPairMode] = useState(false)
  const [testStep, setTestStep] = useState('')
  // Par defaut, on confronte une version a celle dont elle derive.
  // Sauf lecture B imposee pour la version qu'on ouvre (inversion A/B, adresse) : `nextB`.
  // ponytail: si l'ouverture est refusee (modifications en attente), la demande reste et s'appliquera
  // a la prochaine ouverture de cette meme version ; elle est oubliee des qu'on en ouvre une autre.
  // Au chargement, la lecture B de l'adresse (?a=1.6&b=1.5) si elle designe une version connue.
  const nextB = useRef<{ a: string; b: string } | null>((() => {
    const b = searchParams.get('b') ?? ''
    return searchParams.get('a') === initial.version
      ? { a: initial.version, b: b !== initial.version && versions.some((v) => v.version === b) ? b : '' }
      : null
  })())
  useEffect(() => {
    const wanted = nextB.current
    if (wanted && wanted.a !== onto.version) nextB.current = null
    setCompareTo(wanted && wanted.a === onto.version ? wanted.b : onto.parent ?? '')
  }, [onto.version, onto.parent])

  // Versionnage collaboratif : auteur memorise sur le poste, message par
  // enregistrement, historique des revisions et evaluations de la version.
  const [author, setAuthor] = useState('')
  const [commitMessage, setCommitMessage] = useState('')
  const [conflict, setConflict] = useState<string | null>(null)
  const [history, setHistory] = useState<Revision[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [evaluations, setEvaluations] = useState<EvalAggregate[]>([])
  const [runs, setRuns] = useState<Array<{ revision: string; evaluated_at: string; questions?: QuestionsBlock | null }>>([])
  const [evaluating, setEvaluating] = useState(0)
  const [evalTotal, setEvalTotal] = useState(3)
  const [questions, setQuestions] = useState<ResearchQuestion[]>([])
  const [questionsRevision, setQuestionsRevision] = useState('')
  const [selectedQ, setSelectedQ] = useState<string[]>([])
  const [savingQuestions, setSavingQuestions] = useState(false)
  useEffect(() => {
    fetch('/api/ontology/questions').then((r) => r.json()).then((d) => {
      setQuestions(d.questions ?? [])
      setQuestionsRevision(d.revision ?? '')
    }).catch(() => setQuestions([]))
  }, [])
  const saveQuestions = async () => {
    setSavingQuestions(true)
    try {
      const res = await fetch('/api/ontology/questions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ questions, author }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`)
      setQuestions(d.questions); setQuestionsRevision(d.revision)
      setMessage('Jeu de questions enregistre.')
    } catch (e) { setMessage(String(e)) } finally { setSavingQuestions(false) }
  }
  /** Derniere reponse du GraphRAG a une question : test a l'ecran, sinon dernier passage enregistre. */
  const lastAnswer = (id: string): { score: QuestionScore; origine: string } | null => {
    const live = testResult?.questions?.par_question.find((p) => p.id === id)
    if (live) return { score: live, origine: 'test en cours' }
    for (const r of [...runs].reverse()) {
      const sc = r.questions?.par_question.find((p) => p.id === id)
      if (sc) return { score: sc, origine: `revision ${r.revision.slice(0, 15)}, ${r.evaluated_at.slice(0, 16).replace('T', ' ')}` }
    }
    return null
  }
  const patchQuestion = (id: string, patch: Partial<ResearchQuestion>) =>
    setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...patch } : q)))

  useEffect(() => {
    try { setAuthor(localStorage.getItem('semanticrag-author') ?? '') } catch { /* navigation privee */ }
  }, [])
  const rememberAuthor = (v: string) => {
    setAuthor(v)
    try { localStorage.setItem('semanticrag-author', v) } catch { /* idem */ }
  }
  const refreshHistory = async (version: string) => {
    setHistoryLoading(true)
    try {
      const h = await fetch(`/api/ontology/${version}/history`, { cache: 'no-store' }).then((r) => r.json())
      // Reponse d'une version quittee entre-temps : elle ecraserait l'historique de la version ouverte.
      if (versionRef.current !== version) return
      setHistory(h.revisions ?? [])
      setHistoryLoading(false)
      const ev = await fetch(`/api/ontology/${version}/evaluations`, { cache: 'no-store' }).then((r) => r.json())
      if (versionRef.current !== version) return
      setEvaluations(ev.par_revision ?? [])
      setRuns(ev.runs ?? [])
    } catch { if (versionRef.current === version) { setHistory([]); setEvaluations([]); setRuns([]) } } finally { if (versionRef.current === version) setHistoryLoading(false) }
  }
  const versionRef = useRef(onto.version)
  useEffect(() => { versionRef.current = onto.version; refreshHistory(onto.version) }, [onto.version])

  useEffect(() => {
    fetch('/api/ontology/samples').then((r) => r.json()).then((d) => {
      const docs = d.documents ?? []
      setSamples(docs)
      if (docs[0] && !sampleSlug) setSampleSlug(docs[0].slug)
    }).catch(() => setSamples([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const colors = useMemo(() => classColors(onto), [onto])
  const issues = useMemo(() => validateOntology(onto), [onto])
  const errors = issues.filter((i) => i.severity === 'erreur')
  const readOnly = onto.status === 'stable'
  const when = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
  }
  const pill = 'rounded-sm px-1.5 py-0.5 text-[11px] font-medium tracking-wide'
  const tool = 'flex h-8 items-center gap-1.5 rounded-md border border-stone-300 px-2.5 text-xs hover:bg-stone-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500'
  const field = 'h-8 min-w-0 max-w-[16rem] rounded-md border border-stone-300 bg-[var(--field)] px-2 text-xs disabled:opacity-60'
  const action = 'min-h-[36px] rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1 hover:border-stone-500 hover:bg-stone-50 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500 sm:min-h-0'
  const B = mode === 'construire' ? '' : 'hidden'
  const E = mode === 'evaluer' ? '' : 'hidden'
  // Tiroir droit : edition de la classe ou de la relation selectionnee, par-dessus le schema
  // (il ne le pousse pas : le schema ne doit pas bouger sous le curseur quand on clique une classe).
  const editWin = 'absolute inset-y-0 right-0 z-20 w-[min(24rem,100%)] overflow-y-auto border-l border-stone-300 bg-[var(--card)] p-4 shadow-xl'
  // Boutons de la barre flottante du schema.
  const float = 'flex h-8 items-center gap-1.5 rounded-md border px-2.5 shadow-sm disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500'
  const floatIdle = 'border-stone-300 bg-[var(--card)] hover:border-stone-500'
  const editHead = 'mb-3 flex items-center gap-2 border-b border-stone-200 pb-2'
  const editLabel = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500'
  // Un brouillon tout juste derive n'est pas encore dans la liste du serveur.
  const neverSaved = !versions.some((v) => v.version === onto.version) && !history.length
  const known = new Set(versions.map((v) => v.version))
  const sessionVersions = Object.values(local).map((l) => l.entry)
  if (!local[onto.version]) sessionVersions.push(entryOf(onto))
  const versionList = [
    ...sessionVersions.filter((e) => !known.has(e.version))
      .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true })),
    ...[...versions].reverse(),
  ]
  const latestVersion = versions[versions.length - 1]?.version
  // Modifications en attente d'enregistrement (meme test que l'avertissement de sortie).
  const dirty = JSON.stringify(onto) !== cleanRef.current
  // « normatif-effectif · Arthur · v1.6 » : le nom et l'auteur d'une lecture avant son numero. La lecture
  // ouverte suit la saisie en cours, les autres leur dernier libelle connu.
  const entryFor = (version: string) => local[version]?.entry ?? versions.find((v) => v.version === version)
  const titleOf = (version: string) => version === onto.version
    ? lectureTitle(version, onto.label, onto.author ?? entryFor(version)?.author)
    : lectureTitle(version, entryFor(version)?.label, entryFor(version)?.author)
  const statusLabel = (status: string) => (status === 'stable' ? 'publiée' : 'brouillon')
  const shownRevision = viewing?.revision ?? onto.revision

  const selectedClass = onto.classes.find((c) => c.name === selected) ?? null
  const selectedRel = onto.relations.find((r) => r.name === selectedRelation) ?? null

  // --- mutations ----------------------------------------------------------
  const mutate = useCallback(
    (fn: (draft: Ontology) => void) => {
      if (readOnly) {
        setMessage(
          `La lecture v${onto.version} est publiée. Dérivez-en une nouvelle pour la modifier.`,
        )
        return
      }
      setOnto((prev) => {
        const draft = structuredClone(prev)
        fn(draft)
        return draft
      })
    },
    [readOnly, onto.version],
  )

  const addClass = () => {
    const base = 'NouvelleClasse'
    let name = base
    let i = 1
    while (onto.classes.some((c) => c.name === name)) name = `${base}${++i}`
    mutate((d) => {
      d.classes.push({ name, description: '', properties: [], x: WIDTH / 2, y: HEIGHT / 2 })
    })
    setSelected(name)
  }

  const renameClass = (from: string, to: string) => {
    const clean = to.trim()
    if (!clean || onto.classes.some((c) => c.name === clean && c.name !== from)) return
    mutate((d) => {
      const c = d.classes.find((c) => c.name === from)
      if (c) c.name = clean
      // Le renommage doit suivre dans les relations, sinon elles pointent
      // vers une classe qui n'existe plus.
      for (const r of d.relations) {
        r.domain = r.domain.map((x) => (x === from ? clean : x))
        r.range = r.range.map((x) => (x === from ? clean : x))
      }
    })
    setSelected(clean)
  }

  const deleteClass = (name: string) => {
    mutate((d) => {
      d.classes = d.classes.filter((c) => c.name !== name)
      // Une relation privee de domaine ou de codomaine n'a plus de sens.
      d.relations = d.relations.filter(
        (r) => !r.domain.includes(name) && !r.range.includes(name),
      )
    })
    setSelected(null)
  }

  const addRelation = (from: string, to: string) => {
    const base = 'nouvelle_relation'
    let name = base
    let i = 1
    while (onto.relations.some((r) => r.name === name)) name = `${base}_${++i}`
    mutate((d) => {
      d.relations.push({ name, domain: [from], range: [to], properties: [] })
    })
    setSelectedRelation(name)
    setSelected(null)
  }

  /** Un nom de predicat devient un label Neo4j : ASCII, sans accents, blancs -> _. */
  const predicateName = (raw: string) =>
    raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, '_')

  const renameRelation = (from: string, to: string) => {
    const clean = predicateName(to)
    if (!clean || onto.relations.some((r) => r.name === clean && r.name !== from)) return
    mutate((d) => {
      const r = d.relations.find((r) => r.name === from)
      if (r) r.name = clean
    })
    setSelectedRelation(clean)
  }

  const deleteRelation = (name: string) => {
    mutate((d) => { d.relations = d.relations.filter((r) => r.name !== name) })
    setSelectedRelation(null)
  }

  const addProperty = (className: string) => {
    mutate((d) => {
      const c = d.classes.find((c) => c.name === className)
      if (c) c.properties.push({ name: 'nouvelle_propriete', type: 'texte', source: 'extraction' })
    })
  }

  const updateProperty = (className: string, i: number, patch: Partial<OntologyProperty>) =>
    mutate((d) => {
      const c = d.classes.find((c) => c.name === className)
      if (c) c.properties[i] = { ...c.properties[i], ...patch }
    })

  const updateRelation = (name: string, patch: Partial<OntologyRelation>) =>
    mutate((d) => {
      const r = d.relations.find((r) => r.name === name)
      if (r) Object.assign(r, patch)
    })

  /** Ajoute ou retire une classe du domaine ou du codomaine d'une relation. */
  const toggleRelationClass = (name: string, slot: 'domain' | 'range', cls: string) =>
    mutate((d) => {
      const r = d.relations.find((r) => r.name === name)
      if (!r) return
      const current = r[slot] ?? []
      r[slot] = current.includes(cls) ? current.filter((x) => x !== cls) : [...current, cls]
    })

  // Suppr ou Retour arriere : retire la classe ou la relation selectionnee dans le canevas.
  // Sans effet pendant une saisie, en lecture seule ou hors de l'onglet « Construire ».
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveOpen(false)
      if (e.key === 'Escape' && !linkState.current.pickSource && !linkState.current.linkFrom) {
        setSelected(null); setSelectedRelation(null)
        return
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const el = document.activeElement
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return
      if (readOnly || mode !== 'construire') return
      if (selected) {
        const n = onto.relations.filter((r) => r.domain.includes(selected) || r.range.includes(selected)).length
        // Une classe emporte ses relations : on demande avant d'en perdre plusieurs d'un coup.
        if (n && !window.confirm(`Supprimer la classe « ${selected} » et ses ${n} relation(s) ?`)) return
        e.preventDefault()
        deleteClass(selected)
      } else if (selectedRelation) {
        e.preventDefault()
        deleteRelation(selectedRelation)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, selectedRelation, readOnly, mode, onto])

  const addRelationProperty = (name: string) =>
    mutate((d) => {
      const r = d.relations.find((r) => r.name === name)
      if (!r) return
      r.properties = [...(r.properties ?? []), { name: 'nouvelle_propriete', type: 'texte', statut: 'a_instruire' }]
    })

  const updateRelationProperty = (name: string, i: number, patch: Partial<OntologyProperty>) =>
    mutate((d) => {
      const r = d.relations.find((r) => r.name === name)
      if (r?.properties) r.properties[i] = { ...r.properties[i], ...patch }
    })

  const removeRelationProperty = (name: string, i: number) =>
    mutate((d) => {
      const r = d.relations.find((r) => r.name === name)
      if (r?.properties) r.properties.splice(i, 1)
    })

  // --- test sur un extrait ------------------------------------------------
  // `hints` : corrections saisies sous le graphe extrait, renvoyées au modèle pour le même extrait
  const callTest = async (ontology: Ontology, hints?: string): Promise<TestResult> => {
    const res = await fetch('/api/ontology/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ontology, document: sampleSlug, max_chunks: maxChunks, questions: selectedQ.length ? selectedQ : undefined, hints: hints || undefined }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
    return data
  }
  const forgetPrevious = () => { setPreviousResult(null); setPreviousOntology(null); setPreviousLabel(''); setPairMode(false) }

  const runTest = async (hints?: string) => {
    if (!sampleSlug) return
    // Des corrections portent sur l'extraction de la version ouverte : elles ne relancent qu'elle.
    const versus = hints ? '' : compareTo
    setTesting(true)
    setTestError(null)
    setTestResult(null)
    try {
      if (versus) {
        const other = local[versus]?.draft ?? await onLoadVersion(versus)
        setPreviousResult(null); setPreviousOntology(null)
        setPreviousLabel(lectureTitle(other.version, other.label, other.author)); setPairMode(true)
        // L'une apres l'autre, jamais en parallele : quota Albert.
        setTestStep(`1/2, v${onto.version}`)
        setTestResult(await callTest(onto)); setTestOntology(structuredClone(onto))
        setTestStep(`2/2, v${other.version}`)
        // Si celle-ci echoue, la premiere reste affichee.
        setPreviousResult(await callTest(other)); setPreviousOntology(other)
        return
      }
      setTestStep('')
      // On envoie l'ontologie telle qu'elle est a l'ecran, enregistree ou non :
      // c'est precisement l'interet, juger un brouillon avant de le figer.
      const data = await callTest(onto, hints)
      if (pairMode && !hints) forgetPrevious()
      else if (testResult && !pairMode) {
        setPreviousResult(testResult)
        setPreviousOntology(testOntology)
        setPreviousLabel(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }))
      }
      setTestResult(data)
      setTestOntology(structuredClone(onto))
    } catch (e) {
      setTestError(e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  // --- persistance --------------------------------------------------------
  // `note` : message de revision impose par l'appelant (ex. renommage valide par Entree).
  const save = async (status: Ontology['status'], note?: string) => {
    const revisionMessage = note ?? commitMessage
    if (status === 'stable' && errors.length) {
      setMessage('Corrigez les erreurs du schéma avant de publier cette lecture.')
      return
    }
    setSaving(true)
    setMessage(null)
    // Les positions du canvas sont memorisees : un schema qui se reorganise a
    // chaque ouverture n'est pas reconnaissable d'une seance a l'autre.
    const sim = simRef.current?.nodes() ?? []
    const payload: Ontology = {
      ...onto,
      status,
      classes: onto.classes.map((c) => {
        const n = sim.find((s) => s.name === c.name)
        return n ? { ...c, x: Math.round(n.x ?? 0), y: Math.round(n.y ?? 0) } : c
      }),
    }
    try {
      setConflict(null)
      const res = await fetch('/api/ontology', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, author, message: revisionMessage, base_revision: onto.revision ?? null }),
      })
      const data = await res.json()
      if (res.status === 409) {
        setConflict(data.error ?? 'conflit')
        throw new Error(data.error)
      }
      if (!res.ok) throw new Error(data.error ?? 'echec de l\'enregistrement')
      show({ ...payload, revision: data.revision, author, message: revisionMessage, saved_at: new Date().toISOString() })
      // Desormais sur le serveur : on la garde dans la liste, mais on la rouvrira depuis l'API.
      setLocal((l) => ({ ...l, [payload.version]: { entry: entryOf(payload) } }))
      setViewing(null)
      setCommitMessage('')
      refreshHistory(payload.version)
      setMessage(
        status === 'stable'
          ? `Lecture v${payload.version} publiée.`
          : `Brouillon ${payload.version} enregistre.`,
      )
    } catch (e) {
      setMessage(String(e instanceof Error ? e.message : e))
    } finally {
      setSaving(false)
    }
  }

  /**
   * Faut-il quitter l'affichage courant alors que des modifications ne sont pas enregistrees ?
   * Appelee avant d'ouvrir une version, de restaurer un enregistrement ou de deriver.
   */
  const confirmLeave = (): boolean => {
    const dirty = JSON.stringify(onto) !== cleanRef.current
    return !dirty || window.confirm('Vous avez des modifications non enregistrees. Elles seront perdues. Continuer ?')
  }

  const openVersion = async (version: string) => {
    // Un brouillon jamais enregistre est mis de cote tel quel, modifications comprises.
    if (local[onto.version]?.draft) setLocal((l) => ({ ...l, [onto.version]: { entry: entryOf(onto), draft: onto } }))
    else if (!confirmLeave()) return
    // Le serveur peut mettre plusieurs secondes a repondre : sans retour visible,
    // le clic semble perdu et l'on reclique.
    setLoadingVersion(version)
    try {
      const next = local[version]?.draft ?? await onLoadVersion(version)
      // L'historique affiche appartient a l'ancienne version tant que le nouveau n'est pas charge.
      if (next.version !== onto.version) setHistory([])
      show(next)
      setViewing(null)
      setCompareWith(null)
      setMessage(null)
    } catch (e) {
      setMessage(String(e instanceof Error ? e.message : e))
    } finally {
      setLoadingVersion(null)
    }
  }

  // --- adresse ------------------------------------------------------------
  // Vue, version ouverte et lecture B dans l'adresse : /ontologie?vue=confronter&a=1.6&b=1.5.
  // history.pushState / replaceState (que le routeur de Next prend en charge) et non router.replace :
  // la page est rendue a la demande, router.replace relancerait son rendu serveur a chaque changement.
  useEffect(() => {
    const sp = new URLSearchParams()
    if (mode === 'evaluer') sp.set('vue', 'confronter')
    sp.set('a', onto.version)
    if (compareTo) sp.set('b', compareTo)
    const qs = `?${sp}`
    // Differe d'un tour : au montage, le routeur de Next n'a pas encore branche history (ses effets
    // passent apres ceux de ses enfants), et l'ecriture directe laisserait une entree sans son etat.
    const t = setTimeout(() => {
      if (qs === window.location.search) return
      // Changer de vue ajoute une entree d'historique (Retour ramene a la vue precedente) ; le reste la remplace.
      const sameView = (new URLSearchParams(window.location.search).get('vue') === 'confronter') === (mode === 'evaluer')
      window.history[sameView ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${qs}`)
    })
    return () => clearTimeout(t)
  }, [mode, onto.version, compareTo])
  // Retour / Avance du navigateur : l'adresse fait foi, l'etat la suit (l'effet ci-dessus ne reecrit
  // rien puisque l'adresse est deja la bonne). L'ecouteur est pose une seule fois et lit le dernier
  // rendu par une ref : reabonne a chaque rendu, il manquait l'evenement, React rendant (pour le
  // routeur) entre deux ecouteurs de popstate.
  const onPop = useRef(() => {})
  onPop.current = () => {
    const sp = new URLSearchParams(window.location.search)
    setMode(sp.get('vue') === 'confronter' ? 'evaluer' : 'construire')
    const a = sp.get('a')
    const b = sp.get('b') ?? ''
    if (a === onto.version) setCompareTo(b)
    else if (a && versionList.some((v) => v.version === a)) { nextB.current = { a, b }; openVersion(a) }
  }
  useEffect(() => {
    const listener = () => onPop.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

  const restoreRevision = async (rev: Revision) => {
    if (!confirmLeave()) return
    const res = await fetch(`/api/ontology/${rev.version}/history/${rev.revision}`)
    if (!res.ok) { setMessage(`Enregistrement ${rev.revision} illisible (HTTP ${res.status}).`); return }
    const raw: Ontology = await res.json()
    // L'enregistrement restaure devient le brouillon de travail ; on garde la tete
    // courante comme base pour que le prochain enregistrement soit controle.
    const head = history[0]?.revision ?? onto.revision
    show({ ...raw, status: 'brouillon', revision: head })
    setViewing(rev.revision === head ? null : rev)
    setMessage(null)
  }
  const compareRevision = async (rev: Revision) => {
    setCompareWith(await fetch(`/api/ontology/${rev.version}/history/${rev.revision}`).then((r) => r.json()))
  }

  /** Evalue la revision enregistree : N passages, resultats agreges cote serveur. */
  const evaluate = async (n = 3) => {
    if (!onto.revision || !sampleSlug) return
    setEvaluating(1)
    setEvalTotal(n)
    let failed = 0
    const countPassages = async () => {
      const ev = await fetch(`/api/ontology/${onto.version}/evaluations`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
      return (ev?.par_revision as EvalAggregate[] | undefined)?.find((a) => a.revision === onto.revision)?.passages ?? 0
    }
    const before = await countPassages()
    let seen = before
    try {
      for (let i = 0; i < n; i++) {
        setEvaluating(i + 1)
        const res = await fetch('/api/ontology/test', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ontology: onto, document: sampleSlug, max_chunks: maxChunks, record: true, questions: selectedQ.length ? selectedQ : undefined }),
        })
        if (!res.ok) {
          failed++
          // Le proxy expire a 5 min mais le serveur continue : attendre qu'il enregistre ce
          // passage (4 min au plus) avant le suivant, sinon deux passages se chevauchent et l'un se perd.
          for (let t = 0; t < 24 && (await countPassages()) <= seen; t++) await new Promise((r) => setTimeout(r, 10_000))
        }
        seen = await countPassages()
        // La ligne de la revision apparait des le premier passage.
        await refreshHistory(onto.version)
      }
      // Verite du serveur : un appel peut depasser le delai du proxy (5 min) et
      // pourtant aboutir ; seul le compte de passages enregistres fait foi.
      const added = (await countPassages()) - before
      const lost = n - added
      setMessage(
        `Serie terminee : ${added} passage(s) enregistre(s) sur ${n}` +
        (lost > 0 ? ` — ${lost} perdu(s) (delai ou modele).` : failed ? ` (le proxy a expire ${failed} fois, mais le serveur a termine).` : '.'))
    } finally { setEvaluating(0) }
  }

  const derive = () => {
    if (!confirmLeave()) return
    const draft = deriveDraft(onto, versionList.map((v) => v.version))
    setLocal((l) => ({ ...l, [draft.version]: { entry: entryOf(draft), draft } }))
    setHistory([])
    show(draft)
    setViewing(null)
    setCompareWith(null)
    setMessage(`Brouillon ${draft.version} derive de la v${onto.version}.`)
  }

  const compare = async (version: string) => {
    if (!version) { setCompareWith(null); return }
    try {
      setCompareWith(await onLoadVersion(version))
    } catch (e) {
      setMessage(String(e))
    }
  }

  const diff = useMemo(
    () => (compareWith ? diffOntologies(compareWith, onto) : null),
    [compareWith, onto],
  )

  // Ce que les deux lectures partagent ou non, par noms identiques (pas d'appariement approximatif).
  const cmp = useMemo(() => {
    if (!compareWith) return null
    const split = (a: string[], b: string[]) => ({
      onlyA: a.filter((x) => !b.includes(x)), both: a.filter((x) => b.includes(x)), onlyB: b.filter((x) => !a.includes(x)),
    })
    return {
      classes: split(onto.classes.map((c) => c.name), compareWith.classes.map((c) => c.name)),
      relations: split(onto.relations.map((r) => r.name), compareWith.relations.map((r) => r.name)),
    }
  }, [compareWith, onto])

  // --- rendu d3 -----------------------------------------------------------
  // Ce que le schema montre : classes, nombre de proprietes, relations. Un nom d'ontologie ou
  // une description qui change ne doit pas le redessiner (les classes bougeaient a chaque frappe).
  const shape = useMemo(() => JSON.stringify([
    onto.version,
    onto.classes.map((c) => [c.name, c.properties.length]),
    onto.relations.map((r) => [r.name, r.domain, r.range]),
  ]), [onto])

  useEffect(() => {
    if (!svgRef.current) return
    const svg = d3.select(svgRef.current)
    svg.selectAll('*').remove()

    // Positions du dessin précédent d'abord : sélectionner une classe ne réorganise pas le schéma.
    const previous = new Map((simRef.current?.nodes() ?? []).map((n) => [n.name, n]))
    // Schema deja dispose : la simulation repart doucement au lieu de tout rebrasser.
    const settled = onto.classes.length > 0 && onto.classes.every((c) => previous.has(c.name))
    const allNodes: SimClass[] = onto.classes.map((c) => ({
      ...c,
      x: previous.get(c.name)?.x ?? c.x ?? WIDTH / 2 + (Math.random() - 0.5) * 200,
      y: previous.get(c.name)?.y ?? c.y ?? HEIGHT / 2 + (Math.random() - 0.5) * 200,
      fx: previous.get(c.name)?.fx,
      fy: previous.get(c.name)?.fy,
    }))
    const byName = new Map(allNodes.map((n) => [n.name, n]))

    // Plusieurs relations peuvent joindre le meme couple de classes : on les
    // courbe differemment pour qu'elles restent toutes lisibles.
    const pairCount = new Map<string, number>()
    const drawn = new Set<string>()
    const links: SimLink[] = []
    for (const r of onto.relations) {
      for (const s of r.domain) {
        for (const t of r.range) {
          if (!byName.has(s) || (!byName.has(t) && t !== THESAURUS_CLASS)) continue
          if (t === THESAURUS_CLASS) continue
          // Une relation bidirectionnelle declare le meme couple dans les
          // deux sens : on ne trace qu'un trait, sinon le libelle se superpose.
          const seenKey = `${r.name}~${[s, t].sort().join('~')}`
          if (drawn.has(seenKey)) continue
          drawn.add(seenKey)
          const key = [s, t].sort().join('~')
          const rank = pairCount.get(key) ?? 0
          pairCount.set(key, rank + 1)
          links.push({ source: s, target: t, relation: r, rank })
        }
      }
    }

    // Classes sans relation (hors thésaurus) : masquables, elles écartent le reste du schéma.
    const linked = new Set(links.flatMap((l) => [l.source as string, l.target as string]))
    const nodes = hideOrphans ? allNodes.filter((n) => linked.has(n.name)) : allNodes

    const defs = svg.append('defs')
    defs.append('marker')
      .attr('id', 'arrow').attr('viewBox', '0 -5 10 10').attr('refX', 9)
      .attr('refY', 0).attr('markerWidth', 7).attr('markerHeight', 7)
      .attr('orient', 'auto')
      .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', '#a8a29e')

    const g = svg.append('g')
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 2.5])
      .filter((e: Event) => e.type !== 'wheel' || (e as WheelEvent).ctrlKey || (e as WheelEvent).metaKey)
      // Le pincement du trackpad arrive en ctrl+molette : sans le facteur ×10 par défaut de d3, il reste doux.
      .wheelDelta((e: WheelEvent) => -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002))
      .on('zoom', (e) => { g.attr('transform', e.transform); zoomTransformRef.current = e.transform })
    svg.call(zoom as never)
    if (zoomTransformRef.current) svg.call(zoom.transform as never, zoomTransformRef.current)

    // Cadre tout le schéma dans la vue.
    fitRef.current = () => {
      const box = g.node()?.getBBox()
      if (!box || !box.width || !box.height) return
      const k = Math.min(2.5, 0.9 * Math.min(WIDTH / box.width, HEIGHT / box.height))
      const t = d3.zoomIdentity.translate(WIDTH / 2, HEIGHT / 2).scale(k)
        .translate(-(box.x + box.width / 2), -(box.y + box.height / 2))
      svg.transition().duration(500).call(zoom.transform as never, t)
    }

    const linkG = g.append('g')
    const linkPath = linkG.selectAll('path').data(links).join('path').attr('class', 'rel')
      .attr('fill', 'none')
      .style('stroke', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : '#a8a29e'))
      .attr('stroke-width', (d) => (d.relation.name === selectedRelation ? 2.5 : 1.4))
      .attr('marker-end', 'url(#arrow)')
      .style('cursor', 'pointer')
      .on('click', (_e, d) => { setSelectedRelation(d.relation.name); setSelected(null) })

    const linkLabel = linkG.selectAll('text').data(links).join('text').attr('class', 'rellabel')
      .text((d) => d.relation.name)
      .attr('font-size', 10).style('fill', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : 'rgb(var(--stone-600))'))
      .attr('font-weight', (d) => (d.relation.name === selectedRelation ? 600 : 400))
      // Halo de la couleur du fond : le libelle reste lisible sur son trait.
      .attr('paint-order', 'stroke').style('stroke', 'var(--card)').attr('stroke-width', 4)
      .attr('text-anchor', 'middle').style('pointer-events', 'none')

    const nodeG = g.append('g').selectAll('g').data(nodes).join('g').attr('class', 'cls')
      .style('cursor', 'grab')
      .call(
        d3.drag<SVGGElement, SimClass>()
          .on('start', (e, d) => {
            if (!e.active) simRef.current?.alphaTarget(0.25).restart()
            d.fx = d.x; d.fy = d.y
          })
          .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y })
          .on('end', (e, d) => {
            if (!e.active) simRef.current?.alphaTarget(0)
            // On garde la classe la ou elle a ete deposee.
            d.fx = e.x; d.fy = e.y
          }) as never,
      )
      .on('click', (_e, d) => {
        const { pickSource: picking, linkFrom: from } = linkState.current
        if (picking) {
          setPickSource(false)
          setLinkFrom(d.name)
        } else if (from && from !== d.name) {
          addRelation(from, d.name)
          setLinkFrom(null)
        } else {
          setSelected(d.name)
          setSelectedRelation(null)
        }
      })

    nodeG.append('circle')
      .attr('r', R)
      .attr('fill', (d) => colors[d.name] ?? '#d6d3d1')
      .style('stroke', (d) =>
        d.name === selected ? 'rgb(var(--stone-900))' : d.name === linkFrom ? '#f59e0b' : 'var(--card)')
      .attr('stroke-width', (d) => (d.name === selected || d.name === linkFrom ? 4 : 2))
      .attr('opacity', 0.9)

    nodeG.append('text')
      .text((d) => d.name)
      .attr('text-anchor', 'middle').attr('dy', 4)
      .attr('font-size', 12).attr('font-weight', 600).attr('fill', '#1c1917')
      .style('pointer-events', 'none')

    nodeG.append('text')
      .text((d) => (d.properties.length ? `${d.properties.length} prop.` : ''))
      .attr('text-anchor', 'middle').attr('dy', 20)
      .attr('font-size', 9).attr('fill', '#44403c')
      .style('pointer-events', 'none')

    const sim = d3.forceSimulation<SimClass>(nodes).alpha(settled ? 0.05 : 1)
      .force('link', d3.forceLink<SimClass, SimLink>(links).id((d) => d.name).distance(210))
      .force('charge', d3.forceManyBody().strength(-900))
      .force('center', d3.forceCenter(WIDTH / 2, HEIGHT / 2))
      // forceCenter ne retient que le barycentre : sans ce rappel, une classe isolée part hors champ.
      .force('x', d3.forceX(WIDTH / 2).strength(0.05))
      .force('y', d3.forceY(HEIGHT / 2).strength(0.05))
      // Principe #4 : garder de l'espace entre les noeuds pour voir les relations.
      .force('collide', d3.forceCollide(R * 2))
      .on('tick', () => {
        const curve = (d: SimLink) => {
          const a = d.source as SimClass, b = d.target as SimClass
          return relationCurve({ x: a.x ?? 0, y: a.y ?? 0, name: a.name }, { x: b.x ?? 0, y: b.y ?? 0, name: b.name }, d.rank, R)
        }
        linkPath.attr('d', (d) => curve(d).d)
        linkLabel.attr('x', (d) => curve(d).lx).attr('y', (d) => curve(d).ly)
        nodeG.attr('transform', (d) => `translate(${d.x},${d.y})`)
      })

    // Premier dessin (ou après un changement de version) : on cadre une fois la disposition posée.
    if (!zoomTransformRef.current) sim.on('end', () => { if (!zoomTransformRef.current) fitRef.current() })

    simRef.current = sim
    return () => { sim.stop() }
    // La selection et le mode « relation » ne sont pas des dependances : les reconstruire ici
    // relancait la simulation, et les classes bougeaient sous le curseur a chaque clic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, hideOrphans])

  // Selection et mode « relation » : on ne retouche que les styles du schema deja dessine.
  useEffect(() => {
    if (!svgRef.current) return
    const svg = d3.select(svgRef.current)
    const absent = new Set(cmp?.classes.onlyA ?? [])
    svg.selectAll<SVGGElement, SimClass>('g.cls')
      .style('cursor', pickSource || linkFrom ? 'crosshair' : 'grab')
      .select('circle')
      // style et non attr : le dessin initial pose le contour en style, qui l'emporte sur l'attribut.
      .style('stroke', (d) => (d.name === selected ? 'rgb(var(--stone-900))' : d.name === linkFrom ? '#f59e0b' : absent.has(d.name) ? 'rgb(var(--stone-600))' : 'var(--card)'))
      // Comparaison en cours : contour pointille sur les classes que la lecture B n'a pas.
      .attr('stroke-dasharray', (d) => (absent.has(d.name) && d.name !== selected && d.name !== linkFrom ? '5 4' : null))
      .attr('stroke-width', (d) => (d.name === selected || d.name === linkFrom ? 4 : 2))
    svg.selectAll<SVGPathElement, SimLink>('path.rel')
      .style('stroke', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : '#a8a29e'))
      .attr('stroke-width', (d) => (d.relation.name === selectedRelation ? 2.5 : 1.4))
    svg.selectAll<SVGTextElement, SimLink>('text.rellabel')
      .style('fill', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : 'rgb(var(--stone-600))'))
      .attr('font-weight', (d) => (d.relation.name === selectedRelation ? 600 : 400))
  }, [selected, selectedRelation, linkFrom, pickSource, shape, hideOrphans, cmp])

  // --- interface ----------------------------------------------------------
  // La source de l'ontologie, autrefois sous le titre de la page, ouvre la visite.
  const tourSteps = onto.source
    ? [{ ...ONTOLOGY_TOUR[0], text: `${ONTOLOGY_TOUR[0].text} Source : ${onto.source}` }, ...ONTOLOGY_TOUR.slice(1)]
    : ONTOLOGY_TOUR
  return (
    <div suppressHydrationWarning className={`${theme === 'light' ? 'theme-light' : 'theme-dark'} flex h-screen flex-col overflow-hidden bg-[var(--paper)] font-sans text-stone-900`}>
    {/* Theme clair memorise : la classe est posee des l'analyse du HTML, avant l'hydratation, pour ne pas
        passer par le sombre. L'etat React suit dans l'effet de montage (d'ou suppressHydrationWarning). */}
    <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('srag-theme')==='light'){var e=document.currentScript.parentElement;e.classList.remove('theme-dark');e.classList.add('theme-light')}}catch(e){}" }} />
    {/* En-tete : memes conteneur, logo, titre et sous-titre que l'explorateur (meme hauteur). */}
    <header className="relative z-30 shrink-0 border-b border-stone-300 p-4 md:p-5">
      <div className="mx-auto flex max-w-7xl items-center gap-3 md:gap-4">
        <AppBrand title="SemanticRag" subtitle="Chaque chercheur construit sa lecture du corpus, puis les lectures se confrontent."
          titleClassName="text-stone-900" subtitleClassName="text-stone-500 hidden md:block"
          logoColor={theme === 'light' ? 'rgb(var(--stone-800))' : '#E8D5B7'} />
        <div className="ml-auto hidden flex-shrink-0 md:block">
          <GuidedTour id="ontologie" steps={tourSteps} className="border-stone-300 text-stone-700 hover:bg-stone-100" />
        </div>
        <button type="button" onClick={toggleTheme} className={`${tool} flex-shrink-0`} data-tour="theme"
          aria-label={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
          title={theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            {theme === 'dark'
              ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
              : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
          </svg>
        </button>
        <div className={`relative flex flex-shrink-0 items-center gap-2 ${B}`} data-tour="enregistrer">
          <button type="button" onClick={() => { setSaveOpen((o) => publishing || !o); setPublishing(false) }} disabled={readOnly || saving}
            aria-label="Enregistrer le brouillon" aria-expanded={saveOpen && !publishing}
            title={readOnly ? 'Lecture publiée : dérivez-la pour la modifier' : dirty ? 'Enregistrer les modifications du brouillon' : 'Enregistrer le brouillon (aucune modification en attente)'}
            className={`${tool} relative`}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
              <path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M8 3v6h7V3" /><rect x="7" y="13" width="10" height="8" />
            </svg>
            {dirty && !readOnly && <span aria-hidden className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500" />}
          </button>
          <button type="button" onClick={() => { setSaveOpen((o) => !publishing || !o); setPublishing(true) }}
            disabled={readOnly || saving || !!errors.length} aria-expanded={saveOpen && publishing}
            title={readOnly ? 'Lecture déjà publiée' : errors.length ? 'Corrigez les erreurs du schéma avant de publier' : 'Publier cette lecture : elle sera figée et les autres chercheurs pourront la confronter à la leur'}
            className="flex h-8 items-center rounded-md bg-stone-900 px-4 text-sm font-semibold text-[var(--on-ink)] hover:bg-stone-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500">
            Publier
          </button>
          {saveOpen && (
            <form role="dialog" aria-label={publishing ? 'Publier cette lecture' : 'Enregistrer ce brouillon'}
              onSubmit={(e) => { e.preventDefault(); if (!commitMessage.trim()) return; setSaveOpen(false); save(publishing ? 'stable' : 'brouillon') }}
              className="absolute right-0 top-full z-30 mt-2 w-80 border border-stone-400 border-t-4 border-t-stone-900 bg-[var(--card)] p-4 text-sm shadow-xl">
              {publishing && (
                <p className="mb-3 text-stone-700">
                  Publier fige cette lecture : elle ne pourra plus être modifiée, seulement dérivée. Les autres chercheurs pourront la confronter à la leur.
                </p>
              )}
              <label className={editLabel} htmlFor="save-message">Pourquoi cette révision ?</label>
              <textarea id="save-message" autoFocus required rows={3} value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)} placeholder="Ce qui change, et pourquoi"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }}
                className="mb-3 w-full rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1" />
              <label className={editLabel} htmlFor="save-author">Votre nom</label>
              <input id="save-author" value={author} onChange={(e) => rememberAuthor(e.target.value)} placeholder="mémorisé sur ce poste"
                className="mb-3 w-full rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1" />
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" disabled={!commitMessage.trim() || (publishing && !!errors.length)}
                  className="rounded-sm bg-stone-900 px-3 py-1.5 text-[var(--on-ink)] hover:bg-stone-700 disabled:opacity-40">{publishing ? 'Publier' : 'Enregistrer'}</button>
                <button type="button" onClick={() => setSaveOpen(false)} className="ml-auto underline">annuler</button>
              </div>
            </form>
          )}
        </div>
        <AppNav current={mode} onNavigate={setMode} />
      </div>
    </header>

    {/* Barre secondaire : la lecture ouverte (nom, auteur, version, statut), et en vue Confronter les lectures A et B. */}
    <div className="relative z-20 shrink-0 border-b border-stone-300 bg-stone-100 px-4 py-2">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-tour="version">
        <span className={`text-xs font-semibold ${E}`}>A :</span>
        <input aria-label="Nom de ma lecture" placeholder={readOnly ? 'sans nom' : 'nommer ma lecture'}
          title={readOnly ? 'Lecture publiée : son nom ne peut plus changer' : 'Nom de la lecture, affiché partout avant son auteur et son numéro. Entrée pour l’enregistrer.'}
          className={`min-w-0 border-b border-dashed border-stone-400 bg-transparent font-semibold text-stone-900 placeholder:font-normal placeholder:italic placeholder:text-amber-700 focus:border-solid focus:border-stone-900 focus:outline-none disabled:border-transparent ${B}`}
          size={Math.max(18, ontologyName(onto).length + 1)} disabled={readOnly} value={ontologyName(onto)}
          onChange={(e) => mutate((d) => { d.label = e.target.value || defaultLabel(d.version) })}
          // Entree enregistre le nom tout de suite, avec un message de revision automatique.
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || saving || !dirty) return
            e.currentTarget.blur()
            const name = ontologyName(onto).trim()
            save('brouillon', commitMessage.trim() || (name ? `Nom de l’ontologie : « ${name} »` : 'Nom de l’ontologie retiré'))
          }} />
        <select aria-label="Lecture ouverte" title={onto.source || undefined} className={`${field} ${mode === 'construire' ? 'w-40' : 'w-64'}`} value={onto.version}
          onChange={(e) => openVersion(e.target.value)} disabled={testing || !!loadingVersion}>
          {versionList.map((v) => (
            <option key={v.version} value={v.version}>
              {v.version === onto.version && mode === 'construire'
                ? [(onto.author ?? v.author)?.trim(), `v${v.version}`].filter(Boolean).join(' · ')
                : `${titleOf(v.version)} (${statusLabel(v.status)})`}
            </option>
          ))}
        </select>
        <span className={`${pill} ${readOnly ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
          {readOnly ? 'publiée' : 'brouillon'}
        </span>
        {onto.parent && <span className={`text-xs italic text-stone-500 ${B}`}>dérivée de v{onto.parent}</span>}
        <button type="button" onClick={derive} className={`${tool} bg-[var(--field)] ${B}`} title="Créer ma lecture à partir de celle-ci">
          <span aria-hidden>⑂</span>Dériver
        </button>
        <button type="button" className={`${tool} bg-[var(--field)] ${E}`} aria-label="Inverser les lectures A et B" title="Inverser A et B"
          disabled={!compareTo || testing || !!loadingVersion}
          onClick={() => { nextB.current = { a: compareTo, b: onto.version }; openVersion(compareTo) }}>⇄</button>
        <span className={`text-xs font-semibold ${E}`}>B :</span>
        <select aria-label="Lecture B" className={`${field} w-64 ${E}`} value={compareTo}
          onChange={(e) => setCompareTo(e.target.value)} disabled={testing}>
          <option value="">aucune (une seule lecture)</option>
          {versionList.filter((v) => v.version !== onto.version).map((v) => (
            <option key={v.version} value={v.version}>{titleOf(v.version)}{v.version === onto.parent ? ' (parente)' : ''}</option>
          ))}
        </select>
        {loadingVersion && (
          <span role="status" className="animate-pulse text-xs text-stone-500">ouverture de v{loadingVersion}…</span>
        )}
      </div>
    </div>

    {/* Messages : rien en temps normal, un bandeau quand l'etat affiche sort de l'ordinaire. */}
    {(conflict || message || viewing || neverSaved) && (
      <div className="shrink-0 space-y-1 border-b border-stone-300 px-4 py-1.5 text-sm">
        {conflict && (
          <p className="rounded bg-red-50 px-3 py-1.5 text-red-800">
            {conflict}.{' '}
            <button className="underline" onClick={() => location.reload()}>Recharger la derniere revision</button>
            {' '}— vos modifications locales seront perdues ; notez-les avant.
          </p>
        )}
        {message && (
          <p role="status" className="flex items-start gap-2 rounded bg-stone-100 px-3 py-1.5 text-stone-700">
            <span className="flex-1">{message}</span>
            <button type="button" onClick={() => setMessage(null)} aria-label="Fermer le message" className="text-stone-500 hover:text-stone-900">✕</button>
          </p>
        )}
        {(viewing || neverSaved) && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">
            <p className="flex-1">
              Vous regardez : <strong>{titleOf(onto.version)}</strong>,{' '}
              {viewing ? (
                <>
                  enregistrement de {viewing.author || 'anonyme'} du {when(viewing.saved_at)}, <strong>pas le dernier</strong>.
                  Non enregistre : cliquez Enregistrer pour en faire le dernier.
                </>
              ) : (
                <>brouillon{onto.parent ? ` derive de v${onto.parent}` : ''}, pas encore enregistre.</>
              )}
            </p>
            {viewing && (
              <button type="button" className={`${action} border-amber-300 text-xs text-stone-900 hover:bg-amber-100`} onClick={() => openVersion(onto.version)}>
                Revenir au dernier
              </button>
            )}
          </div>
        )}
      </div>
    )}
    <div className="relative flex min-h-0 flex-1">
      {/* Tiroir gauche, replie par defaut : un bouton sur le bord l'ouvre. */}
      <button type="button" onClick={() => setLeftOpen((o) => !o)} aria-expanded={leftOpen} aria-controls="tiroir-gauche" data-tour={mode === 'construire' ? 'versions' : 'reglages'}
        className={`w-8 shrink-0 border-r border-stone-300 text-xs tracking-wide hover:bg-stone-100 hover:text-stone-900 ${leftOpen ? 'bg-stone-100 text-stone-900' : 'text-stone-700'}`}>
        <span className="rotate-180 font-medium [writing-mode:vertical-rl]">{mode === 'construire' ? 'Lectures' : 'Réglages'}</span>
      </button>
      <aside id="tiroir-gauche" aria-label={mode === 'construire' ? 'Lectures' : 'Réglages'}
        className={`${leftOpen ? '' : 'hidden'} absolute inset-y-0 left-8 z-20 w-[min(23rem,calc(100%-2rem))] shrink-0 overflow-y-auto border-r border-stone-300 bg-[var(--card)] p-4 shadow-xl lg:static lg:shadow-none`}>
        <section className={B}>
          <div className={editHead}>
            <h3 className="text-base font-semibold">Lectures</h3>
            <button type="button" onClick={() => setLeftOpen(false)} aria-label="Fermer le tiroir" className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900">✕</button>
          </div>
          <button type="button" onClick={derive} title="Crée un brouillon à votre nom à partir de la lecture ouverte"
            className="mb-3 w-full rounded-md bg-stone-900 px-3 py-2 text-sm font-semibold text-[var(--on-ink)] hover:bg-stone-700">
            Créer ma lecture à partir de celle-ci
          </button>
          <ul className="space-y-2 text-xs">
            {versionList.map((v) => {
              const open = v.version === onto.version
              return (
                <li key={v.version} aria-current={open ? 'true' : undefined}
                  className={`border-l-4 border-y border-r ${open ? 'border-l-stone-900 border-y-stone-300 border-r-stone-300 bg-[var(--field)]' : 'border-l-transparent border-y-stone-200 border-r-stone-200'}`}>
                  <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5">
                    <span className="text-sm font-semibold">{titleOf(v.version)}</span>
                    <span className={`${pill} ${v.status === 'stable' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                      {statusLabel(v.status)}
                    </span>
                    {v.version === latestVersion && <span className={`${pill} bg-stone-100 text-stone-600`}>dernière</span>}
                    {v.parent && <span className="italic text-stone-500">de v{v.parent}</span>}
                    <span className="ml-auto flex gap-1.5">
                      {open ? <span className={`${pill} bg-stone-900 text-[var(--on-ink)]`}>ouverte</span> : (
                        <>
                          <button type="button" className={action} disabled={!!loadingVersion} onClick={() => compare(v.version)}>comparer</button>
                          <button type="button" className={`${action} border-stone-900 font-medium`} disabled={!!loadingVersion}
                            onClick={() => openVersion(v.version)}>{loadingVersion === v.version ? '…' : 'ouvrir'}</button>
                        </>
                      )}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
          <h4 className={`mt-4 ${editLabel}`}>Enregistrements de {titleOf(onto.version)}</h4>
          <div className="text-xs border-t border-stone-200 px-2 py-2">
            {historyLoading && !history.length && <p className="text-stone-500">Chargement des enregistrements…</p>}
            {!historyLoading && !history.length && <p className="text-stone-500">Aucun enregistrement.</p>}
            <ol className="ml-1.5 space-y-3 border-l border-stone-200">
              {history.map((h, i) => {
                const shown = h.revision === shownRevision
                return (
                  <li key={h.revision} className="relative pl-4">
                    <span aria-hidden className={`absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full border-2 ${shown ? 'border-stone-900 bg-stone-900' : 'border-stone-400 bg-[var(--field)]'}`} />
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium">{h.author || 'anonyme'}</span>
                      <span className="text-stone-500">{when(h.saved_at)}</span>
                      {i === 0 && <span className={`${pill} bg-stone-100 text-stone-600`}>dernier</span>}
                      {shown && <span className={`${pill} bg-stone-900 text-[var(--on-ink)]`}>affiche</span>}
                      <span className="ml-auto text-stone-400">{h.classes} cl. / {h.relations} rel.</span>
                    </div>
                    {h.message && <p className="mt-0.5 text-stone-600">{h.message}</p>}
                    {!shown && (
                      <div className="mt-1 flex gap-1.5">
                        <button type="button" className={action} onClick={() => compareRevision(h)}>comparer</button>
                        <button type="button" className={`${action} border-stone-900 font-medium`} onClick={() => restoreRevision(h)}>restaurer</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
        </section>
        <section className={E}>
          <div className={editHead}>
            <h3 className="text-base font-semibold">Réglages</h3>
            <button type="button" onClick={() => setLeftOpen(false)} aria-label="Fermer le tiroir" className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900">✕</button>
          </div>
          <section ref={testRef} data-tour="test" className="mb-5">
            <h4 className={editLabel}>Extrait (test et évaluation)</h4>
          <div className="mb-2 flex gap-2">
            <select className="min-w-0 flex-1 rounded border border-stone-300 px-2 py-1 text-xs"
              value={sampleSlug} onChange={(e) => setSampleSlug(e.target.value)} disabled={!samples.length}>
              {!samples.length && <option value="">aucun document disponible</option>}
              {samples.map((d) => <option key={d.slug} value={d.slug}>{d.titre} ({d.chunks} chunks)</option>)}
            </select>
            <select className="rounded border border-stone-300 px-1 py-1 text-xs" value={maxChunks}
              onChange={(e) => setMaxChunks(Number(e.target.value))}>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n} chunk{n > 1 ? 's' : ''}</option>)}
            </select>
          </div>
          </section>
          <section ref={questionsRef}>
            <h4 className={editLabel}>Questions de recherche</h4>
          <p className="mb-2 text-[11px] text-stone-600">
            {selectedQ.length ? `${selectedQ.length} question(s) selectionnee(s) pour l'evaluation` : 'Aucune question selectionnee'}
            {' '}<button onClick={() => setEvalTab('evaluations')} className="underline">voir l&apos;evaluation</button>
          </p>
          <div className="space-y-3">
            {questions.map((q) => (
              <div key={q.id} className="rounded border border-stone-200 p-2 text-xs">
                <div className="flex items-start gap-2">
                  <input type="checkbox" checked={selectedQ.includes(q.id)} className="mt-1"
                    onChange={(e) => setSelectedQ((s) => (e.target.checked ? [...s, q.id] : s.filter((x) => x !== q.id)))} />
                  <textarea value={q.question} rows={2} className="flex-1 rounded border border-stone-200 px-1 py-0.5"
                    onChange={(e) => patchQuestion(q.id, { question: e.target.value })} />
                  <button onClick={() => setQuestions((qs) => qs.filter((x) => x.id !== q.id))} className="text-stone-400" title="Supprimer">✕</button>
                </div>
                <textarea value={q.reponse_attendue} rows={3} placeholder="Reponse attendue (reference)"
                  className="mt-1 w-full rounded border border-stone-200 px-1 py-0.5"
                  onChange={(e) => patchQuestion(q.id, { reponse_attendue: e.target.value })} />
                <textarea value={q.verbatims.join('\n')} rows={2} placeholder="Verbatims attendus, un par ligne"
                  className="mt-1 w-full rounded border border-stone-200 px-1 py-0.5"
                  onChange={(e) => patchQuestion(q.id, { verbatims: e.target.value.split('\n') })} />
                {(() => {
                  const last = lastAnswer(q.id)
                  if (!last) return <p className="mt-1 text-[10px] text-stone-400">Pas encore de reponse du GraphRAG : cochez la question puis lancez un test ou une evaluation.</p>
                  const sc = last.score
                  return (
                    <div className="mt-1 rounded border border-stone-200 bg-stone-50 p-1.5">
                      <p className="text-[10px] text-stone-500">Reponse du GraphRAG ({last.origine})</p>
                      {sc.erreur ? <p className="text-red-700">{sc.erreur}</p> : (
                        <>
                          <p className={`whitespace-pre-wrap ${sc.insuffisant ? 'text-amber-700' : 'text-stone-700'}`}>{sc.reponse}</p>
                          <p className="mt-1 text-[10px] text-stone-500">
                            {sc.insuffisant && <span className="mr-2 text-amber-700">insuffisant</span>}
                            {sc.reference_disponible
                              ? <>lexical {sc.lexical ?? '·'} · semantique {sc.semantique ?? '·'} · verbatims {sc.verbatims_dans_reponse}/{sc.verbatims_attendus} dans la reponse</>
                              : <>sans reference : redigez la reponse attendue ci-dessus, ou copiez celle-ci pour l&apos;amender</>}
                          </p>
                          {!!sc.reponse && (
                            <button onClick={() => patchQuestion(q.id, { reponse_attendue: sc.reponse ?? '' })}
                              className="mt-1 rounded border border-stone-300 px-2 py-0.5 text-[10px]">Copier comme reference</button>
                          )}
                        </>
                      )}
                    </div>
                  )
                })()}
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <button onClick={() => setQuestions((qs) => [...qs, { id: `q${qs.length + 1}`, question: '', reponse_attendue: '', verbatims: [] }])}
              className="rounded border border-stone-300 px-2 py-1 text-xs">+ question</button>
            <button onClick={saveQuestions} disabled={savingQuestions || !questions.length}
              className="flex-1 rounded border border-stone-900 px-2 py-1 text-xs disabled:opacity-40">
              {savingQuestions ? 'Enregistrement…' : 'Enregistrer le jeu de questions'}
            </button>
          </div>
          {questionsRevision && <p className="mt-1 text-[10px] text-stone-400">revision {questionsRevision}</p>}
          </section>
        </section>
      </aside>

      {/* Vue Construire : le schema remplit toute la zone. */}
      <div className={`relative min-w-0 flex-1 overflow-hidden ${B}`} data-tour="schema">
        {/* Comparer : la zone se scinde en deux moities, A (ma lecture, editable) et B (lecture seule). */}
        <div className="absolute inset-0 flex flex-col">
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {compareWith && (
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-stone-300 bg-[var(--card)] px-3 py-1.5 text-xs">
              <span className="text-sm font-semibold text-stone-900">A · ma lecture</span>
              <span>{titleOf(onto.version)}</span>
              <span className={`${pill} ${readOnly ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{statusLabel(onto.status)}</span>
            </div>
          )}
          <div className="relative min-h-0 flex-1">
        <svg ref={svgRef} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={`absolute inset-0 h-full w-full bg-[var(--card)] transition-opacity ${loadingVersion ? 'opacity-40' : ''}`} />
        {/* Barre flottante : on ajoute la ou l'on dessine. */}
        <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 text-xs" data-tour="edition">
          <button type="button" onClick={() => { cancelLink(); addClass() }} disabled={readOnly}
            title={readOnly ? 'Lecture publiée : dérivez-la pour la modifier' : 'Ajouter une classe au centre du schéma'}
            className={`${float} ${floatIdle}`}>
            <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-stone-700" />Classe
          </button>
          <button type="button" disabled={readOnly || onto.classes.length < 2} aria-pressed={pickSource || !!linkFrom}
            onClick={() => {
              if (pickSource || linkFrom) return cancelLink()
              // Une classe deja selectionnee sert de depart : il ne reste qu'a cliquer la cible.
              if (selected) setLinkFrom(selected); else setPickSource(true)
            }}
            title={readOnly ? 'Lecture publiée : dérivez-la pour la modifier' : 'Relier deux classes : cliquez le départ, puis la cible'}
            className={`${float} ${pickSource || linkFrom ? 'border-amber-500 bg-amber-50 text-amber-900' : floatIdle}`}>
            <span aria-hidden className="text-sm leading-none">↗</span>Relation
          </button>
          <button type="button" className={`${float} ${floatIdle}`} onClick={() => fitRef.current()} title="Cadrer tout le schéma dans la vue">Recentrer</button>
          <label className={`${float} ${floatIdle} cursor-pointer`}>
            <input type="checkbox" checked={hideOrphans} onChange={(e) => setHideOrphans(e.target.checked)} />
            Masquer les classes isolées
          </label>
          <div className="relative">
            <button type="button" className={`${float} ${floatIdle}`} aria-haspopup="menu" aria-expanded={exportOpen} onClick={() => setExportOpen((o) => !o)}>
              Exporter <span aria-hidden>▾</span>
            </button>
            {exportOpen && (
              <div role="menu" aria-label="Exporter le schéma" className="absolute left-0 top-full mt-1 flex min-w-full flex-col border border-stone-300 bg-[var(--card)] py-1 shadow-xl">
                {(['svg', 'png', 'json'] as const).map((fmt) => (
                  <button key={fmt} type="button" role="menuitem" className="px-3 py-1.5 text-left uppercase hover:bg-stone-100"
                    onClick={() => {
                      setExportOpen(false)
                      const name = `ontologie-v${onto.version}-${stamp()}.${fmt}`
                      if (fmt === 'json') downloadText(JSON.stringify(onto, null, 2), name, 'application/json')
                      else if (svgRef.current) (fmt === 'svg' ? downloadSvg : downloadSvgAsPng)(svgRef.current, name)
                    }}>
                    {fmt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
          {(pickSource || linkFrom) && (
            <p role="status" className="absolute inset-x-0 bottom-4 mx-auto w-fit rounded-sm border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 shadow-sm">
              {pickSource ? 'Cliquez la classe de départ.' : <>Départ : « {linkFrom} ». Cliquez la classe cible.</>}{' '}
              <button className="underline" onClick={cancelLink}>annuler</button> <span className="text-amber-700">(Échap)</span>
            </p>
          )}
          {!onto.classes.length && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-base italic text-stone-400">
              Schéma vide : ajoutez une première classe avec le bouton « Classe ».
            </p>
          )}
          </div>
        </div>
        {compareWith && (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-stone-300 lg:border-l lg:border-t-0" data-tour="comparaison">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-stone-300 bg-[var(--card)] px-3 py-1.5 text-xs">
              <span className="text-sm font-semibold text-stone-900">B · la lecture comparée</span>
              <span>{lectureTitle(compareWith.version, compareWith.label, compareWith.author)}</span>
              {compareWith.version === onto.version && compareWith.saved_at && <span className="italic text-stone-500">enregistrement du {when(compareWith.saved_at)}</span>}
              <span className={`${pill} ${compareWith.status === 'stable' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{statusLabel(compareWith.status)}</span>
              <span className="ml-auto flex gap-1.5">
                <button type="button" className={action} disabled={compareWith.version === onto.version}
                  title={compareWith.version === onto.version ? 'Un enregistrement de la même lecture : rien à confronter' : 'Ouvre la vue Confronter avec cette lecture en B'}
                  onClick={() => { setCompareTo(compareWith.version); setMode('evaluer') }}>Confronter sur un extrait →</button>
                <button type="button" className={action} onClick={() => setCompareWith(null)}>fermer</button>
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <OntologyMini fill ontology={compareWith} title="Schéma (lecture seule)" />
            </div>
          </div>
        )}
        </div>
        {compareWith && cmp && (
          <div className="max-h-[38%] shrink-0 overflow-y-auto border-t border-stone-300 bg-[var(--paper)] px-4 py-2 text-xs" aria-label="Ce que les deux lectures partagent ou non">
            {!cmp.classes.both.length && <p className="mb-1 font-medium text-stone-900">Ces deux lectures ne partagent aucune classe : elles découpent le corpus autrement.</p>}
            {diff && isDiffEmpty(diff) && <p className="mb-1 font-medium text-stone-900">Les deux lectures ont le même schéma.</p>}
            <table className="w-full table-fixed text-left">
              <thead>
                <tr className="text-stone-500"><th className="w-24 font-normal" /><th className="font-semibold">Seulement dans A</th><th className="font-semibold">Dans les deux</th><th className="font-semibold">Seulement dans B</th></tr>
              </thead>
              <tbody>
                {([['Classes', cmp.classes], ['Relations', cmp.relations]] as const).map(([label, c]) => (
                  <tr key={label} className="border-t border-stone-200 align-top">
                    <th className="py-1 pr-2 font-semibold text-stone-900">{label}</th>
                    {[c.onlyA, c.both, c.onlyB].map((names, i) => (
                      <td key={i} className="py-1 pr-3 text-stone-700">{names.length ? names.join(', ') : <span className="text-stone-400">aucune</span>}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {diff && (diff.classesModifiees.length > 0 || diff.relationsModifiees.length > 0) && (
              <p className="mt-1 text-stone-600">
                Communes, mais définies autrement : {[
                  ...diff.classesModifiees.map((c) => `${c.name} (${c.proprietes.join(', ')})`),
                  ...diff.relationsModifiees.map((r) => `${r.name} (${r.changements.join(' ; ')})`),
                ].join(' · ')}
              </p>
            )}
          </div>
        )}
        </div>
        {/* Tiroir droit : edition de la classe ou de la relation selectionnee. */}
        {mode === 'construire' && selectedClass && (
          <section className={editWin} role="dialog" aria-label={`Classe ${selectedClass.name}`}>
            <div className={editHead}>
              <span aria-hidden className="h-4 w-4 rounded-full" style={{ backgroundColor: colors[selectedClass.name] ?? '#d6d3d1' }} />
              <h3 className="text-base font-semibold">Classe</h3>
              {readOnly && <span className={`${pill} bg-emerald-100 text-emerald-800`}>lecture seule</span>}
              <button type="button" onClick={() => setSelected(null)} className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900" aria-label="Fermer">✕</button>
            </div>
            <label className={editLabel}>Nom</label>
            <input
              className="mb-3 w-full rounded border border-stone-300 px-2 py-1 text-base"
              value={selectedClass.name} disabled={readOnly}
              onChange={(e) => renameClass(selectedClass.name, e.target.value)}
            />
            <label className={editLabel}>Description (lue par le modèle)</label>
            <textarea
              className="mb-3 w-full rounded border border-stone-300 px-2 py-1 text-base"
              rows={5} placeholder="Ce que cette classe désigne, avec un exemple" disabled={readOnly}
              value={selectedClass.description ?? ''}
              onChange={(e) =>
                mutate((d) => {
                  const c = d.classes.find((c) => c.name === selectedClass.name)
                  if (c) c.description = e.target.value
                })
              }
            />
            <div className="mb-2 flex items-center justify-between">
              <h4 className={editLabel}>Propriétés</h4>
              <button onClick={() => addProperty(selectedClass.name)} disabled={readOnly}
                className="text-sm underline disabled:opacity-40">ajouter</button>
            </div>
            <ul className="space-y-2">
              {selectedClass.properties.map((p, i) => (
                <li key={i} className="rounded border border-stone-100 p-2">
                  <div className="flex items-center gap-2">
                    <input
                      className="flex-1 rounded border border-stone-300 px-2 py-1 text-sm"
                      value={p.name} disabled={readOnly}
                      onChange={(e) => updateProperty(selectedClass.name, i, { name: e.target.value })}
                    />
                    <select
                      className="rounded border border-stone-300 px-1 py-1 text-sm"
                      value={p.type} disabled={readOnly}
                      onChange={(e) => updateProperty(selectedClass.name, i, { type: e.target.value as PropertyType })}>
                      {PROPERTY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <select
                      className="rounded border border-stone-300 px-1 py-1 text-sm"
                      title="Qui renseigne cette propriete : le modele (extraction), le manifeste du corpus, ou un alignement sur un thesaurus"
                      value={p.source ?? 'extraction'} disabled={readOnly}
                      onChange={(e) => updateProperty(selectedClass.name, i, { source: e.target.value as OntologyProperty['source'] })}>
                      <option value="extraction">extraction</option>
                      <option value="manifeste">manifeste</option>
                      <option value="alignement">alignement</option>
                    </select>
                    <button disabled={readOnly}
                      onClick={() =>
                        mutate((d) => {
                          const c = d.classes.find((c) => c.name === selectedClass.name)
                          if (c) c.properties.splice(i, 1)
                        })
                      }
                      className="text-sm text-red-600 disabled:opacity-40">✕</button>
                  </div>
                  {p.type === 'enum' && (
                    <input
                      className="mt-1 w-full rounded border border-stone-300 px-2 py-1 text-sm"
                      placeholder="valeurs possibles, separees par des virgules"
                      value={(p.valeurs ?? []).join(', ')} disabled={readOnly}
                      onChange={(e) =>
                        updateProperty(selectedClass.name, i, {
                          valeurs: e.target.value.split(',').map((v) => v.trim()).filter(Boolean),
                        })
                      }
                    />
                  )}
                  {p.note && <p className="mt-1 text-xs text-stone-500">{p.note}</p>}
                </li>
              ))}
            </ul>
            <button onClick={() => deleteClass(selectedClass.name)} disabled={readOnly}
              className="mt-4 text-sm text-red-700 underline disabled:opacity-40">
              Supprimer cette classe
            </button>
          </section>
        )}

        {mode === 'construire' && selectedRel && (
          <section className={editWin} role="dialog" aria-label={`Relation ${selectedRel.name}`}>
            <div className={editHead}>
              <span aria-hidden className="text-xl leading-none">↗</span>
              <h3 className="text-base font-semibold">Relation</h3>
              {readOnly && <span className={`${pill} bg-emerald-100 text-emerald-800`}>lecture seule</span>}
              <button type="button" onClick={() => setSelectedRelation(null)} className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900" aria-label="Fermer">✕</button>
            </div>
            <label className={editLabel}>Nom</label>
            <input
              className="mb-3 w-full rounded border border-stone-300 px-2 py-1 text-base"
              value={selectedRel.name} disabled={readOnly}
              onChange={(e) => renameRelation(selectedRel.name, e.target.value)}
            />
            <label className={editLabel}>Relation inverse (facultatif)</label>
            <input
              className="mb-3 w-full rounded border border-stone-300 px-2 py-1 text-base"
              placeholder="ex. est_realise_par" value={selectedRel.inverse ?? ''} disabled={readOnly}
              onChange={(e) => updateRelation(selectedRel.name, { inverse: predicateName(e.target.value) })}
            />

            {(['domain', 'range'] as const).map((slot) => (
              <div key={slot} className="mb-3">
                <h4 className={editLabel}>
                  {slot === 'domain' ? 'Depuis (domaine)' : 'Vers (codomaine)'}
                </h4>
                <div className="flex flex-wrap gap-1">
                  {[...onto.classes.map((c) => c.name), THESAURUS_CLASS].map((cls) => {
                    const on = (selectedRel[slot] ?? []).includes(cls)
                    return (
                      <button key={cls} disabled={readOnly}
                        onClick={() => toggleRelationClass(selectedRel.name, slot, cls)}
                        className={`rounded-full border px-3 py-1 text-sm disabled:opacity-40 ${
                          on ? 'border-stone-900 bg-stone-900 text-[var(--on-ink)]' : 'border-stone-300 text-stone-600'
                        }`}>
                        {cls}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}

            <label className="mb-3 flex items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" disabled={readOnly} checked={!!selectedRel.bidirectionnel}
                onChange={(e) => updateRelation(selectedRel.name, { bidirectionnel: e.target.checked })} />
              bidirectionnelle (les deux sens sont possibles)
            </label>

            <label className={editLabel}>Exemple donné au modèle (facultatif)</label>
            <textarea
              className="mb-3 w-full rounded border border-stone-300 px-2 py-1 text-sm"
              rows={3} placeholder="Une phrase du corpus qui illustre cette relation" disabled={readOnly}
              value={selectedRel.exemple ?? ''}
              onChange={(e) => updateRelation(selectedRel.name, { exemple: e.target.value })}
            />

            <div className="mb-1 flex items-center justify-between">
              <h4 className={editLabel}>Propriétés de la relation</h4>
              <button onClick={() => addRelationProperty(selectedRel.name)} disabled={readOnly}
                className="text-sm underline disabled:opacity-40">ajouter</button>
            </div>
            <ul className="mb-2 space-y-1">
              {(selectedRel.properties ?? []).map((p, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input className="flex-1 rounded border border-stone-300 px-2 py-1 text-sm"
                    value={p.name} disabled={readOnly}
                    onChange={(e) => updateRelationProperty(selectedRel.name, i, { name: e.target.value })} />
                  <button disabled={readOnly}
                    title="Une propriete « a instruire » est un besoin exprime mais pas encore resolu techniquement"
                    onClick={() => updateRelationProperty(selectedRel.name, i, { statut: p.statut === 'a_instruire' ? 'requis' : 'a_instruire' })}
                    className={`rounded px-1 text-xs ${p.statut === 'a_instruire' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {p.statut === 'a_instruire' ? 'à instruire' : 'requis'}
                  </button>
                  <button disabled={readOnly} onClick={() => removeRelationProperty(selectedRel.name, i)}
                    className="text-sm text-red-600 disabled:opacity-40">✕</button>
                </li>
              ))}
            </ul>
            {selectedRel.note && <p className="mb-2 text-xs text-stone-500">{selectedRel.note}</p>}
            <button onClick={() => deleteRelation(selectedRel.name)} disabled={readOnly}
              className="text-sm text-red-700 underline disabled:opacity-40">
              Supprimer cette relation
            </button>
          </section>
        )}
      </div>

      {/* Vue Evaluer : meme grammaire que Construire (tiroirs, barre flottante, pied). */}
      <div className={`relative min-w-0 flex-1 ${E}`}>
        <div className="absolute inset-0 flex flex-col">
          <div role="tablist" aria-label="Sections de l'évaluation" className="flex shrink-0 gap-6 border-b border-stone-300 px-4 text-sm" data-tour="sections">
            {([['test', 'Test comparatif'], ['reponses', 'Réponses enregistrées'], ['evaluations', 'Évaluations']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={evalTab === id} onClick={() => setEvalTab(id)}
                className={`-mb-px border-b-2 py-2 ${evalTab === id ? 'border-stone-900 font-semibold text-stone-900' : 'border-transparent text-stone-500 hover:text-stone-900'}`}>
                {label}
              </button>
            ))}
          </div>
          {/* Les trois sections restent montees : un test en cours et les corrections saisies survivent au changement d'onglet. */}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-4">
            <div role="tabpanel" aria-label="Test comparatif" className={evalTab === 'test' ? '' : 'hidden'}>
              {testError && <p className="mb-2 text-sm text-red-700">{testError}</p>}
        {!testResult && (
          <p className="border border-dashed border-stone-300 p-6 text-sm italic text-stone-500">
            {testing ? 'Extraction en cours : les deux lectures s’afficheront ici, côte à côte.'
              : 'Choisissez la lecture d’un collègue en B, puis confrontez-les sur un extrait (tiroir « Réglages » pour le choisir). Il ne s’agit pas de dire laquelle est la bonne : les deux lectures du même texte s’afficheront ici, côte à côte.'}
          </p>
        )}
        {pairMode && testResult && testOntology && (
          <TestComparison
            a={{ label: lectureTitle(testOntology.version, testOntology.label, testOntology.author), ontology: testOntology, result: testResult }}
            b={previousResult && previousOntology ? { label: previousLabel, ontology: previousOntology, result: previousResult } : null}
            pending={testing ? `${previousLabel} : extraction en cours…` : `${previousLabel} : extraction échouée`}
            questions={questions}
            onClose={forgetPrevious}
          />
        )}
        {!pairMode && testResult && previousResult && previousOntology && (
          <div className="grid gap-3 lg:grid-cols-2">
            <OntologyMini ontology={previousOntology} title={`Avant (${previousLabel}) — ontologie appliquee`} />
            <ExtractionPreview
              title="Avant — graphe extrait"
              entities={previousResult.resultat.entities}
              relations={previousResult.resultat.relations}
              violations={previousResult.resultat.violations_domaine}
              predicatsHorsOntologie={previousResult.resultat.predicats_hors_ontologie}
              colors={classColors(previousOntology)}
              classNames={previousOntology.classes.map((c) => c.name)}
            />
          </div>
        )}
        {!pairMode && testResult && testOntology && (
          <div className="grid gap-3 lg:grid-cols-2">
            <OntologyMini ontology={testOntology}
              title={previousResult ? `Apres (v${testOntology.version}) — ontologie appliquee` : `Ontologie appliquee (v${testOntology.version})`} />
            <ExtractionPreview
              title={previousResult ? 'Apres — graphe extrait' : `Graphe extrait — ${samples.find((d) => d.slug === testResult.document)?.titre ?? testResult.document}`}
              entities={testResult.resultat.entities}
              relations={testResult.resultat.relations}
              violations={testResult.resultat.violations_domaine}
              predicatsHorsOntologie={testResult.resultat.predicats_hors_ontologie}
              colors={classColors(testOntology)}
              classNames={testOntology.classes.map((c) => c.name)}
            />
          </div>
        )}
        {testResult && testOntology && (
          <ExtractionCorrections
            entities={testResult.resultat.entities}
            relations={testResult.resultat.relations}
            classNames={testOntology.classes.map((c) => c.name)}
            relationNames={testOntology.relations.map((r) => r.name)}
            running={testing}
            onRun={(hints) => runTest(hints)}
            onAddExample={readOnly ? undefined : (name, text) => {
              const current = onto.relations.find((r) => r.name === name)?.exemple
              updateRelation(name, { exemple: current ? `${current}\n${text}` : text })
              setMessage(`Exemple ajouté à la relation ${name} (pensez à enregistrer).`)
            }}
          />
        )}
        {!pairMode && testResult && previousResult && (
          <p className="mt-2 text-xs text-stone-600">
            <span className="font-semibold">Delta : </span>
            entites {previousResult.resultat.entities.length} → {testResult.resultat.entities.length},{' '}
            relations {previousResult.resultat.relations.length} → {testResult.resultat.relations.length},{' '}
            hors domaine {previousResult.resultat.violations_domaine.length} → {testResult.resultat.violations_domaine.length},{' '}
            hors vocabulaire {previousResult.resultat.predicats_hors_ontologie.length} → {testResult.resultat.predicats_hors_ontologie.length}.{' '}
            <span className="text-stone-500">
              Le modele ne rend jamais deux fois exactement la meme extraction : seul un ecart qui persiste
              d&apos;un passage a l&apos;autre est imputable a l&apos;ontologie.
            </span>
            <button className="ml-2 underline" onClick={forgetPrevious}>
              oublier le precedent
            </button>
          </p>
        )}
            </div>
            <div role="tabpanel" aria-label="Réponses enregistrées" className={evalTab === 'reponses' ? '' : 'hidden'}>
              {!compareTo && <p className="border border-dashed border-stone-300 p-6 text-sm italic text-stone-500">Choisissez la lecture d’un collègue en B : les réponses enregistrées des deux versions s’afficheront ici, question par question.</p>}
        {compareTo && (
          <RecordedAnswers versionA={onto.version} versionB={compareTo} titleOf={titleOf} questions={questions}
            stamp={evaluations.reduce((n, e) => n + e.passages, 0)} />
        )}
            </div>
            <div role="tabpanel" aria-label="Évaluations" data-tour="evaluations" className={`max-w-4xl ${evalTab === 'evaluations' ? '' : 'hidden'}`}>
              <h3 className="mb-2 text-base font-semibold text-stone-900">Évaluation de {titleOf(onto.version)}</h3>
          {(() => {
            const doc = samples.find((d) => d.slug === sampleSlug)?.titre
            const minutes = 3 * (selectedQ.length ? 4 : 1)
            const requetes = 3 * (selectedQ.length ? 15 + 2 * selectedQ.length : 2)
            const Row = ({ ok, label, hint, action, onAction }: { ok: boolean | null; label: string; hint?: string; action?: string; onAction?: () => void }) => (
              <li className="flex items-start gap-1.5">
                <span className={ok === true ? 'text-emerald-700' : ok === false ? 'text-red-700' : 'text-stone-400'}>{ok === true ? '✓' : ok === false ? '✗' : '○'}</span>
                <span className="flex-1">
                  <span className="font-semibold">{label}</span>{hint && <> — {hint}</>}
                  {action && <> <button onClick={onAction} className="underline">{action}</button></>}
                </span>
              </li>
            )
            return (
              <>
                <ul className="mb-2 space-y-1 text-xs text-stone-700">
                  <Row ok={!!onto.revision} label="Revision enregistree"
                    hint={onto.revision ? `${onto.author || 'anonyme'}, ${onto.revision.slice(0, 15)}` : "enregistrez le brouillon (barre du haut) : une mesure se rattache a une revision"} />
                  <Row ok={!!sampleSlug} label="Extrait choisi"
                    hint={sampleSlug ? `${doc}, ${maxChunks} chunk${maxChunks > 1 ? 's' : ''}` : 'aucun document disponible'}
                    action="modifier" onAction={() => reveal(testRef)} />
                  <Row ok={selectedQ.length ? true : null} label="Questions de recherche"
                    hint={selectedQ.length ? selectedQ.join(', ') + ' (posees au GraphRAG a chaque passage)' : "aucune : l'evaluation mesurera seulement la conformite de l'extraction"}
                    action="choisir" onAction={() => reveal(questionsRef)} />
                </ul>
                {onto.revision && sampleSlug && (
                  <p className="mb-2 text-xs text-stone-500">
                    3 passages sur <em>{doc}</em> ({maxChunks} chunk{maxChunks > 1 ? 's' : ''})
                    {selectedQ.length ? `, questions ${selectedQ.join(' et ')}` : ''} — ≈ {minutes} min, ~{requetes} requetes au modele.
                  </p>
                )}
              </>
            )
          })()}
          {!!evaluations.length && (
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-stone-500"><th>revision</th><th>pass.</th><th>conf.</th><th>ent.</th><th>rel.</th><th>viol.</th><th>gCO₂</th><th>lex.</th><th>sem.</th><th>insuf.</th></tr></thead>
              <tbody>
                {evaluations.map((a) => (
                  <tr key={a.revision} className={a.revision === onto.revision ? 'font-semibold' : ''}>
                    <td title={a.revision}>{a.revision.slice(0, 15)}</td><td>{a.passages}</td>
                    <td>{Math.round(a.taux_conformite * 100)} %</td><td>{a.entites_moy}</td><td>{a.relations_moy}</td>
                    <td title={Object.entries(a.violations_par_relation).map(([k, v]) => `${k}: ${v}`).join(', ')}>{a.violations_moy}</td>
                    <td>{(a.kgCO2eq_moy * 1000).toFixed(2)}</td>
                    <td>{a.questions_lexical_moy ?? '·'}</td><td>{a.questions_semantique_moy ?? '·'}</td>
                    <td>{a.questions_taux_insuffisant == null ? '·' : `${Math.round(a.questions_taux_insuffisant * 100)} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {evaluations.some((a) => a.questions && Object.keys(a.questions).length) && (
            <table className="mt-2 w-full text-[11px]">
              <thead><tr className="text-left text-stone-500"><th>question</th>
                {evaluations.map((a) => <th key={a.revision} title={a.revision}>{a.revision.slice(0, 15)}</th>)}</tr></thead>
              <tbody>
                {questions.map((q) => (
                  <tr key={q.id}>
                    <td title={q.question}>{q.id}</td>
                    {evaluations.map((a) => {
                      const s = a.questions?.[q.id]
                      return <td key={a.revision} title={s ? `${s.runs} passage(s), verbatims ${s.verbatims_reponse_moy}/${q.verbatims.length}` : ''}>
                        {!s ? '·' : s.lexical_moy == null ? (s.taux_insuffisant >= 1 ? 'insuf.' : 'sans ref.') : `${s.lexical_moy} / ${s.semantique_moy ?? '·'}`}
                      </td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
            </div>
          </div>

          <div className="absolute bottom-4 left-1/2 z-10 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-md border border-stone-300 bg-[var(--card)] px-3 py-2 text-xs shadow-xl" data-tour="lancer">
            <button type="button" onClick={() => { setEvalTab('test'); runTest() }} disabled={testing || !sampleSlug || !!errors.length}
              title={compareTo ? `Confronter « ${titleOf(onto.version)} » et « ${titleOf(compareTo)} » sur le même extrait` : 'Lancer le test sur l’extrait choisi'}
              className="flex h-8 items-center gap-1.5 rounded-md bg-stone-900 px-3 text-[var(--on-ink)] hover:bg-stone-700 disabled:opacity-40">
              <span aria-hidden>▶</span>{testing ? `Extraction ${testStep || 'en cours'}…` : compareTo ? 'Confronter sur cet extrait' : 'Tester sur cet extrait'}
            </button>
            <button type="button" onClick={() => { setEvalTab('evaluations'); evaluate(3) }} disabled={!onto.revision || !sampleSlug || evaluating > 0 || testing}
              title="3 passages sur l’extrait, enregistrés et agrégés par révision" className={tool}>
              <span aria-hidden>▶</span>{evaluating ? `Passage ${evaluating} / ${evalTotal}…` : 'Évaluer cette lecture'}
            </button>
            <button type="button" className={tool} disabled={!testResult} aria-expanded={detailOpen} onClick={() => setDetailOpen((o) => !o)}
              title="Statistiques du test, relations extraites et prompt envoyé au modèle">Détail</button>
            <span className="text-stone-500">
              test : {compareTo ? (selectedQ.length ? '10 à 15 min' : '2 à 4 min') : '30 s à 2 min'} · évaluation : ≈ {3 * (selectedQ.length ? 4 : 1)} min
            </span>
          </div>

          {/* Tiroir droit : detail du dernier test (statistiques, relations, prompt). */}
          {detailOpen && testResult && (
            <aside className={editWin} role="dialog" aria-label="Détail du test" data-tour="detail">
              <div className={editHead}>
                <h3 className="text-base font-semibold">Détail du test</h3>
                <button type="button" onClick={() => setDetailOpen(false)} className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900" aria-label="Fermer">✕</button>
              </div>
            <div className="mt-3 space-y-2 text-xs">
              <p className="text-stone-600">
                {testResult.resultat.entities.length} entites, {testResult.resultat.relations.length} relations —{' '}
                {testResult.modele}, {testResult.duree_s} s
                {testResult.carbone.kgCO2eq != null && <>, {(testResult.carbone.kgCO2eq * 1000).toFixed(2)} g CO₂eq</>}
              </p>
              {testResult.questions && !pairMode && (
                <div className="space-y-2 rounded border border-stone-200 bg-stone-50 p-2">
                  <p className="text-stone-600">
                    <span className="font-semibold">GraphRAG sur l&apos;extrait</span> — index {testResult.questions.duree_s} s,{' '}
                    {((testResult.questions.index_kgCO2eq + testResult.questions.requetes_kgCO2eq) * 1000).toFixed(2)} g CO₂eq
                  </p>
                  {testResult.questions.par_question.map((pq) => {
                    const q = questions.find((x) => x.id === pq.id)
                    return (
                      <div key={pq.id} className="rounded border border-stone-200 bg-[var(--field)] p-2">
                        <p className="font-semibold">{pq.id} — {q?.question}</p>
                        {pq.erreur ? <p className="text-red-700">{pq.erreur}</p> : (
                          <>
                            <p className={`whitespace-pre-wrap ${pq.insuffisant ? 'text-amber-700' : 'text-stone-700'}`}>{pq.reponse}</p>
                            <p className="mt-1 text-stone-500">
                              {pq.insuffisant && <span className="mr-2 text-amber-700">insuffisant</span>}
                              {pq.reference_disponible
                                ? <>lexical {pq.lexical ?? '·'} · semantique {pq.semantique ?? '·'} · verbatims : {pq.verbatims_dans_passage}/{pq.verbatims_attendus} dans le passage, {pq.verbatims_dans_reponse}/{pq.verbatims_attendus} dans la reponse</>
                                : <>pas de reference redigee</>}
                            </p>
                            {q && pq.reponse && (
                              <button onClick={() => patchQuestion(q.id, { reponse_attendue: pq.reponse ?? '' })}
                                className="mt-1 rounded border border-stone-300 px-2 py-0.5 text-[11px]">
                                Copier comme reference
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              <div>
                <span className="font-semibold">Par classe : </span>
                {Object.entries(testResult.resultat.par_classe).map(([k, v]) => (
                  <span key={k} className="mr-2 inline-block rounded px-1"
                    style={{ backgroundColor: colors[onto.classes.find((c) => c.name.toUpperCase() === k.toUpperCase())?.name ?? ''] ?? '#e7e5e4' }}>
                    {k} {v}
                  </span>
                ))}
              </div>
              <div>
                <span className="font-semibold">Par predicat : </span>
                {Object.entries(testResult.resultat.par_predicat).map(([k, v]) => (
                  <span key={k} className="mr-2 inline-block rounded bg-stone-100 px-1">{k} {v}</span>
                ))}
              </div>
              {!!testResult.resultat.classes_hors_ontologie.length && (
                <p className="text-red-700">✕ classes hors ontologie : {testResult.resultat.classes_hors_ontologie.join(', ')}</p>
              )}
              {!!testResult.resultat.predicats_hors_ontologie.length && (
                <p className="text-red-700">✕ predicats hors ontologie : {testResult.resultat.predicats_hors_ontologie.join(', ')}</p>
              )}
              {!!testResult.resultat.violations_domaine.length && (
                <div className="text-amber-700">
                  ! {testResult.resultat.violations_domaine.length} relation(s) hors domaine/codomaine :
                  <ul className="ml-3 list-disc">
                    {testResult.resultat.violations_domaine.slice(0, 5).map((v, i) => (
                      <li key={i}>{v.source} ({v.source_type}) —{v.relation}→ {v.target} ({v.target_type})</li>
                    ))}
                  </ul>
                </div>
              )}
              {!testResult.resultat.classes_hors_ontologie.length &&
                !testResult.resultat.predicats_hors_ontologie.length &&
                !testResult.resultat.violations_domaine.length && (
                <p className="text-emerald-700">✓ extraction entierement conforme a l&apos;ontologie</p>
              )}
              <details>
                <summary className="cursor-pointer text-stone-600">Liste des relations extraites</summary>
                <ul className="mt-1 max-h-48 overflow-auto rounded bg-stone-50 p-2">
                  {testResult.resultat.relations.map((r, i) => (
                    <li key={i} className="mb-1">
                      <span className="font-medium">{r.source}</span> —<span className="text-stone-500">{r.type || '?'}</span>→{' '}
                      <span className="font-medium">{r.target}</span>
                      <span className="block text-[11px] text-stone-500">{r.description}</span>
                    </li>
                  ))}
                </ul>
              </details>
              <details>
                <summary className="cursor-pointer text-stone-600">Ce que recoit exactement le modele (prompt)</summary>
                <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 text-[11px]">{testResult.prompt}</pre>
              </details>
            </div>
            </aside>
          )}
        </div>
      </div>
    </div>

    {/* Pied : compteurs et alertes du schema ; en vue Evaluer, progression et dernier passage. */}
    <footer className="shrink-0 border-t border-stone-300 px-4 py-1.5 text-xs text-stone-500" data-tour="pied">
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${B}`}>
        <span>{onto.classes.length} classe(s) · {onto.relations.length} relation(s)</span>
        {issues.length ? (
          <details className="relative">
            <summary className={`cursor-pointer ${errors.length ? 'text-red-700' : 'text-amber-700'}`}>
              {errors.length ? `${errors.length} erreur(s)` : ''}{errors.length && issues.length > errors.length ? ', ' : ''}
              {issues.length > errors.length ? `${issues.length - errors.length} avertissement(s)` : ''}
            </summary>
            <ul className="absolute bottom-full left-0 z-30 mb-2 max-h-64 w-[min(34rem,90vw)] space-y-1 overflow-y-auto border border-stone-300 bg-[var(--card)] p-3 text-sm shadow-xl">
              {issues.map((i, k) => (
                <li key={k} className={i.severity === 'erreur' ? 'text-red-700' : 'text-amber-700'}>
                  {i.severity === 'erreur' ? '✕' : '!'} {i.message}
                </li>
              ))}
            </ul>
          </details>
        ) : <span className="text-emerald-700">schéma sans alerte</span>}
        {!readOnly && (selected || selectedRelation) && <span>Suppr pour retirer la sélection</span>}
        <span className="ml-auto hidden md:inline">
          {!viewing && !neverSaved && (onto.saved_at
            ? <>dernier enregistrement : {onto.author || 'anonyme'}, {when(onto.saved_at)} · </>
            : <>version d&apos;origine, sans enregistrement · </>)}
          Zoom : Ctrl/⌘ + molette ou pincement ; glisser le fond pour se déplacer.
        </span>
      </div>
      <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${E}`}>
        {testing && <span role="status" className="animate-pulse text-stone-900">Extraction {testStep || 'en cours'}… (30 s à 2 min chacune)</span>}
        {evaluating > 0 && <span role="status" className="animate-pulse text-stone-900">Passage {evaluating} / {evalTotal} : extraction{selectedQ.length ? ', index GraphRAG et questions' : ''}…</span>}
        {testError && <span className="text-red-700">{testError}</span>}
        {testResult && !testing && (
          <span>
            dernier test : {testResult.resultat.entities.length} entités, {testResult.resultat.relations.length} relations, {testResult.modele}, {testResult.duree_s} s
            {testResult.carbone.kgCO2eq != null && <>, {(testResult.carbone.kgCO2eq * 1000).toFixed(2)} g CO₂eq</>}
          </span>
        )}
        {!testing && !evaluating && !testResult && !testError && <span>aucun test lancé</span>}
        <span className="ml-auto">
          {runs.length
            ? <>dernier passage enregistré : {when(runs[runs.length - 1].evaluated_at)}, révision {runs[runs.length - 1].revision.slice(0, 15)}</>
            : 'aucun passage enregistré pour cette version'}
        </span>
      </div>
    </footer>
    </div>
  )
}
