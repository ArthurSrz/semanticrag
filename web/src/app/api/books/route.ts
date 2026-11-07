import { NextRequest, NextResponse } from 'next/server'

// Corpus affiche par cette instance (genre des noeuds BOOK dans Neo4j).
const CORPUS_GENRE = process.env.NEXT_PUBLIC_CORPUS_GENRE ?? 'Ecoscience'

const RECONCILIATION_API_URL = process.env.NEXT_PUBLIC_RECONCILIATION_API_URL || 'https://api-production-2979.up.railway.app'

export async function GET() {
  try {
    // This interface is books-only: the shared Neo4j instance also holds the
    // "Cahiers de doléances" corpus, excluded here via the genre filter.
    const response = await fetch(`${RECONCILIATION_API_URL}/books${CORPUS_GENRE ? `?genre=${encodeURIComponent(CORPUS_GENRE)}` : ''}`, {
      next: { revalidate: 60 }
    })

    if (!response.ok) {
      throw new Error(`Failed to fetch books: ${response.status}`)
    }

    const data = await response.json()

    // Transform the response to match frontend expectations
    // « LIVRE_ » est le préfixe technique des nœuds document, jamais un titre.
    const books = data.books.map((book: any) => ({
      id: book.id,
      name: String(book.name).replace(/^LIVRE_/, ''),
      title: String(book.name).replace(/^LIVRE_/, '').replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()),
      has_data: true,
      stats: book.stats
    }))

    return NextResponse.json({
      books,
      count: data.count,
      success: data.success
    })

  } catch (error) {
    // Pas de liste factice : une API injoignable est une erreur a montrer.
    return NextResponse.json({ error: `API injoignable : ${String(error)}`, books: [] }, { status: 502 })
  }
}