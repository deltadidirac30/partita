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

// --- Posti del modulo ------------------------------------------------------------
// Ogni giocatore ha { team, w, x, y, role, slot }: slot è l'indice del posto nel modulo,
// null solo per chi è in più mentre si sistemano le squadre. Il ruolo viene dal posto.
const sit = (p, places, i) => Object.assign(p, places[i], { slot: i })
const far = (a, b) => Math.hypot((a.x - b.x) * WIDTH, (a.y - b.y) * HEIGHT)
const nearest = (point, places, allowed = () => true) =>
  places.reduce(
    (best, q, i) =>
      allowed(i) && (best < 0 || far(point, q) < far(point, places[best])) ? i : best,
    -1,
  )
const mates = (players, p, team = p.team) => players.filter((q) => q !== p && q.team === team)
// Fuori dai posti: accanto agli altri, col ruolo del reparto più vicino.
function stand(players, p, places) {
  const block = (q) => ({ team: q.team, w: q.w, cx: q.x * WIDTH, cy: q.y * HEIGHT })
  const { cx, cy } = dock(block(p), mates(players, p).map(block))
  Object.assign(p, { x: cx / WIDTH, y: cy / HEIGHT, slot: null })
  p.role = places[nearest(p, places)].role
}
// Chi è in più prende il posto appena si libera.
function fill(players, team, places) {
  for (const p of players.filter((q) => q.team === team && q.slot == null)) {
    const i = nearest(p, places, (k) => !mates(players, p).some((q) => q.slot === k))
    if (i >= 0) sit(p, places, i)
  }
}
// Mette una lista già ordinata (dal portiere all'attacco) nei posti del modulo.
export function seat(players, places, order) {
  order.slice(0, places.length).forEach((p, i) => sit(p, places, i))
  order.slice(places.length).forEach((p) => stand(players, p, places))
}
// Formazione salvata: ognuno nel posto più vicino a dov'era, con la minor distanza totale.
export function snap(players, team, places) {
  const list = players.filter((p) => p.team === team).slice(0, places.length)
  const cost = (a, i) => (list[a] ? far(list[a], places[i]) ** 2 : 0)
  // Prima le coppie più vicine, poi gli scambi che accorciano ancora il totale.
  const all = []
  const free = new Set(places.keys())
  const pairs = list.flatMap((_, a) => places.map((_, i) => [cost(a, i), a, i]))
  for (const [, a, i] of pairs.sort((x, y) => x[0] - y[0]))
    if (all[a] === undefined && free.delete(i)) all[a] = i
  all.push(...free)
  for (let again = true; again;) {
    again = false
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < all.length; b++)
        if (cost(a, all[b]) + cost(b, all[a]) < cost(a, all[a]) + cost(b, all[b]) - 1e-6) {
          ;[all[a], all[b]] = [all[b], all[a]]
          again = true
        }
  }
  list.forEach((p, i) => sit(p, places, all[i]))
}
// Posto in cui finirebbe p lasciandolo in quel punto; -1 se l'altra squadra è già piena.
export function target(players, p, team, point, places) {
  if (p.team === team) return nearest(point, places)
  return nearest(point, places, (i) => !mates(players, p, team).some((q) => q.slot === i))
}
// Sposta un giocatore. Tra compagni i due si invertono, posizione e ruolo; cambiando squadra
// prende un posto libero e nessun altro passa di là.
export function move(players, p, team, point, places) {
  const from = { team: p.team, slot: p.slot, x: p.x, y: p.y }
  const i = target(players, p, team, point, places[team])
  const taken = from.team === team && mates(players, p).find((q) => q.slot === i)
  p.team = team
  if (i >= 0) sit(p, places[team], i)
  else stand(players, Object.assign(p, { x: point.x, y: point.y }), places[team])
  if (taken && from.slot != null) sit(taken, places[team], from.slot)
  else if (taken) stand(players, Object.assign(taken, { x: from.x, y: from.y }), places[team])
  if (from.team !== team) fill(players, from.team, places[from.team])
}
