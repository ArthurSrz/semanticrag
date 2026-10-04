import { NextResponse } from 'next/server'
import { readOntology } from '@/lib/ontology/storage'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ version: string }> },
) {
  const { version } = await params
  if (!/^[0-9]+(\.[0-9]+)*$/.test(version)) {
    return NextResponse.json({ error: `version invalide : ${version}` }, { status: 400 })
  }
  const onto = await readOntology(version)
  if (!onto) {
    return NextResponse.json({ error: `ontologie v${version} introuvable` }, { status: 404 })
  }
  return NextResponse.json(onto)
}
