import { NextRequest, NextResponse } from 'next/server'

// Schéma instancié du corpus (classes et triples comptés par document), sans les chunks.
const CORPUS_GENRE = process.env.NEXT_PUBLIC_CORPUS_GENRE ?? 'Ecoscience'
const RECONCILIATION_API_URL = process.env.NEXT_PUBLIC_RECONCILIATION_API_URL || 'https://api-production-2979.up.railway.app'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const params = new URLSearchParams()
  const books = new URL(request.url).searchParams.get('books')
  if (books) params.append('books', books)
  if (CORPUS_GENRE) params.append('genre', CORPUS_GENRE)
  try {
    const response = await fetch(`${RECONCILIATION_API_URL}/graph/schema?${params}`, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error(`API returned ${response.status}`)
    return NextResponse.json(await response.json())
  } catch (error) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}
