'use client'

import OntologyEditor from '@/components/OntologyEditor'
import { Ontology } from '@/lib/ontology/schema'

/**
 * Enveloppe client : la page est un composant serveur, mais le chargement
 * d'une version pour comparaison doit se faire depuis le navigateur.
 */
export default function OntologyEditorClient({
  initial,
  versions,
}: {
  initial: Ontology
  versions: Array<{ version: string; label: string; status: string; parent?: string | null; author?: string | null }>
}) {
  const loadVersion = async (version: string): Promise<Ontology> => {
    const res = await fetch(`/api/ontology/${version}`)
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.error ?? `ontologie v${version} illisible`)
    }
    return res.json()
  }

  return (
    <OntologyEditor
      initial={initial}
      versions={versions}
      onLoadVersion={loadVersion}
    />
  )
}
