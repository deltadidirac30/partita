// Nessun cartellino si sovrappone, in ogni formato, modulo e numero di iscritti.
// Uso: node tests/pitch.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../js/pitch.js', import.meta.url), 'utf8')
const { ABOVE, BELOW, HEIGHT, WIDTH, bounds, dock, modernize, settle, slots } = await import(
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
let cases = 0
for (const [format, list] of Object.entries(presets)) {
  const w = format > 8 ? 68 : 108
  for (const a of list)
    for (const b of list)
      for (let n = 1; n <= format; n++) {
        const blocks = ['A', 'B'].flatMap((team, i) => {
          const places = slots(team, i ? b : a, n)
          assert.equal(places.length, n)
          return places.map((p) => ({ team, w, cx: p.x * WIDTH, cy: p.y * HEIGHT }))
        })
        const before = blocks.map((p) => [p.cx, p.cy])
        settle(blocks)
        check(blocks, `${format}: ${a} / ${b}, ${n} per squadra`)
        // I moduli sono già ordinati: la correzione non deve spostarli in modo visibile.
        blocks.forEach((p, i) =>
          assert.ok(Math.hypot(p.cx - before[i][0], p.cy - before[i][1]) < 14, `${a} / ${b}`),
        )
        cases++
      }
}
// Posizioni trascinate a caso, calcio a 5.
let seed = 7
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
for (let k = 0; k < 500; k++) {
  const blocks = Array.from({ length: 10 }, (_, i) => ({
    team: i % 2 ? 'A' : 'B',
    w: 60 + random() * 48,
    cx: random() * WIDTH,
    cy: random() * HEIGHT,
  }))
  check(settle(blocks), 'trascinamento ' + k)
}
// Trascinando un giocatore nell'altra metà gli altri restano fermi e c'è posto anche in 6 contro 4.
for (const a of presets[5])
  for (const b of presets[5])
    for (let k = 0; k < 60; k++) {
      const field = ['A', 'B'].flatMap((team, i) =>
        slots(team, i ? b : a, 5).map((p) => ({ team, w: 92, cx: p.x * WIDTH, cy: p.y * HEIGHT })),
      )
      const [mover, ...rest] = field
      const still = structuredClone(rest)
      mover.team = 'B'
      mover.cx = random() * WIDTH
      mover.cy = (random() * HEIGHT) / 2
      dock(mover, rest)
      assert.deepEqual(rest, still)
      check(field, `6 contro 4: ${a} / ${b}`)
    }
// Un 1-2-1 salvato con la vecchia disposizione si aggiorna; uno ritoccato a mano no.
const saved = () =>
  [
    [0.5, 0.065],
    [0.5, 0.065 + 0.335 / 3],
    [0.25, 0.065 + 0.67 / 3],
    [0.75, 0.065 + 0.67 / 3],
    [0.5, 0.4],
  ].map(([x, y]) => ({ team: 'B', x: Math.fround(x), y: Math.fround(y) }))
const old = saved()
modernize(old, 'B', '1-2-1')
assert.deepEqual(
  old.map(({ x, y }) => [x, y]),
  slots('B', '1-2-1', 5).map(({ x, y }) => [x, y]),
)
const moved = saved()
moved[2].x = 0.4
const copy = structuredClone(moved)
modernize(moved, 'B', '1-2-1')
assert.deepEqual(moved, copy)
console.log(cases + ' schieramenti e 500 trascinamenti senza sovrapposizioni')
