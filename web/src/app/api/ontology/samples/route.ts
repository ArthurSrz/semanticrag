import { NextResponse } from 'next/server'
import { ONTOLOGY_API_URL } from '@/lib/ontology/storage'

export const dynamic = 'force-dynamic'

/** Documents du corpus disposant de chunks, utilisables comme echantillon de test. */
export async function GET() {
  if (!ONTOLOGY_API_URL) return NextResponse.json({ documents: [] })
  try {
    const res = await fetch(`${ONTOLOGY_API_URL}/api/ontology/samples`, { cache: 'no-store' })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch (e) {
    return NextResponse.json({ documents: [], error: String(e) }, { status: 502 })
  }
}
