// Geometria del campo, senza DOM: posizioni dei moduli e cartellini che non si sovrappongono.
// Larghezza fissa 360; ogni metà contiene quattro righe complete (portiere + tre reparti).
export const WIDTH = 360
export const HEIGHT = 664
// Ingombro di un giocatore attorno al centro del pallino: pallino sopra, cartellino sotto.
export const ABOVE = 20
export const BELOW = 54
export const bounds = (team) =>
  team === 'A' ? [HEIGHT / 2 + 4 + ABOVE, HEIGHT - 6 - BELOW] : [14 + ABOVE, HEIGHT / 2 - 4 - BELOW]
const columns = {
  1: [0.5],
  2: [0.22, 0.78],
  3: [0.17, 0.5, 0.83],
  4: [0.13, 0.377, 0.623, 0.87],
  5: [0.11, 0.305, 0.5, 0.695, 0.89],
}
// Righe dal portiere all'attacco, con i posti davvero occupati da n giocatori.
export function slots(team, formation, n) {
  const rows = []
  for (const count of [1, ...formation.split('-').map(Number)]) {
    const used = Math.min(count, n - rows.flat().length)
    if (used > 0) rows.push(columns[used].map((x) => ({ x })))
  }
  const total = formation.split('-').length
  const [top, bottom] = bounds(team)
  return rows.flatMap((row, i) => {
    const depth = i / Math.max(1, rows.length - 1)
    const y = team === 'A' ? bottom - depth * (bottom - top) : top + depth * (bottom - top)
    const role = i === 0 ? 'POR' : i === 1 ? 'DIF' : i === total ? 'ATT' : 'CEN'
    return row.map(({ x }) => ({ x, y: y / HEIGHT, role }))
  })
}
// Allontana i blocchi che si toccano, del minimo necessario e restando nella propria metà.
export function settle(blocks, gap = 2) {
  const tall = ABOVE + BELOW + gap
  const keep = (b) => {
    const [top, bottom] = bounds(b.team)
    const side = b.w / 2 + 4
    b.cx = Math.max(side, Math.min(WIDTH - side, b.cx))
    b.cy = Math.max(top, Math.min(bottom, b.cy))
  }
  blocks.forEach(keep)
  for (let pass = 0; pass < 400; pass++) {
    let moved = false
    for (let i = 0; i < blocks.length; i++)
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i],
          b = blocks[j]
        const dx = (a.w + b.w) / 2 + gap - Math.abs(a.cx - b.cx)
        const dy = tall - Math.abs(a.cy - b.cy)
        if (dx <= 0.01 || dy <= 0.01) continue
        moved = true
        // Dopo molti tentativi prova l'altro asse: serve quando un bordo blocca lo spostamento.
        const sideways = pass % 40 < 30 ? dx < dy : dx >= dy
        const axis = sideways ? 'cx' : 'cy'
        const push = (sideways ? dx : dy) / 2 + 0.05
        const sign = a[axis] === b[axis] ? (i % 2 ? 1 : -1) : a[axis] < b[axis] ? -1 : 1
        a[axis] += sign * push
        b[axis] -= sign * push
        keep(a)
        keep(b)
      }
    if (!moved) break
  }
  return blocks
}
// Formazioni salvate prima della nuova disposizione: se nessuno era stato trascinato,
// ogni giocatore passa al posto corrispondente di oggi. Le posizioni scelte a mano restano.
export function modernize(players, team, formation) {
  const side = players.filter((p) => p.team === team)
  const places = slots(team, formation, side.length)
  const depths = [...new Set(places.map((p) => p.y))]
  const old = places.map((place) => {
    const row = places.filter((p) => p.y === place.y)
    const ratio = depths.indexOf(place.y) / Math.max(1, depths.length - 1)
    return {
      x: (row.indexOf(place) + 0.5) / row.length,
      y: team === 'A' ? 1 - (0.13 + ratio * 0.315) : 0.065 + ratio * 0.335,
    }
  })
  const match = side.map((p) =>
    old.findIndex((q) => Math.abs(q.x - p.x) < 0.005 && Math.abs(q.y - p.y) < 0.005),
  )
  if (match.includes(-1) || new Set(match).size !== side.length) return
  side.forEach((p, i) => Object.assign(p, { x: places[match[i]].x, y: places[match[i]].y }))
}
// Posto libero più vicino per un solo giocatore: gli altri non si muovono mai.
export function dock(block, others, gap = 2) {
  const [top, bottom] = bounds(block.team)
  const left = block.w / 2 + 4,
    right = WIDTH - left
  const wantX = Math.max(left, Math.min(right, block.cx)),
    wantY = Math.max(top, Math.min(bottom, block.cy))
  const near = others.filter((o) => o.team === block.team)
  let best = { cost: Infinity }
  const attempt = (cx, cy) => {
    const overlap = near.reduce((sum, o) => {
      const dx = (block.w + o.w) / 2 + gap - Math.abs(cx - o.cx)
      const dy = ABOVE + BELOW + gap - Math.abs(cy - o.cy)
      return sum + (dx > 0 && dy > 0 ? dx * dy : 0)
    }, 0)
    const cost = overlap * 1000 + Math.hypot(cx - block.cx, cy - block.cy)
    if (cost < best.cost) best = { cost, cx, cy }
  }
  attempt(wantX, wantY)
  if (best.cost >= 1000)
    for (let cy = top; cy <= bottom; cy += 3)
      for (let cx = left; cx <= right; cx += 3) attempt(cx, cy)
  block.cx = best.cx
  block.cy = best.cy
  return block
}
