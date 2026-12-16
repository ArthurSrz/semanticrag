/**
 * Trace d'une relation entre deux classes, quand plusieurs relations joignent le meme couple.
 *
 * Chaque relation recoit sa propre courbe, ecartee des autres (rang 0 d'un cote, 1 de l'autre,
 * 2 plus loin du premier cote...), et son libelle est pose sur cette courbe : plus de libelles
 * empiles loin de leur trait. La courbe s'arrete au bord des cercles pour que la fleche reste visible.
 */
export function relationCurve(
  s: { x: number; y: number; name: string },
  t: { x: number; y: number; name: string },
  rank: number,
  radius: number,
): { d: string; lx: number; ly: number } {
  const dx = t.x - s.x, dy = t.y - s.y
  const len = Math.hypot(dx, dy) || 1
  // Normale orientee selon l'ordre des noms, pas le sens de la fleche : A→B et B→A
  // de meme rang ne se superposent pas.
  const flip = s.name < t.name ? 1 : -1
  const nx = (-dy / len) * flip, ny = (dx / len) * flip
  const off = (rank % 2 ? -1 : 1) * (16 + 26 * Math.floor(rank / 2))
  const mx = (s.x + t.x) / 2, my = (s.y + t.y) / 2
  // Point de controle a 2x l'ecart : le milieu de la courbe passe a `off` du segment.
  const cx = mx + nx * off * 2, cy = my + ny * off * 2
  const trim = (p: { x: number; y: number }, r: number) => {
    const l = Math.hypot(cx - p.x, cy - p.y) || 1
    return [p.x + ((cx - p.x) / l) * r, p.y + ((cy - p.y) / l) * r]
  }
  const [x1, y1] = trim(s, radius)
  const [x2, y2] = trim(t, radius + 2)
  return {
    d: `M${x1},${y1}Q${cx},${cy} ${x2},${y2}`,
    lx: mx + nx * off,
    ly: my + ny * off + 3,
  }
}
