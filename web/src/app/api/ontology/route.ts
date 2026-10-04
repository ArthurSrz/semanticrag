import { NextResponse } from 'next/server'
import { promises as fs } from 'fs'
import path from 'path'
import { ONTOLOGY_DIR, VERSION_RE, ontologyPath, listVersions, writeOntology } from '@/lib/ontology/storage'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({ versions: await listVersions() })
}

export async function POST(request: Request) {
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'corps JSON invalide' }, { status: 400 })
  }

  const version = String(body.version ?? '')
  if (!VERSION_RE.test(version)) {
    return NextResponse.json(
      { error: `version invalide : « ${version} »` },
      { status: 400 },
    )
  }

  // Instance deployee : l'API Flask garde l'ontologie sur son volume.
  const remote = await writeOntology(body)
  if ('ok' in remote) return NextResponse.json({ ok: true, version, revision: remote.revision })
  if (remote.status) return NextResponse.json({ error: remote.error }, { status: remote.status })

  let target: string
  try {
    target = ontologyPath(version)
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 400 })
  }

  // Une version stabilisee est un point de reference : on ne la reecrit pas.
  try {
    const existing = JSON.parse(await fs.readFile(target, 'utf-8'))
    if (existing.status === 'stable' && body.status === 'stable') {
      return NextResponse.json(
        {
          error: `la version ${version} est deja stabilisee ; derivez-en une nouvelle`,
        },
        { status: 409 },
      )
    }
  } catch {
    // Version inexistante : creation normale.
  }

  try {
    await fs.mkdir(ONTOLOGY_DIR, { recursive: true })
    await fs.writeFile(target, JSON.stringify(body, null, 2) + '\n', 'utf-8')
  } catch (e) {
    return NextResponse.json(
      {
        error:
          "ecriture impossible — le systeme de fichiers est probablement en " +
          "lecture seule (deploiement Vercel). Definissez ONTOLOGY_DIR sur un " +
          'volume inscriptible.',
        detail: String(e),
      },
      { status: 500 },
    )
  }

  return NextResponse.json({ ok: true, version, path: target })
}
