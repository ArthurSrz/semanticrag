import { NextResponse } from 'next/server'
import { promises as fs } from 'fs'
import path from 'path'

/**
 * Stockage des ontologies versionnees.
 *
 * Volontairement sur fichier pour la V0 : l'ontologie doit etre partagee entre
 * les quatre chercheurs, donc elle ne peut pas vivre dans le localStorage du
 * navigateur. Un systeme de fichiers en lecture seule (Vercel) fera echouer
 * l'ecriture : la route le dit explicitement plutot que de perdre le travail
 * en silence.
 */
/**
 * Quand l'interface tourne sur Vercel (systeme de fichiers en lecture seule),
 * l'ontologie est stockee par l'API Flask sur son volume : ONTOLOGY_API_URL
 * active ce mode, les routes Next deviennent de simples proxys.
 */
export const ONTOLOGY_API_URL = process.env.ONTOLOGY_API_URL ?? ''
export const ONTOLOGY_ADMIN_KEY = process.env.ONTOLOGY_ADMIN_KEY ?? ''

export const ONTOLOGY_DIR =
  process.env.ONTOLOGY_DIR ??
  path.join(process.cwd(), '..', 'enssib', 'ontology')

export const VERSION_RE = /^[0-9]+(\.[0-9]+)*$/

export function ontologyPath(version: string): string {
  if (!VERSION_RE.test(version)) {
    throw new Error(`version invalide : ${version}`)
  }
  return path.join(ONTOLOGY_DIR, `v${version}.json`)
}

export async function listVersions(): Promise<
  Array<{ version: string; label: string; status: string; parent: string | null; author?: string | null }>
> {
  if (ONTOLOGY_API_URL) {
    const res = await fetch(`${ONTOLOGY_API_URL}/api/ontology`, { cache: 'no-store' })
    if (!res.ok) return []
    return (await res.json()).versions ?? []
  }
  let files: string[]
  try {
    files = await fs.readdir(ONTOLOGY_DIR)
  } catch {
    return []
  }
  const out = []
  for (const f of files.filter((f) => f.startsWith('v') && f.endsWith('.json'))) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(ONTOLOGY_DIR, f), 'utf-8'))
      out.push({
        version: String(raw.version),
        label: raw.label ?? f,
        status: raw.status ?? 'brouillon',
        parent: raw.parent ?? null,
        author: raw.author ?? null,
      })
    } catch {
      // Un fichier illisible ne doit pas masquer les autres versions.
    }
  }
  // Tri par version, segment par segment, pour que 1.10 suive 1.9.
  return out.sort((a, b) => {
    const pa = a.version.split('.').map(Number)
    const pb = b.version.split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] ?? 0) - (pb[i] ?? 0)
      if (d) return d
    }
    return 0
  })
}

/** Lit une version, depuis l'API distante ou le disque local. */
export async function readOntology(version: string): Promise<unknown | null> {
  if (ONTOLOGY_API_URL) {
    const res = await fetch(`${ONTOLOGY_API_URL}/api/ontology/${encodeURIComponent(version)}`, { cache: 'no-store' })
    return res.ok ? res.json() : null
  }
  try {
    return JSON.parse(await fs.readFile(ontologyPath(version), 'utf-8'))
  } catch {
    return null
  }
}

/** Ecrit une version ; renvoie { ok } ou { error, status }. */
export async function writeOntology(body: Record<string, unknown>): Promise<{ ok: true; revision?: string } | { error: string; status: number }> {
  if (ONTOLOGY_API_URL) {
    const res = await fetch(`${ONTOLOGY_API_URL}/api/ontology`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-API-Key': ONTOLOGY_ADMIN_KEY },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      return { error: err.error ?? `API ontologie : HTTP ${res.status}`, status: res.status }
    }
    const saved = await res.json().catch(() => ({}))
    return { ok: true, revision: saved.revision }
  }
  return { error: 'local', status: 0 }
}

/** Proxy GET generique vers l'API d'ontologie (historique, evaluations). */
export async function proxyGet(path: string) {
  if (!ONTOLOGY_API_URL) return NextResponse.json({ error: 'ONTOLOGY_API_URL non defini' }, { status: 501 })
  try {
    const res = await fetch(`${ONTOLOGY_API_URL}${path}`, { cache: 'no-store' })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 })
  }
}

/** Proxy POST generique (cle admin posee cote serveur). */
export async function proxyPost(path: string, body: unknown) {
  if (!ONTOLOGY_API_URL) return NextResponse.json({ error: 'ONTOLOGY_API_URL non defini' }, { status: 501 })
  try {
    const res = await fetch(`${ONTOLOGY_API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-API-Key': ONTOLOGY_ADMIN_KEY },
      body: JSON.stringify(body),
    })
    return NextResponse.json(await res.json(), { status: res.status })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 })
  }
}
