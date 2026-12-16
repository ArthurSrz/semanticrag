import { listVersions, readOntology } from '@/lib/ontology/storage'
import { Ontology } from '@/lib/ontology/schema'
import OntologyEditorClient from './OntologyEditorClient'

export const dynamic = 'force-dynamic'

/**
 * Page de l'atelier d'ontologie.
 *
 * La version demandee dans l'adresse (`?a=1.6`), sinon la derniere, est chargee cote
 * serveur : l'equipe arrive directement sur son schema, et un lien ouvre la bonne lecture.
 * L'en-tete, le theme et la mise en page plein ecran sont rendus par l'editeur lui-meme.
 */
export default async function OntologiePage({ searchParams }: { searchParams: Promise<{ a?: string | string[] }> }) {
  const versions = await listVersions()
  const { a } = await searchParams
  const wanted = versions.find((v) => v.version === a) ?? versions[versions.length - 1]

  const initial = wanted ? ((await readOntology(wanted.version)) as Ontology | null) : null

  if (!initial) {
    return (
      <main className="min-h-screen bg-stone-50 p-8 text-stone-900 ">
        <h1 className="mb-4 text-2xl font-semibold">Editeur d&apos;ontologie</h1>
        <p className="text-stone-600">
          Aucune ontologie trouvee. Placez un fichier <code>v1.1.json</code> dans
          le repertoire designe par <code>ONTOLOGY_DIR</code> (par defaut{' '}
          <code>enssib/ontology/</code>).
        </p>
      </main>
    )
  }

  return <OntologyEditorClient initial={initial} versions={versions} />
}
