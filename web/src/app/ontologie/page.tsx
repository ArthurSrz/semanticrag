import { listVersions, readOntology } from '@/lib/ontology/storage'
import { Ontology } from '@/lib/ontology/schema'
import OntologyEditorClient from './OntologyEditorClient'

export const dynamic = 'force-dynamic'

/**
 * Page de l'editeur d'ontologie.
 *
 * La derniere version disponible est chargee cote serveur pour que l'equipe
 * arrive directement sur son schema, sans ecran de selection.
 */
export default async function OntologiePage() {
  const versions = await listVersions()
  const latest = versions[versions.length - 1]

  const initial = latest ? ((await readOntology(latest.version)) as Ontology | null) : null

  if (!initial) {
    return (
      <main className="min-h-screen bg-stone-50 p-8 text-stone-900 [color-scheme:light]">
        <h1 className="mb-4 text-2xl font-semibold">Editeur d&apos;ontologie</h1>
        <p className="text-stone-600">
          Aucune ontologie trouvee. Placez un fichier <code>v1.1.json</code> dans
          le repertoire designe par <code>ONTOLOGY_DIR</code> (par defaut{' '}
          <code>enssib/ontology/</code>).
        </p>
      </main>
    )
  }

  return (
    <main className="min-h-screen bg-[#f6f2ea] font-sans text-stone-900 [color-scheme:light]">
      <div className="mx-auto max-w-[1400px] p-6">
      <header className="mb-6 border-b-2 border-stone-900 pb-4">
        <div className="flex items-baseline justify-between text-xs uppercase tracking-[0.18em] text-stone-500">
          <span>Enssib · SemanticRAG</span>
          <a href="/" className="normal-case tracking-normal hover:text-stone-900">&larr; Retour au graphe</a>
        </div>
        <h1 className="mt-2 font-srag text-5xl font-medium tracking-tight text-stone-900">Ontologie</h1>
        {initial.source && (
          <p className="mt-1 font-srag text-lg italic text-stone-500">{initial.source}</p>
        )}
        <p className="mt-3 max-w-3xl font-srag text-lg leading-snug text-stone-700">
          Chaque classe est un type d&apos;entite que l&apos;extraction a le droit de
          produire, chaque fleche un predicat autorise. Modifier ce schema change
          ce que le graphe contiendra : stabilisez une version pour la figer, puis
          derivez-en une autre pour essayer une representation differente.
        </p>
      </header>
        <OntologyEditorClient initial={initial} versions={versions} />
      </div>
    </main>
  )
}
