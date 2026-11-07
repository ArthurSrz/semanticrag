'use client'

/**
 * Registre d'affichage : la correspondance classe -> couleur -> libelle.
 *
 * Jusqu'ici la palette etait codee en dur dans la vue 3D, avec les sept types
 * du corpus litteraire. Une instance qui sert une autre ontologie (SemanticRag :
 * Acteur, Activite, Objet, Document, Temporalite) affichait tous ses noeuds en
 * gris. Le registre est derive de l'ontologie active quand il y en a une, et
 * retombe sur la palette par defaut sinon.
 */
import { useEffect, useState } from 'react'
import { Ontology, THESAURUS_CLASS, classColors } from './schema'

export interface DisplayRegistry {
  /** cle = type d'entite normalise (MAJUSCULES, sans ponctuation) -> libelle affiche */
  labels: Record<string, string>
  /** cle = libelle affiche -> couleur */
  colors: Record<string, string>
  legend: Array<{ label: string; color: string }>
  source: 'srag' | 'ontologie'
  version?: string
  /** l'ontologie active elle-même (classes, relations) quand le registre en est dérivé */
  ontology?: Ontology
}

const BOOK_COLOR = '#E8C872' // l'or des documents, une seule valeur dans toute l'interface
const COMMUNITY_COLOR = '#ff69b4'

export const BORGES_REGISTRY: DisplayRegistry = {
  labels: {
    PERSON: 'Personnes', GEO: 'Lieux', LOCATION: 'Lieux', EVENT: 'Événements',
    CONCEPT: 'Concepts', ORGANIZATION: 'Organisations', BOOK: 'Livres', COMMUNITY: 'Communautés',
  },
  colors: {
    Personnes: '#ff4757', Lieux: '#00d2d3', 'Événements': '#5352ed', Concepts: '#7bed9f',
    Organisations: '#ffa502', Livres: BOOK_COLOR, 'Communautés': COMMUNITY_COLOR,
  },
  legend: [
    { label: 'Personnes', color: '#ff4757' }, { label: 'Lieux', color: '#00d2d3' },
    { label: 'Événements', color: '#5352ed' }, { label: 'Concepts', color: '#7bed9f' },
    { label: 'Organisations', color: '#ffa502' }, { label: 'Livres', color: BOOK_COLOR },
    { label: 'Communautés', color: COMMUNITY_COLOR },
  ],
  source: 'srag',
}

/** Normalise un entity_type brut de Neo4j : nano-graphrag les met en MAJUSCULES, et
 *  certains arrivent entoures de guillemets ou de barres. */
export function normalizeType(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z_]/g, '')
    .toUpperCase()
}

export function registryFromOntology(onto: Ontology): DisplayRegistry {
  const palette = classColors(onto)
  // Les chunks de texte remontent comme voisins du document dans /graph/nodes ;
  // on les nomme plutot que de les laisser gris et anonymes.
  const labels: Record<string, string> = { BOOK: 'Documents', COMMUNITY: 'Communautés', CHUNK: 'Extraits' }
  const colors: Record<string, string> = { Documents: BOOK_COLOR, 'Communautés': COMMUNITY_COLOR, Extraits: '#9aa0a6' }
  const legend: DisplayRegistry['legend'] = []
  for (const c of onto.classes) {
    if (c.name === THESAURUS_CLASS) continue
    labels[normalizeType(c.name)] = c.name
    colors[c.name] = palette[c.name]
    legend.push({ label: c.name, color: palette[c.name] })
  }
  legend.push({ label: 'Documents', color: BOOK_COLOR })
  legend.push({ label: 'Extraits', color: '#9aa0a6' })
  return { labels, colors, legend, source: 'ontologie', version: onto.version, ontology: onto }
}

/**
 * Charge le registre de l'instance. Une instance Fiction garde la palette
 * Fiction sans appel reseau ; les autres lisent la derniere ontologie stable.
 */
export function useDisplayRegistry(): DisplayRegistry {
  const [registry, setRegistry] = useState<DisplayRegistry>(BORGES_REGISTRY)

  useEffect(() => {
    const genre = process.env.NEXT_PUBLIC_CORPUS_GENRE ?? 'Ecoscience'
    if (genre === 'Fiction') return
    let cancelled = false
    ;(async () => {
      try {
        const list = await fetch('/api/ontology').then((r) => r.json())
        const versions: Array<{ version: string; status: string }> = list.versions ?? []
        const chosen = [...versions].reverse().find((v) => v.status === 'stable') ?? versions[versions.length - 1]
        if (!chosen) return
        const onto: Ontology = await fetch(`/api/ontology/${chosen.version}`).then((r) => r.json())
        if (!cancelled && onto?.classes) setRegistry(registryFromOntology(onto))
      } catch {
        // Sans ontologie joignable, la palette par defaut reste le repli.
      }
    })()
    return () => { cancelled = true }
  }, [])

  return registry
}
