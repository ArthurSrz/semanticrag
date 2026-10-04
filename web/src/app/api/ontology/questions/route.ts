import { proxyGet, proxyPost } from '@/lib/ontology/storage'
export const dynamic = 'force-dynamic'
export async function GET() {
  return proxyGet('/api/ontology/questions')
}
export async function POST(request: Request) {
  return proxyPost('/api/ontology/questions', await request.json().catch(() => ({})))
}
