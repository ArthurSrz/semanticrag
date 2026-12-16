'use client'

/**
 * Editeur graphique d'ontologie : un atelier plein ecran (en-tete, tiroirs, barre flottante, pied),
 * deux vues « Ma lecture » et « Confronter » masquees sans etre demontees. La lecture elle-meme
 * (schema d3, edition, enregistrement) vit dans LecturePane, monte une fois ou deux (comparaison).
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

import { useEffect, useMemo, useRef, useState } from 'react'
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
  { target: 'versions', title: 'Le tiroir « Lectures »', text: 'Toutes les lectures, avec leur auteur et leur statut. « Créer ma lecture à partir de celle-ci » est le geste d’entrée. « ouvrir » affiche une lecture, « comparer » la place en B, face à la vôtre. Dessous, les enregistrements successifs de la lecture ouverte : comparer, ou restaurer un état antérieur.' },
  { target: 'schema', title: 'Le schéma', text: 'Cliquez une classe ou une flèche : son édition s’ouvre dans le tiroir de droite (Échap le referme, Suppr retire la sélection). Ctrl/⌘ + molette ou pincement pour zoomer, glisser le fond pour se déplacer. Pendant une comparaison, les deux lectures (A à gauche, B à droite) s’éditent de la même façon : le clavier agit sur celle où vous avez cliqué en dernier, et un bandeau dit ce qui n’est que dans A, dans les deux, ou que dans B.' },
  { target: 'edition', title: 'La barre du schéma', text: '« Classe » ajoute une classe, « Relation » relie deux classes (cliquez le départ, puis la cible ; Échap annule). « Recentrer » cadre tout le schéma, les classes sans relation peuvent être masquées, « Exporter » produit un SVG, un PNG ou le JSON de la lecture.' },
  { target: 'enregistrer', title: 'Enregistrer, puis publier', text: 'Dans l’en-tête de chaque lecture, l’icône disquette enregistre le brouillon : elle demande pourquoi vous modifiez (un point ambre signale des modifications en attente). « Publier » fige la lecture : elle ne pourra plus être modifiée, seulement dérivée, et les autres chercheurs pourront la confronter à la leur.' },
  { target: 'pied', title: 'Le pied', text: 'En vue « Ma lecture » : nombre de classes et de relations ; les alertes du schéma (erreurs, classes orphelines) se déplient dans l’en-tête de la lecture. En vue « Confronter » : progression en cours, dernier test, dernier passage enregistré.' },
  { target: 'reglages', title: 'Confronter : les réglages', text: 'Le tiroir « Réglages » choisit l’extrait (document et nombre de chunks) et les questions de recherche. Ce jeu de questions est partagé par toutes les lectures : cochez celles à poser au GraphRAG ; la réponse attendue et les verbatims servent de référence.' },
  { target: 'lancer', title: 'Confronter sur un extrait', text: '« Confronter sur cet extrait » envoie les lectures A et B, l’une après l’autre, au modèle sur le même passage du corpus et montre ce que chacune en extrait ; rien n’est écrit en base. Il ne s’agit pas de juger laquelle est la bonne. « Évaluer cette lecture » enregistre trois passages de la lecture A : le modèle ne rend jamais deux fois la même extraction, seul un écart qui se répète est imputable à l’ontologie. « Détail » ouvre les statistiques, les relations et le prompt du dernier test.' },
  { target: 'sections', title: 'Trois sections', text: '« Test comparatif » : les deux lectures du même extrait, côte à côte. « Réponses enregistrées » : le dernier passage évalué de A et de B, question par question. « Évaluations » : conformité et scores de la lecture A, par révision.' },
  { target: 'corrections', title: 'Corriger l’extraction', text: 'Sous le graphe extrait : renommez une entité, changez sa classe ou le prédicat d’une relation, supprimez ce qui est faux, puis « Relancer avec ces corrections ». Une correction de prédicat peut devenir un exemple de la relation.' },
  { target: 'theme', title: 'Thème', text: 'Sombre comme l’explorateur, ou clair : le choix est mémorisé sur ce poste.' },
]
import OntologyMini from './OntologyMini'
import TestComparison, { RecordedAnswers } from './TestComparison'
import LecturePane, {
  action, editHead, editLabel, editWin, entryOf, field, pill, statusLabel, tool, when,
  type LecturePaneHandle, type PaneState, type Revision, type VersionEntry,
} from './LecturePane'
import {
  Ontology,
  classColors,
  diffOntologies,
  isDiffEmpty,
  validateOntology,
  type ResearchQuestion,
  lectureTitle,
} from '@/lib/ontology/schema'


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

interface EvalAggregate {
  revision: string; passages: number; conformes: number; taux_conformite: number
  entites_moy: number; relations_moy: number; violations_moy: number; kgCO2eq_moy: number
  violations_par_relation: Record<string, number>; predicats_hors_ontologie: Record<string, number>
  classes_hors_ontologie: Record<string, number>; documents: string[]
  questions?: Record<string, QuestionAggregate>; dataset_revisions?: string[]
  questions_lexical_moy?: number | null; questions_semantique_moy?: number | null; questions_taux_insuffisant?: number | null
}

export default function OntologyEditor({
  initial,
  versions,
  onLoadVersion,
}: {
  initial: Ontology
  versions: VersionEntry[]
  onLoadVersion: (version: string) => Promise<Ontology>
}) {
  const testRef = useRef<HTMLElement | null>(null)
  const questionsRef = useRef<HTMLElement | null>(null)
  // Ouvre le tiroir « Reglages » puis y amene le bloc voulu (le tiroir replie n'a pas de geometrie).
  const reveal = (r: React.RefObject<HTMLElement | null>) => {
    setLeftOpen(true)
    requestAnimationFrame(() => r.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  // Tiroir gauche (versions, puis reglages) : ferme par defaut, Echap le referme.
  const [leftOpen, setLeftOpen] = useState(false)
  // Vue Evaluer : sous-onglet affiche et tiroir de detail du dernier test.
  const [evalTab, setEvalTab] = useState<'test' | 'reponses' | 'evaluations'>('test')
  const [detailOpen, setDetailOpen] = useState(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setLeftOpen(false); setDetailOpen(false) } }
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


  // Volets de lecture : A toujours monte, B le temps d'une comparaison. Chaque volet garde son etat
  // (ontologie, selection, enregistrements) et en remonte ici un reflet, pour le tiroir « Lectures »,
  // le bandeau de differences et la vue Confronter, qui lit la lecture A.
  const paneARef = useRef<LecturePaneHandle | null>(null)
  const paneBRef = useRef<LecturePaneHandle | null>(null)
  const [stateA, setStateA] = useState<PaneState>({
    onto: initial, dirty: false, history: [], historyLoading: true, viewing: null, neverSaved: false, loading: null, hasSelection: false,
  })
  // `key` : chaque comparaison ouverte depuis la page monte un volet B neuf.
  const [paneB, setPaneB] = useState<{ initial: Ontology; key: number } | null>(null)
  const [stateB, setStateB] = useState<PaneState | null>(null)
  // Volet ou l'on a clique en dernier : le clavier agit sur lui, « ouvrir » ouvre dans lui.
  const [active, setActive] = useState<'a' | 'b'>('a')
  const onto = stateA.onto
  const ontoB = paneB ? stateB?.onto ?? paneB.initial : null
  const cur = active === 'b' && stateB ? stateB : stateA
  const loadingVersion = stateA.loading
  // Versions de cette session absentes de la liste servie au chargement : brouillons
  // derives (draft = leur contenu, rien n'est encore sur le serveur) et versions
  // enregistrees depuis. Sans cela, ouvrir une autre version effacait le brouillon.
  // Partagees par les deux volets : un « Deriver » fait dans B apparait dans la liste des lectures.
  // ponytail: memoire de l'onglet seulement ; un rechargement perd les brouillons non enregistres.
  const [local, setLocal] = useState<Record<string, { entry: VersionEntry; draft?: Ontology }>>({})
  const registerDraft = (entry: VersionEntry, draft?: Ontology) =>
    setLocal((l) => ({ ...l, [entry.version]: draft ? { entry, draft } : { entry } }))
  // Messages de la page (questions, evaluation, comparaison) ; ceux d'une lecture s'affichent dans son volet.
  const [message, setMessage] = useState<string | null>(null)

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
  // Evaluations de la lecture A (vue Confronter). L'historique des enregistrements est tenu par chaque volet.
  const refreshEvaluations = async (version: string) => {
    try {
      const ev = await fetch(`/api/ontology/${version}/evaluations`, { cache: 'no-store' }).then((r) => r.json())
      // Reponse d'une version quittee entre-temps : elle ecraserait les evaluations de la version ouverte.
      if (versionRef.current !== version) return
      setEvaluations(ev.par_revision ?? [])
      setRuns(ev.runs ?? [])
    } catch { if (versionRef.current === version) { setEvaluations([]); setRuns([]) } }
  }
  const versionRef = useRef(onto.version)
  useEffect(() => { versionRef.current = onto.version; refreshEvaluations(onto.version) }, [onto.version])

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
  const B = mode === 'construire' ? '' : 'hidden'
  const E = mode === 'evaluer' ? '' : 'hidden'
  const known = new Set(versions.map((v) => v.version))
  const sessionVersions = Object.values(local).map((l) => l.entry)
  if (!local[onto.version]) sessionVersions.push(entryOf(onto))
  const versionList = [
    ...sessionVersions.filter((e) => !known.has(e.version))
      .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true })),
    ...[...versions].reverse(),
  ]
  const latestVersion = versions[versions.length - 1]?.version
  // « normatif-effectif · Arthur · v1.6 » : le nom et l'auteur d'une lecture avant son numero. Les lectures
  // ouvertes suivent la saisie en cours, les autres leur dernier libelle connu.
  const entryFor = (version: string) => local[version]?.entry ?? versions.find((v) => v.version === version)
  const titleOf = (version: string) => {
    const open = version === onto.version ? onto : version === ontoB?.version ? ontoB : null
    return open
      ? lectureTitle(version, open.label, open.author ?? entryFor(version)?.author)
      : lectureTitle(version, entryFor(version)?.label, entryFor(version)?.author)
  }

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

  // --- volets --------------------------------------------------------------
  /**
   * Ferme la comparaison. Un brouillon jamais enregistre ouvert en B est mis de cote tel quel ;
   * sinon on demande avant de perdre des modifications non enregistrees. Faux si l'on renonce.
   */
  const closeCompare = (): boolean => {
    if (!paneB) return true
    if (stateB && local[stateB.onto.version]?.draft) registerDraft(entryOf(stateB.onto), stateB.onto)
    else if (stateB?.dirty && !window.confirm('Vous avez des modifications non enregistrees dans la lecture B. Elles seront perdues. Continuer ?')) return false
    setPaneB(null)
    setStateB(null)
    setActive('a')
    return true
  }

  /** Ouvre une lecture dans un volet ; le volet demande lui-meme avant de perdre ses modifications. */
  const openIn = (pane: 'a' | 'b', version: string) => {
    if (pane === 'b' && paneB) return paneBRef.current?.open(version)
    // La meme lecture ne peut pas etre des deux cotes : l'ouvrir en A ferme la comparaison.
    if (ontoB?.version === version && !closeCompare()) return
    return paneARef.current?.open(version)
  }

  /** « comparer » : ouvre la lecture dans le volet B, a cote de A. */
  const compare = async (version: string) => {
    if (version === onto.version) return
    if (paneB) { paneBRef.current?.open(version); return }
    try {
      setPaneB({ initial: local[version]?.draft ?? await onLoadVersion(version), key: Date.now() })
    } catch (e) {
      setMessage(String(e))
    }
  }
  /** Un enregistrement anterieur de la lecture A, en B : meme lecture, donc en lecture seule. */
  const compareRevision = async (rev: Revision) => {
    try {
      const res = await fetch(`/api/ontology/${rev.version}/history/${rev.revision}`)
      if (!res.ok) throw new Error(`Enregistrement ${rev.revision} illisible (HTTP ${res.status}).`)
      const old: Ontology = await res.json()
      if (!closeCompare()) return
      setPaneB({ initial: old, key: Date.now() })
    } catch (e) {
      setMessage(String(e instanceof Error ? e.message : e))
    }
  }

  // Quitter la page (lien « Graphe », fermeture, rechargement) avec des modifications non enregistrees
  // dans l'un des volets : le navigateur demande confirmation. Ecouteur pose une fois, etat lu par une ref.
  const unsaved = useRef(false)
  unsaved.current = stateA.dirty || !!stateB?.dirty
  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => { if (unsaved.current) e.preventDefault() }
    window.addEventListener('beforeunload', listener)
    return () => window.removeEventListener('beforeunload', listener)
  }, [])

  // La comparaison s'ouvre ou se ferme : le volet A change de largeur, on recadre son schema
  // (le volet B se cadre de lui-meme a son premier dessin).
  const comparing = !!paneB
  const wasComparing = useRef(comparing)
  useEffect(() => {
    if (wasComparing.current === comparing) return
    wasComparing.current = comparing
    const t = setTimeout(() => paneARef.current?.fit(), 100)
    return () => clearTimeout(t)
  }, [comparing])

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
    else if (a && versionList.some((v) => v.version === a)) { nextB.current = { a, b }; openIn('a', a) }
  }
  useEffect(() => {
    const listener = () => onPop.current()
    window.addEventListener('popstate', listener)
    return () => window.removeEventListener('popstate', listener)
  }, [])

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
        await refreshEvaluations(onto.version)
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

  const diff = useMemo(
    () => (ontoB ? diffOntologies(ontoB, onto) : null),
    [ontoB, onto],
  )

  // Ce que les deux lectures partagent ou non, par noms identiques (pas d'appariement approximatif).
  // Recalcule en direct depuis l'etat courant des deux volets.
  const cmp = useMemo(() => {
    if (!ontoB) return null
    const split = (a: string[], b: string[]) => ({
      onlyA: a.filter((x) => !b.includes(x)), both: a.filter((x) => b.includes(x)), onlyB: b.filter((x) => !a.includes(x)),
    })
    return {
      classes: split(onto.classes.map((c) => c.name), ontoB.classes.map((c) => c.name)),
      relations: split(onto.relations.map((r) => r.name), ontoB.relations.map((r) => r.name)),
    }
  }, [ontoB, onto])

  const paneProps = {
    versions, versionList, drafts: local, onDraft: registerDraft, onLoadVersion,
    author, onAuthor: rememberAuthor, visible: mode === 'construire',
  }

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
        <AppNav current={mode} onNavigate={setMode} />
      </div>
    </header>

    {/* Barre secondaire (vue Confronter) : les lectures A et B. En vue « Ma lecture », l'en-tete de chaque volet en tient lieu. */}
    <div className={`relative z-20 shrink-0 border-b border-stone-300 bg-stone-100 px-4 py-2 ${E}`}>
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-tour="version">
        <span className="text-xs font-semibold">A :</span>
        <select aria-label="Lecture A" title={onto.source || undefined} className={`${field} w-64`} value={onto.version}
          onChange={(e) => openIn('a', e.target.value)} disabled={testing || !!loadingVersion}>
          {versionList.map((v) => (
            <option key={v.version} value={v.version}>{titleOf(v.version)} ({statusLabel(v.status)})</option>
          ))}
        </select>
        <span className={`${pill} ${readOnly ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
          {readOnly ? 'publiée' : 'brouillon'}
        </span>
        <button type="button" className={`${tool} bg-[var(--field)]`} aria-label="Inverser les lectures A et B" title="Inverser A et B"
          disabled={!compareTo || testing || !!loadingVersion}
          onClick={() => { nextB.current = { a: compareTo, b: onto.version }; openIn('a', compareTo) }}>⇄</button>
        <span className="text-xs font-semibold">B :</span>
        <select aria-label="Lecture B" className={`${field} w-64`} value={compareTo}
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

    {/* Message de la page : rien en temps normal. */}
    {message && (
      <div className="shrink-0 border-b border-stone-300 px-4 py-1.5 text-sm">
        <p role="status" className="flex items-start gap-2 rounded bg-stone-100 px-3 py-1.5 text-stone-700">
          <span className="flex-1">{message}</span>
          <button type="button" onClick={() => setMessage(null)} aria-label="Fermer le message" className="text-stone-500 hover:text-stone-900">✕</button>
        </p>
      </div>
    )}
    <div className="relative flex min-h-0 flex-1">
      {/* Tiroir gauche, replie par defaut : un bouton sur le bord l'ouvre. */}
      <button type="button" onClick={() => setLeftOpen((o) => !o)} aria-expanded={leftOpen} aria-controls="tiroir-gauche" data-tour={mode === 'construire' ? 'versions' : 'reglages'}
        className={`flex w-8 shrink-0 items-center justify-center border-r border-stone-300 text-xs tracking-wide hover:bg-stone-100 hover:text-stone-900 ${leftOpen ? 'bg-stone-100 text-stone-900' : 'text-stone-700'}`}>
        {/* Bloc vertical centre par le bouton, sans retour a la ligne : le libelle ne depend plus de la largeur du bord. */}
        <span className="block rotate-180 whitespace-nowrap font-medium [writing-mode:vertical-rl]">{mode === 'construire' ? 'Lectures' : 'Réglages'}</span>
      </button>
      <aside id="tiroir-gauche" aria-label={mode === 'construire' ? 'Lectures' : 'Réglages'}
        className={`${leftOpen ? '' : 'hidden'} absolute inset-y-0 left-8 z-20 w-[min(23rem,calc(100%-2rem))] shrink-0 overflow-y-auto border-r border-stone-300 bg-[var(--card)] p-4 shadow-xl lg:static lg:shadow-none`}>
        <section className={B}>
          <div className={editHead}>
            <h3 className="text-base font-semibold">Lectures</h3>
            <button type="button" onClick={() => setLeftOpen(false)} aria-label="Fermer le tiroir" className="ml-auto px-2 text-xl leading-none text-stone-500 hover:text-stone-900">✕</button>
          </div>
          <button type="button" onClick={() => (active === 'b' ? paneBRef : paneARef).current?.derive()} title="Crée un brouillon à votre nom à partir de la lecture ouverte"
            className="mb-3 w-full rounded-md bg-stone-900 px-3 py-2 text-sm font-semibold text-[var(--on-ink)] hover:bg-stone-700">
            Créer ma lecture à partir de celle-ci
          </button>
          <ul className="space-y-2 text-xs">
            {versionList.map((v) => {
              const inA = v.version === onto.version
              const inB = v.version === ontoB?.version
              // La ligne mise en avant est la lecture du volet actif.
              const open = active === 'b' && paneB ? inB : inA
              const busy = !!stateA.loading || !!stateB?.loading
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
                      {/* Une lecture ne s'ouvre que d'un cote : ni « comparer » ni « ouvrir » sur celles des volets. */}
                      {inA || inB ? (
                        <span className={`${pill} ${open ? 'bg-stone-900 text-[var(--on-ink)]' : 'bg-stone-200 text-stone-700'}`}>
                          {paneB ? `ouverte en ${[inA && 'A', inB && 'B'].filter(Boolean).join(' et ')}` : 'ouverte'}
                        </span>
                      ) : (
                        <>
                          <button type="button" className={action} disabled={busy} title="Ouvre cette lecture en B, à côté de la lecture A"
                            onClick={() => compare(v.version)}>comparer</button>
                          <button type="button" className={`${action} border-stone-900 font-medium`} disabled={busy}
                            title={paneB ? `Ouvre cette lecture dans le volet actif (${active === 'b' ? 'B' : 'A'})` : undefined}
                            onClick={() => openIn(active, v.version)}>{cur.loading === v.version ? '…' : 'ouvrir'}</button>
                        </>
                      )}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
          <h4 className={`mt-4 ${editLabel}`}>Enregistrements de {paneB ? `${active === 'b' ? 'B' : 'A'} : ` : ''}{titleOf(cur.onto.version)}</h4>
          <div className="text-xs border-t border-stone-200 px-2 py-2">
            {cur.historyLoading && !cur.history.length && <p className="text-stone-500">Chargement des enregistrements…</p>}
            {!cur.historyLoading && !cur.history.length && <p className="text-stone-500">Aucun enregistrement.</p>}
            <ol className="ml-1.5 space-y-3 border-l border-stone-200">
              {cur.history.map((h, i) => {
                const shown = h.revision === (cur.viewing?.revision ?? cur.onto.revision)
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
                        {/* Comparer un enregistrement le place en B, face a la lecture A : sans objet depuis le volet B. */}
                        {active === 'a' && <button type="button" className={action} onClick={() => compareRevision(h)}>comparer</button>}
                        <button type="button" className={`${action} border-stone-900 font-medium`}
                          onClick={() => (active === 'b' ? paneBRef : paneARef).current?.restore(h)}>restaurer</button>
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

      {/* Vue « Ma lecture » : un volet de lecture, ou deux cote a cote le temps d'une comparaison.
          Le volet A garde sa place dans l'arbre : son schema n'est pas remonte quand B apparait ou disparait. */}
      <div className={`relative min-w-0 flex-1 overflow-hidden ${B}`}>
        <div className="absolute inset-0 flex flex-col">
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <LecturePane ref={paneARef} initial={initial} {...paneProps}
              letter={paneB ? 'A' : undefined} active={active === 'a'} onActivate={() => setActive('a')} onState={setStateA}
              otherVersion={ontoB?.version} only={cmp?.classes.onlyA} locked={testing} />
            {paneB && ontoB && (
              <div className="flex min-h-0 min-w-0 flex-1 border-t border-stone-300 lg:border-l lg:border-t-0">
                <LecturePane key={paneB.key} ref={paneBRef} initial={paneB.initial} {...paneProps}
                  letter="B" active={active === 'b'} onActivate={() => setActive('b')} onState={setStateB}
                  otherVersion={onto.version} only={cmp?.classes.onlyB} frozen={ontoB.version === onto.version}
                  actions={<>
                    <button type="button" className={action} disabled={ontoB.version === onto.version}
                      title={ontoB.version === onto.version ? 'Un enregistrement de la même lecture : rien à confronter' : 'Ouvre la vue Confronter avec cette lecture en B'}
                      onClick={() => { setCompareTo(ontoB.version); setMode('evaluer') }}>Confronter sur un extrait →</button>
                    <button type="button" className={action} onClick={closeCompare}>fermer</button>
                  </>} />
              </div>
            )}
          </div>
          {paneB && cmp && (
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
              paneARef.current?.mutate((d) => {
                const r = d.relations.find((r) => r.name === name)
                if (r) r.exemple = r.exemple ? `${r.exemple}\n${text}` : text
              })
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
                    hint={onto.revision ? `${onto.author || 'anonyme'}, ${onto.revision.slice(0, 15)}` : "enregistrez le brouillon (vue « Ma lecture », en-tête de la lecture) : une mesure se rattache a une revision"} />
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
        <span>{paneB ? `${active === 'b' ? 'B' : 'A'} : ` : ''}{cur.onto.classes.length} classe(s) · {cur.onto.relations.length} relation(s)</span>
        {cur.hasSelection && <span>Suppr pour retirer la sélection</span>}
        <span className="ml-auto hidden md:inline">
          {!cur.viewing && !cur.neverSaved && (cur.onto.saved_at
            ? <>dernier enregistrement : {cur.onto.author || 'anonyme'}, {when(cur.onto.saved_at)} · </>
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
