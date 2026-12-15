// Posti del modulo: cartellini separati, inversioni con scambio di ruolo, passaggi tra squadre.
// Uso: node tests/pitch.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../js/pitch.js', import.meta.url), 'utf8')
const { ABOVE, BELOW, HEIGHT, WIDTH, bounds, move, seat, slots, snap, target } = await import(
  'data:text/javascript,' + encodeURIComponent(source)
)
const presets = {
  5: ['1-2-1', '2-1-1', '2-2'],
  6: ['2-2-1', '1-3-1', '3-2'],
  7: ['3-2-1', '2-3-1'],
  8: ['3-3-1', '2-3-2'],
  11: ['4-4-2', '4-3-3', '3-5-2'],
}
function check(blocks, name) {
  for (const b of blocks) {
    const [top, bottom] = bounds(b.team)
    assert.ok(b.cy >= top && b.cy <= bottom && b.cx >= b.w / 2 && b.cx <= WIDTH - b.w / 2, name)
  }
  for (const [i, a] of blocks.entries())
    for (const b of blocks.slice(i + 1))
      assert.ok(
        Math.abs(a.cx - b.cx) >= (a.w + b.w) / 2 - 0.1 ||
          Math.abs(a.cy - b.cy) >= ABOVE + BELOW - 0.1,
        name + ' · cartellini sovrapposti',
      )
}
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const blocks = (players) =>
  players.map((p) => ({ team: p.team, w: p.w, cx: p.x * WIDTH, cy: p.y * HEIGHT }))
const only = (p) => [p.team, p.slot, p.role, p.x, p.y]
function setup(format, a, b) {
  const places = { A: slots('A', a, format), B: slots('B', b, format) }
  const players = ['A', 'B'].flatMap((team) =>
    places[team].map((_, i) => ({ id: team + i, team, w: format > 8 ? 68 : 108 })),
  )
  for (const t of ['A', 'B'])
    seat(
      players,
      places[t],
      players.filter((p) => p.team === t),
    )
  return { places, players }
}
let cases = 0
for (const [format, list] of Object.entries(presets))
  for (const a of list)
    for (const b of list) {
      const name = `${format}: ${a} / ${b}`
      const { places, players } = setup(Number(format), a, b)
      assert.equal(players.length, format * 2)
      check(blocks(players), name)
      // Simmetria: ogni riga è speculare rispetto al centro.
      for (const q of places.A)
        assert.ok(
          places.A.some((r) => r.y === q.y && Math.abs(r.x + q.x - 1) < 1e-9),
          name,
        )
      // Compagni invertiti: si scambiano posto e ruolo, gli altri restano fermi.
      for (let k = 0; k < 40; k++) {
        const team = k % 2 ? 'A' : 'B'
        const squad = players.filter((p) => p.team === team)
        const p = squad[Math.floor(random() * squad.length)]
        const q = squad[Math.floor(random() * squad.length)]
        const before = new Map(players.map((x) => [x, only(x)]))
        // Basta lasciarlo vicino, non esattamente sopra.
        move(players, p, team, { x: q.x + 0.03, y: q.y - 0.02 }, places)
        if (p !== q) {
          assert.deepEqual(only(p), before.get(q), name)
          assert.deepEqual(only(q), before.get(p), name)
        }
        for (const x of players) if (x !== p && x !== q) assert.deepEqual(only(x), before.get(x))
      }
      check(blocks(players), name + ' dopo le inversioni')
      // Dopo il salvataggio (numeri a 32 bit) ognuno ritrova posto e ruolo.
      const reloaded = players.map((p) => ({
        ...p,
        slot: undefined,
        x: Math.fround(p.x),
        y: Math.fround(p.y),
      }))
      for (const t of ['A', 'B']) snap(reloaded, t, places[t])
      assert.deepEqual(reloaded.map(only), players.map(only), name)
      cases++
    }
// Cambio di squadra: nessuno passa dall'altra parte al suo posto; a fine giro tornano 5 contro 5.
for (const a of presets[5])
  for (const b of presets[5])
    for (let k = 0; k < 60; k++) {
      const { places, players } = setup(5, a, b)
      const p = players[Math.floor(random() * 5)]
      const before = new Map(players.map((x) => [x, only(x)]))
      const point = { x: 0.1 + random() * 0.8, y: 0.05 + random() * 0.4 }
      assert.equal(target(players, p, 'B', point, places.B), -1)
      move(players, p, 'B', point, places)
      for (const x of players) if (x !== p) assert.deepEqual(only(x), before.get(x))
      check(blocks(players.map((x) => ({ ...x, w: 92 }))), `6 contro 4: ${a} / ${b}`)
      const q = players[5 + Math.floor(random() * 5)]
      move(players, q, 'A', { x: random(), y: 0.6 + random() * 0.3 }, places)
      for (const t of ['A', 'B'])
        assert.deepEqual(
          players
            .filter((x) => x.team === t)
            .map((x) => x.slot)
            .sort(),
          [0, 1, 2, 3, 4],
        )
    }
// Formazioni salvate con posizioni libere o con la vecchia disposizione: si agganciano al modulo.
const old = [
  [0.5, 0.065],
  [0.52, 0.19],
  [0.25, 0.288],
  [0.7, 0.25],
  [0.5, 0.4],
].map(([x, y]) => ({ team: 'B', x, y }))
snap(old, 'B', slots('B', '1-2-1', 5))
assert.deepEqual(
  old.map((p) => p.role),
  ['POR', 'DIF', 'CEN', 'CEN', 'ATT'],
)
console.log(cases + ' combinazioni di moduli, inversioni e passaggi verificati')
