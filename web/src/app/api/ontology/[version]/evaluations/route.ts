import { proxyGet } from '@/lib/ontology/storage'
export const dynamic = 'force-dynamic'
export async function GET(_r: Request, { params }: { params: Promise<{ version: string }> }) {
  const { version } = await params
  return proxyGet(`/api/ontology/${encodeURIComponent(version)}/evaluations`)
}
