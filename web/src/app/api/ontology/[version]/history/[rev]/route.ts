import { proxyGet } from '@/lib/ontology/storage'
export const dynamic = 'force-dynamic'
export async function GET(_r: Request, { params }: { params: Promise<{ version: string; rev: string }> }) {
  const { version, rev } = await params
  return proxyGet(`/api/ontology/${encodeURIComponent(version)}/history/${encodeURIComponent(rev)}`)
}
