'use client'

/**
 * Volet de lecture : une lecture ouverte et tout ce qui sert a la travailler. Son schema d3 editable,
 * sa barre flottante, son tiroir d'edition, son en-tete (nom, version, statut, Deriver, enregistrer,
 * publier) et l'historique de ses enregistrements.
 *
 * La page en monte un (cas normal) ou deux cote a cote (comparaison) : chaque volet garde son etat,
 * et en remonte un reflet a la page (`onState`) pour ce qui reste commun : tiroir « Lectures »,
 * bandeau de differences, vue Confronter. Un seul volet est actif au clavier.
 *
 * Le canvas reprend le force-layout d3 deja present dans le projet (GraphVisualizationD3), mais sur
 * le schema et non sur les instances : un noeud est une CLASSE, une arete un TYPE de relation.
 */

import { downloadSvg, downloadSvgAsPng, downloadText, stamp } from '@/lib/utils/download'
import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import * as d3 from 'd3'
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
  validateOntology,
  defaultLabel,
  ontologyName,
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

export interface Revision {
  revision: string; version: string; status: string; author: string; saved_at: string; message: string
  classes: number; relations: number
}

const PROPERTY_TYPES: PropertyType[] = ['texte', 'enum', 'date', 'booleen', 'reel', 'liste', 'reference']

const WIDTH = 900
const HEIGHT = 560
const R = 46

export type VersionEntry = { version: string; label: string; status: string; parent?: string | null; author?: string | null }
export const entryOf = (o: Ontology): VersionEntry => ({ version: o.version, label: o.label, status: o.status, parent: o.parent, author: o.author })

export const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })
}
export const statusLabel = (status: string) => (status === 'stable' ? 'publiée' : 'brouillon')

// Classes partagees avec la page (tiroirs, barre secondaire).
export const pill = 'rounded-sm px-1.5 py-0.5 text-[11px] font-medium tracking-wide'
export const tool = 'flex h-8 items-center gap-1.5 rounded-md border border-stone-300 px-2.5 text-xs hover:bg-stone-100 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500'
export const field = 'h-8 min-w-0 max-w-[16rem] rounded-md border border-stone-300 bg-[var(--field)] px-2 text-xs disabled:opacity-60'
export const action = 'min-h-[36px] rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1 hover:border-stone-500 hover:bg-stone-50 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500 sm:min-h-0'
// Tiroir droit : par-dessus le schema (il ne le pousse pas : le schema ne doit pas bouger sous le
// curseur quand on clique une classe).
export const editWin = 'absolute inset-y-0 right-0 z-20 w-[min(24rem,100%)] overflow-y-auto border-l border-stone-300 bg-[var(--card)] p-4 shadow-xl'
export const editHead = 'mb-3 flex items-center gap-2 border-b border-stone-200 pb-2'
export const editLabel = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500'
// Boutons de la barre flottante du schema.
const float = 'flex h-8 items-center gap-1.5 rounded-md border px-2.5 shadow-sm disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500'
const floatIdle = 'border-stone-300 bg-[var(--card)] hover:border-stone-500'

/** Reflet de l'etat du volet, remonte a la page a chaque changement. */
export interface PaneState {
  onto: Ontology
  /** Modifications en attente d'enregistrement. */
  dirty: boolean
  history: Revision[]
  historyLoading: boolean
  /** Ancien enregistrement affiche a la place du dernier (null : on regarde la tete). */
  viewing: Revision | null
  neverSaved: boolean
  /** Version en cours d'ouverture. */
  loading: string | null
  /** Une classe ou une relation est selectionnee et peut etre supprimee au clavier. */
  hasSelection: boolean
}

/** Ce que la page peut demander au volet. */
export interface LecturePaneHandle {
  open: (version: string) => Promise<void>
  derive: () => void
  restore: (rev: Revision) => Promise<void>
  mutate: (fn: (draft: Ontology) => void) => void
  fit: () => void
}

export default function LecturePane({
  ref,
  initial,
  letter,
  active,
  visible,
  onActivate,
  onState,
  versions,
  versionList,
  drafts,
  onDraft,
  onLoadVersion,
  author,
  onAuthor,
  otherVersion,
  only,
  frozen = false,
  locked = false,
  actions,
}: {
  ref?: Ref<LecturePaneHandle>
  initial: Ontology
  /** Lettre du volet, pendant une comparaison seulement. */
  letter?: 'A' | 'B'
  /** Volet actif : le seul a repondre a Suppr, Retour arriere et Echap. */
  active: boolean
  /** Faux quand la vue « Ma lecture » est masquee : pas de suppression au clavier. */
  visible: boolean
  onActivate: () => void
  onState: (state: PaneState) => void
  /** Lectures connues du serveur au chargement de la page. */
  versions: VersionEntry[]
  /** Les memes, plus celles de la session (brouillons derives, enregistrements recents). */
  versionList: VersionEntry[]
  /** Brouillons de session, partages par les volets (tenus par la page). */
  drafts: Record<string, { entry: VersionEntry; draft?: Ontology }>
  onDraft: (entry: VersionEntry, draft?: Ontology) => void
  onLoadVersion: (version: string) => Promise<Ontology>
  author: string
  onAuthor: (author: string) => void
  /** Lecture ouverte dans l'autre volet : on ne peut pas l'ouvrir ici. */
  otherVersion?: string
  /** Classes que l'autre lecture n'a pas : contour pointille. */
  only?: string[]
  /** Enregistrement anterieur de la lecture ouverte dans l'autre volet : lecture seule. */
  frozen?: boolean
  /** Changement de lecture suspendu (test en cours sur cette lecture). */
  locked?: boolean
  /** Boutons de la page ajoutes a l'en-tete du volet. */
  actions?: ReactNode
}) {
  // Deux volets, deux schemas : les identifiants (marqueur de fleche, champs) sont propres au volet.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const arrowId = `arrow-${uid}`
  const svgRef = useRef<SVGSVGElement | null>(null)
  const barRef = useRef<HTMLDivElement | null>(null)
  const simRef = useRef<d3.Simulation<SimClass, undefined> | null>(null)
  // Le graphe est redessiné à chaque sélection : le cadrage est conservé d'un dessin à l'autre.
  const zoomTransformRef = useRef<d3.ZoomTransform | null>(null)
  const fitRef = useRef<() => void>(() => {})
  // Vrai tant que la vue est celle du dernier cadrage (ni zoom ni deplacement a la main depuis) :
  // le schema est alors recadre quand son volet change de taille (tiroir, comparaison, fenetre).
  const autoFit = useRef(false)
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let first = true
    let hidden = false
    const observer = new ResizeObserver(([entry]) => {
      clearTimeout(timer)
      // Volet masque (vue Confronter) : rien a cadrer.
      if (!entry.contentRect.width || !entry.contentRect.height) { hidden = true; first = false; return }
      // Le premier appel est l'observation initiale, pas un changement de taille.
      if (first) { first = false; return }
      // Schema dessine pendant que la vue etait masquee : il n'a jamais pu etre cadre.
      const revealed = hidden && !zoomTransformRef.current
      hidden = false
      if (!autoFit.current && !revealed) return
      timer = setTimeout(() => fitRef.current(), 150)
    })
    observer.observe(el)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [])
  const [hideOrphans, setHideOrphans] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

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
  const [saving, setSaving] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  // La meme fenetre sert a enregistrer le brouillon ou a publier (figer) la lecture.
  const [publishing, setPublishing] = useState(false)
  const [loadingVersion, setLoadingVersion] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  // Ancien enregistrement affiche a la place du dernier (null : on regarde la tete).
  const [viewing, setViewing] = useState<Revision | null>(null)
  // Etat de reference pour savoir si des modifications seraient perdues en changeant d'affichage.
  const cleanRef = useRef(JSON.stringify(initial))
  const show = (o: Ontology) => { cleanRef.current = JSON.stringify(o); zoomTransformRef.current = null; autoFit.current = false; setOnto(o) }

  // Versionnage collaboratif : message par enregistrement, historique des revisions de la lecture.
  const [commitMessage, setCommitMessage] = useState('')
  const [conflict, setConflict] = useState<string | null>(null)
  const [history, setHistory] = useState<Revision[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const refreshHistory = async (version: string) => {
    setHistoryLoading(true)
    try {
      const h = await fetch(`/api/ontology/${version}/history`, { cache: 'no-store' }).then((r) => r.json())
      // Reponse d'une version quittee entre-temps : elle ecraserait l'historique de la version ouverte.
      if (versionRef.current !== version) return
      setHistory(h.revisions ?? [])
    } catch { if (versionRef.current === version) setHistory([]) } finally { if (versionRef.current === version) setHistoryLoading(false) }
  }
  const versionRef = useRef(onto.version)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { versionRef.current = onto.version; refreshHistory(onto.version) }, [onto.version])

  const colors = useMemo(() => classColors(onto), [onto])
  const issues = useMemo(() => validateOntology(onto), [onto])
  const errors = issues.filter((i) => i.severity === 'erreur')
  const readOnly = onto.status === 'stable' || frozen
  const lockedHint = frozen ? 'Enregistrement antérieur : dérivez-le pour le modifier' : 'Lecture publiée : dérivez-la pour la modifier'
  // Un brouillon tout juste derive n'est pas encore dans la liste du serveur.
  const neverSaved = !versions.some((v) => v.version === onto.version) && !history.length
  // Modifications en attente d'enregistrement (meme test que l'avertissement de sortie).
  const dirty = JSON.stringify(onto) !== cleanRef.current
  // « normatif-effectif · Arthur · v1.6 » : le nom et l'auteur d'une lecture avant son numero.
  const title = lectureTitle(onto.version, onto.label, onto.author ?? versionList.find((v) => v.version === onto.version)?.author)

  const selectedClass = onto.classes.find((c) => c.name === selected) ?? null
  const selectedRel = onto.relations.find((r) => r.name === selectedRelation) ?? null

  useEffect(() => {
    onState({ onto, dirty, history, historyLoading, viewing, neverSaved, loading: loadingVersion, hasSelection: !readOnly && !!(selected || selectedRelation) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onto, dirty, history, historyLoading, viewing, neverSaved, loadingVersion, readOnly, selected, selectedRelation])

  // --- mutations ----------------------------------------------------------
  const mutate = useCallback(
    (fn: (draft: Ontology) => void) => {
      if (readOnly) {
        setMessage(frozen
          ? `Enregistrement antérieur de la lecture v${onto.version} : dérivez-le pour le modifier.`
          : `La lecture v${onto.version} est publiée. Dérivez-en une nouvelle pour la modifier.`,
        )
        return
      }
      setOnto((prev) => {
        const draft = structuredClone(prev)
        fn(draft)
        return draft
      })
    },
    [readOnly, frozen, onto.version],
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
  // Le schema n'est redessine que si sa forme change : ses clics lisent la derniere version par une ref.
  const addRelationRef = useRef(addRelation)
  addRelationRef.current = addRelation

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

  // Clavier, pour le volet actif seulement. Echap : ferme la fenetre d'enregistrement et le menu
  // d'export, annule le mode « relation », sinon retire la selection. Suppr ou Retour arriere : retire
  // la classe ou la relation selectionnee, sauf pendant une saisie, en lecture seule ou hors de la vue
  // « Ma lecture ». L'ecouteur est pose une seule fois et lit le dernier rendu par une ref : reabonne
  // a chaque rendu, il pouvait manquer l'evenement.
  const onKey = useRef((_e: KeyboardEvent) => {})
  onKey.current = (e) => {
    if (!active) return
    if (e.key === 'Escape') {
      setSaveOpen(false); setExportOpen(false)
      if (pickSource || linkFrom) cancelLink()
      else { setSelected(null); setSelectedRelation(null) }
      return
    }
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    const el = document.activeElement
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return
    if (readOnly || !visible) return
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
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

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
      onDraft(entryOf(payload))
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
    return !dirty || window.confirm(`Vous avez des modifications non enregistrees${letter ? ` dans la lecture ${letter}` : ''}. Elles seront perdues. Continuer ?`)
  }

  const openVersion = async (version: string) => {
    // Un brouillon jamais enregistre est mis de cote tel quel, modifications comprises.
    if (drafts[onto.version]?.draft) onDraft(entryOf(onto), onto)
    else if (!confirmLeave()) return
    // Le serveur peut mettre plusieurs secondes a repondre : sans retour visible,
    // le clic semble perdu et l'on reclique.
    setLoadingVersion(version)
    try {
      const next = drafts[version]?.draft ?? await onLoadVersion(version)
      // L'historique affiche appartient a l'ancienne version tant que le nouveau n'est pas charge.
      if (next.version !== onto.version) setHistory([])
      show(next)
      setViewing(null)
      setMessage(null)
    } catch (e) {
      setMessage(String(e instanceof Error ? e.message : e))
    } finally {
      setLoadingVersion(null)
    }
  }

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

  const derive = () => {
    if (!confirmLeave()) return
    const draft = deriveDraft(onto, versionList.map((v) => v.version))
    onDraft(entryOf(draft), draft)
    setHistory([])
    show(draft)
    setViewing(null)
    setMessage(`Brouillon ${draft.version} derive de la v${onto.version}.`)
  }

  useImperativeHandle(ref, () => ({ open: openVersion, derive, restore: restoreRevision, mutate, fit: () => fitRef.current() }))

  // --- rendu d3 -----------------------------------------------------------
  // Le viewBox est inscrit dans l'element (meet) : la surface reellement visible, en unites du schema,
  // le deborde sur un axe. C'est elle qu'on cadre et qu'on exporte, pas le seul viewBox, sinon le
  // schema reste petit dans un volet etroit.
  const visibleBox = () => {
    const el = svgRef.current?.getBoundingClientRect()
    const s = el ? Math.min(el.width / WIDTH, el.height / HEIGHT) : 0
    const w = s ? el!.width / s : WIDTH, h = s ? el!.height / s : HEIGHT
    return { x: (WIDTH - w) / 2, y: (HEIGHT - h) / 2, w, h, scale: s || 1 }
  }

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
      .attr('id', arrowId).attr('viewBox', '0 -5 10 10').attr('refX', 9)
      .attr('refY', 0).attr('markerWidth', 7).attr('markerHeight', 7)
      .attr('orient', 'auto')
      .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', '#a8a29e')

    const g = svg.append('g')
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 2.5])
      .filter((e: Event) => e.type !== 'wheel' || (e as WheelEvent).ctrlKey || (e as WheelEvent).metaKey)
      // Le pincement du trackpad arrive en ctrl+molette : sans le facteur ×10 par défaut de d3, il reste doux.
      .wheelDelta((e: WheelEvent) => -e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002))
      .on('zoom', (e) => { g.attr('transform', e.transform); zoomTransformRef.current = e.transform; if (e.sourceEvent) autoFit.current = false })
    svg.call(zoom as never)
    if (zoomTransformRef.current) svg.call(zoom.transform as never, zoomTransformRef.current)

    // Cadre tout le schéma dans la vue.
    fitRef.current = () => {
      const box = g.node()?.getBBox()
      if (!box || !box.width || !box.height) return
      autoFit.current = true
      const view = visibleBox()
      // La barre flottante occupe le haut du schema (une ou deux lignes selon la largeur) : on cadre dessous.
      const bar = ((barRef.current?.offsetHeight ?? 32) + 16) / view.scale
      const k = Math.min(2.5, 0.9 * Math.min(view.w / box.width, (view.h - bar) / box.height))
      const t = d3.zoomIdentity.translate(WIDTH / 2, HEIGHT / 2 + bar / 2).scale(k)
        .translate(-(box.x + box.width / 2), -(box.y + box.height / 2))
      svg.transition().duration(500).call(zoom.transform as never, t)
    }

    const linkG = g.append('g')
    const linkPath = linkG.selectAll('path').data(links).join('path').attr('class', 'rel')
      .attr('fill', 'none')
      .style('stroke', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : '#a8a29e'))
      .attr('stroke-width', (d) => (d.relation.name === selectedRelation ? 2.5 : 1.4))
      .attr('marker-end', `url(#${arrowId})`)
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
          addRelationRef.current(from, d.name)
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
    const absent = new Set(only ?? [])
    svg.selectAll<SVGGElement, SimClass>('g.cls')
      .style('cursor', pickSource || linkFrom ? 'crosshair' : 'grab')
      .select('circle')
      // style et non attr : le dessin initial pose le contour en style, qui l'emporte sur l'attribut.
      .style('stroke', (d) => (d.name === selected ? 'rgb(var(--stone-900))' : d.name === linkFrom ? '#f59e0b' : absent.has(d.name) ? 'rgb(var(--stone-600))' : 'var(--card)'))
      // Comparaison en cours : contour pointille sur les classes que l'autre lecture n'a pas.
      .attr('stroke-dasharray', (d) => (absent.has(d.name) && d.name !== selected && d.name !== linkFrom ? '5 4' : null))
      .attr('stroke-width', (d) => (d.name === selected || d.name === linkFrom ? 4 : 2))
    svg.selectAll<SVGPathElement, SimLink>('path.rel')
      .style('stroke', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : '#a8a29e'))
      .attr('stroke-width', (d) => (d.relation.name === selectedRelation ? 2.5 : 1.4))
    svg.selectAll<SVGTextElement, SimLink>('text.rellabel')
      .style('fill', (d) => (d.relation.name === selectedRelation ? 'rgb(var(--stone-900))' : 'rgb(var(--stone-600))'))
      .attr('font-weight', (d) => (d.relation.name === selectedRelation ? 600 : 400))
  }, [selected, selectedRelation, linkFrom, pickSource, shape, hideOrphans, only])

  // --- interface ----------------------------------------------------------
  return (
    <div onPointerDownCapture={onActivate} onFocusCapture={onActivate}
      // Liseré du volet actif, pendant une comparaison seulement.
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${letter ? `border-t-2 ${active ? 'border-stone-900' : 'border-transparent'}` : ''}`}>
      {/* En-tete du volet : la lecture ouverte (nom, auteur, version, statut), Deriver, enregistrer, publier. */}
      <div className="relative z-30 shrink-0 border-b border-stone-300 bg-stone-100 px-4 py-2">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-tour="version">
          {letter && (
            <span title={active ? 'Volet actif : le clavier (Suppr, Échap) agit ici' : 'Cliquez dans ce volet pour le rendre actif'}
              className={`${pill} text-sm font-semibold ${active ? 'bg-stone-900 text-[var(--on-ink)]' : 'bg-stone-200 text-stone-700'}`}>{letter}</span>
          )}
          <input data-tour="nom" aria-label={letter ? `Nom de la lecture ${letter}` : 'Nom de ma lecture'} placeholder={readOnly ? 'sans nom' : 'nommer ma lecture'}
            title={readOnly ? (frozen ? lockedHint : 'Lecture publiée : son nom ne peut plus changer') : 'Nom de la lecture, affiché partout avant son auteur et son numéro. Entrée pour l’enregistrer.'}
            className="min-w-0 border-b border-dashed border-stone-400 bg-transparent font-semibold text-stone-900 placeholder:font-normal placeholder:italic placeholder:text-amber-700 focus:border-solid focus:border-stone-900 focus:outline-none disabled:border-transparent"
            size={Math.max(18, ontologyName(onto).length + 1)} disabled={readOnly} value={ontologyName(onto)}
            onChange={(e) => mutate((d) => { d.label = e.target.value || defaultLabel(d.version) })}
            // Entree enregistre le nom tout de suite, avec un message de revision automatique.
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || saving || !dirty) return
              e.currentTarget.blur()
              const name = ontologyName(onto).trim()
              save('brouillon', commitMessage.trim() || (name ? `Nom de l’ontologie : « ${name} »` : 'Nom de l’ontologie retiré'))
            }} />
          <select aria-label={letter ? `Lecture ouverte en ${letter}` : 'Lecture ouverte'} title={onto.source || undefined} className={`${field} w-40`} value={onto.version}
            onChange={(e) => openVersion(e.target.value)} disabled={locked || !!loadingVersion}>
            {versionList.map((v) => (
              <option key={v.version} value={v.version} disabled={v.version === otherVersion && v.version !== onto.version}>
                {v.version === onto.version
                  ? [(onto.author ?? v.author)?.trim(), `v${v.version}`].filter(Boolean).join(' · ')
                  : `${lectureTitle(v.version, v.label, v.author)} (${statusLabel(v.status)})`}
              </option>
            ))}
          </select>
          <span className={`${pill} ${onto.status === 'stable' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {statusLabel(onto.status)}
          </span>
          {frozen && <span className="text-xs italic text-stone-500">enregistrement{onto.saved_at ? ` du ${when(onto.saved_at)}` : ' antérieur'}, lecture seule</span>}
          {onto.parent && <span className="text-xs italic text-stone-500">dérivée de v{onto.parent}</span>}
          <button type="button" onClick={derive} className={`${tool} bg-[var(--field)]`} title="Créer ma lecture à partir de celle-ci">
            <span aria-hidden>⑂</span>Dériver
          </button>
          {issues.length > 0 && (
            <details className="relative text-xs">
              <summary className={`cursor-pointer ${errors.length ? 'text-red-700' : 'text-amber-700'}`}>
                {errors.length ? `${errors.length} erreur(s)` : ''}{errors.length && issues.length > errors.length ? ', ' : ''}
                {issues.length > errors.length ? `${issues.length - errors.length} avertissement(s)` : ''}
              </summary>
              <ul className="absolute left-0 top-full z-30 mt-2 max-h-64 w-[min(26rem,80vw)] space-y-1 overflow-y-auto border border-stone-300 bg-[var(--card)] p-3 text-sm shadow-xl">
                {issues.map((i, k) => (
                  <li key={k} className={i.severity === 'erreur' ? 'text-red-700' : 'text-amber-700'}>
                    {i.severity === 'erreur' ? '✕' : '!'} {i.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {loadingVersion && (
            <span role="status" className="animate-pulse text-xs text-stone-500">ouverture de v{loadingVersion}…</span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            {actions}
            <div className="relative flex flex-shrink-0 items-center gap-2" data-tour="enregistrer">
              <button type="button" onClick={() => { setSaveOpen((o) => publishing || !o); setPublishing(false) }} disabled={readOnly || saving}
                aria-label="Enregistrer le brouillon" aria-expanded={saveOpen && !publishing}
                title={readOnly ? lockedHint : dirty ? 'Enregistrer les modifications du brouillon' : 'Enregistrer le brouillon (aucune modification en attente)'}
                className={`${tool} relative bg-[var(--field)]`}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
                  <path d="M5 3h11l4 4v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path d="M8 3v6h7V3" /><rect x="7" y="13" width="10" height="8" />
                </svg>
                {dirty && !readOnly && <span aria-hidden className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500" />}
              </button>
              <button type="button" onClick={() => { setSaveOpen((o) => !publishing || !o); setPublishing(true) }}
                disabled={readOnly || saving || !!errors.length} aria-expanded={saveOpen && publishing}
                title={readOnly ? (frozen ? lockedHint : 'Lecture déjà publiée') : errors.length ? 'Corrigez les erreurs du schéma avant de publier' : 'Publier cette lecture : elle sera figée et les autres chercheurs pourront la confronter à la leur'}
                className="flex h-8 items-center rounded-md bg-stone-900 px-4 text-sm font-semibold text-[var(--on-ink)] hover:bg-stone-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500">
                Publier
              </button>
              {saveOpen && (
                <form role="dialog" aria-label={publishing ? 'Publier cette lecture' : 'Enregistrer ce brouillon'}
                  onSubmit={(e) => { e.preventDefault(); if (!commitMessage.trim()) return; setSaveOpen(false); save(publishing ? 'stable' : 'brouillon') }}
                  className="absolute right-0 top-full z-30 mt-2 w-80 max-w-[80vw] border border-stone-400 border-t-4 border-t-stone-900 bg-[var(--card)] p-4 text-sm shadow-xl">
                  {publishing && (
                    <p className="mb-3 text-stone-700">
                      Publier fige cette lecture : elle ne pourra plus être modifiée, seulement dérivée. Les autres chercheurs pourront la confronter à la leur.
                    </p>
                  )}
                  <label className={editLabel} htmlFor={`save-message-${uid}`}>Pourquoi cette révision ?</label>
                  <textarea id={`save-message-${uid}`} autoFocus required rows={3} value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)} placeholder="Ce qui change, et pourquoi"
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }}
                    className="mb-3 w-full rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1" />
                  <label className={editLabel} htmlFor={`save-author-${uid}`}>Votre nom</label>
                  <input id={`save-author-${uid}`} value={author} onChange={(e) => onAuthor(e.target.value)} placeholder="mémorisé sur ce poste"
                    className="mb-3 w-full rounded-sm border border-stone-300 bg-[var(--field)] px-2 py-1" />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" disabled={!commitMessage.trim() || (publishing && !!errors.length)}
                      className="rounded-sm bg-stone-900 px-3 py-1.5 text-[var(--on-ink)] hover:bg-stone-700 disabled:opacity-40">{publishing ? 'Publier' : 'Enregistrer'}</button>
                    <button type="button" onClick={() => setSaveOpen(false)} className="ml-auto underline">annuler</button>
                  </div>
                </form>
              )}
            </div>
          </div>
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
                Vous regardez : <strong>{title}</strong>,{' '}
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

      {/* Le schema remplit le reste du volet ; le tiroir d'edition s'ouvre par-dessus. */}
      <div className="relative min-h-0 flex-1 overflow-hidden" data-tour="schema">
        <svg ref={svgRef} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className={`absolute inset-0 h-full w-full bg-[var(--card)] transition-opacity ${loadingVersion ? 'opacity-40' : ''}`} />
        {/* Barre flottante : on ajoute la ou l'on dessine. */}
        <div ref={barRef} className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 text-xs" data-tour="edition">
          <button type="button" onClick={() => { cancelLink(); addClass() }} disabled={readOnly}
            title={readOnly ? lockedHint : 'Ajouter une classe au centre du schéma'}
            className={`${float} ${floatIdle}`}>
            <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-stone-700" />Classe
          </button>
          <button type="button" disabled={readOnly || onto.classes.length < 2} aria-pressed={pickSource || !!linkFrom}
            onClick={() => {
              if (pickSource || linkFrom) return cancelLink()
              // Une classe deja selectionnee sert de depart : il ne reste qu'a cliquer la cible.
              if (selected) setLinkFrom(selected); else setPickSource(true)
            }}
            title={readOnly ? lockedHint : 'Relier deux classes : cliquez le départ, puis la cible'}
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
                      const svg = svgRef.current
                      if (fmt === 'json') downloadText(JSON.stringify(onto, null, 2), name, 'application/json')
                      else if (svg) {
                        // On exporte ce que l'on voit : le viewBox est elargi a la surface visible le temps de la copie.
                        const view = visibleBox()
                        svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)
                        ;(fmt === 'svg' ? downloadSvg : downloadSvgAsPng)(svg, name)
                        svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`)
                      }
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

        {/* Tiroir droit : edition de la classe ou de la relation selectionnee. */}
        {visible && selectedClass && (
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

        {visible && selectedRel && (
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
    </div>
  )
}
