import { NextResponse } from 'next/server'
import { ONTOLOGY_ADMIN_KEY, ONTOLOGY_API_URL } from '@/lib/ontology/storage'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * Teste une ontologie (souvent un brouillon non enregistre) sur un extrait du
 * corpus. Proxy vers l'API Flask, qui detient les chunks et la cle Albert.
 */
export async function POST(request: Request) {
  if (!ONTOLOGY_API_URL) {
    return NextResponse.json(
      { error: "ONTOLOGY_API_URL n'est pas defini : le test d'extraction passe par l'API" },
      { status: 501 },
    )
  }
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'corps JSON invalide' }, { status: 400 })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 290_000)
  try {
    const res = await fetch(`${ONTOLOGY_API_URL}/api/ontology/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-API-Key': ONTOLOGY_ADMIN_KEY },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => ({ error: `API : HTTP ${res.status}` }))
    return NextResponse.json(data, { status: res.status })
  } catch (e) {
    return NextResponse.json({ error: `test injoignable : ${String(e)}` }, { status: 504 })
  } finally {
    clearTimeout(timer)
  }
}
