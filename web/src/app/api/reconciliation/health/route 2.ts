import { NextRequest, NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

const RECONCILIATION_API_URL = process.env.NEXT_PUBLIC_RECONCILIATION_API_URL || 'https://api-production-2979.up.railway.app'

export async function GET() {
  try {
    const response = await fetch(`${RECONCILIATION_API_URL}/health`)

    if (!response.ok) {
      throw new Error(`API returned ${response.status}`)
    }

    const data = await response.json()
    return NextResponse.json(data)
  } catch (error) {
    console.error('Health check failed:', error)
    return NextResponse.json(
      { error: 'Health check failed', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}