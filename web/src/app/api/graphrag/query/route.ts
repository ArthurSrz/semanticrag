import { NextRequest, NextResponse } from 'next/server'

const RAILWAY_API_URL = process.env.GRAPHRAG_API_URL ?? 'https://api-production-2979.up.railway.app'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { book_id, query } = body

    if (!book_id || !query) {
      return NextResponse.json(
        { error: 'book_id and query are required' },
        { status: 400 }
      )
    }

    // Try to forward the request to the Railway API first
    try {
      const response = await fetch(`${RAILWAY_API_URL}/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          book_id,
          query,
          mode: 'local'  // Using local search mode by default
        }),
      })

      if (response.ok) {
        const data = await response.json()
        return NextResponse.json({
          answer: data.answer || data.result || 'Pas de réponse disponible',
          book_id,
          query,
          timestamp: new Date().toISOString(),
          source: 'railway'
        })
      }
    } catch (railwayError) {
      // Pas de reponse simulee : une API injoignable est une erreur a montrer.
      return NextResponse.json({ error: `API GraphRAG injoignable : ${String(railwayError)}` }, { status: 504 })
    }
  } catch (error) {
    console.error('Error querying GraphRAG:', error)

    // Return a fallback response
    return NextResponse.json(
      {
        error: 'Erreur lors de la requête GraphRAG',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    )
  }
}