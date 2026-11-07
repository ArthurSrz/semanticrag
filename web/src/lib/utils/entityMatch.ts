/**
 * Repérage des entités dans le texte d'une réponse.
 *
 * Correspondance sur le nom complet uniquement : indexer des mots isolés faisait de « personne »
 * un alias de la première PERSONNE X de la liste (bug « personne D » affichée « personne B »).
 * Insensible à la casse et aux accents (le modèle écrit « Activité », le graphe « ACTIVITE »),
 * bornée par des lettres Unicode pour que PERSONNE 1 ne morde pas sur PERSONNE 10.
 */

/** Minuscules sans accents, même longueur que l'entrée : les positions restent valables sur le texte d'origine. */
export function fold(s: string): string {
  return Array.from(s.normalize('NFC'), c => {
    const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    return f.length === c.length ? f : c
  }).join('')
}

export interface Mention { start: number; end: number; index: number }

/** Positions des noms `names` dans `text` (plus long d'abord, sans chevauchement). `index` renvoie à `names`. */
export function findMentions(text: string, names: string[]): Mention[] {
  const byKey = new Map<string, number>()
  names.forEach((n, i) => {
    const key = fold(n).replace(/[_\s]+/g, ' ').trim()
    if (key.length >= 2 && !byKey.has(key)) byKey.set(key, i)
  })
  if (byKey.size === 0) return []

  const alts = Array.from(byKey.keys())
    .sort((a, b) => b.length - a.length)
    .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s_]+'))
  const regex = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'gu')

  const folded = fold(text)
  const out: Mention[] = []
  let m: RegExpExecArray | null
  while ((m = regex.exec(folded)) !== null) {
    const key = m[0].replace(/[_\s]+/g, ' ')
    out.push({ start: m.index, end: m.index + m[0].length, index: byKey.get(key)! })
  }
  return out
}
