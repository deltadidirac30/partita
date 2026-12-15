// Messaggio WhatsApp: dati completi, parziali e nomi con simboli. Uso: node tests/message.mjs
process.env.TZ = 'Europe/Rome'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../js/message.js', import.meta.url), 'utf8')
const { message, missing, roundOf, whatsapp } = await import(
  'data:text/javascript,' + encodeURIComponent(source)
)
const players = ['Marco', 'Gianni *il re*', 'Luca', 'Ema'].map((nickname, i) => ({
  id: 'p' + i,
  team: i < 2 ? 'A' : 'B',
  guest_id: i === 1 ? 'g1' : null,
  profiles: { nickname },
}))
const order = { A: ['p1', 'p0'], B: ['p3', 'p2'] }
const m = {
  starts_at: '2026-12-15T18:30:00Z',
  format: 5,
  duration_min: 60,
  field_name: 'Sporting Club Ostiense',
  field_lat: 41.8,
  field_lng: 12.4,
  price_per_person: '8.00',
  pitch_label: '3',
  locker_room: '14',
  goalkeeper_turns: [5, 4, 3, 2, 1, 0].flatMap((i) =>
    ['A', 'B'].map((team) => ({ team, turn_index: i, player_id: order[team][i % 2] })),
  ),
}
assert.deepEqual(roundOf(m.goalkeeper_turns, 'A'), order.A)
const place = 'Campo 3 · Spogliatoio 14'
const full = message({ m, players, place, guest: players[1], host: 'Ema' })
console.log(full + '\n')
for (const text of [
  'Ciao Gianni il re!',
  '*Martedì 15 dicembre, ore 19:30*',
  'Sporting Club Ostiense',
  '*Campo 3 · Spogliatoio 14*',
  'query=41.8,12.4',
  'Quota: 8 €, da dare a Ema',
  '*Giochi con i Chiari*: porta una maglia chiara. Sei il 1° in porta.',
  '*Chiari:* Marco, Gianni il re',
  '*Scuri:* Luca, Ema',
  'Scuri: 1. Ema, 2. Luca',
])
  assert.ok(full.includes(text), text)
assert.deepEqual(missing(m, players), [])
const group = message({ m, players, place })
assert.ok(!/Ciao|Giochi con|da dare a/.test(group))
const bare = {
  ...m,
  pitch_label: null,
  locker_room: null,
  price_per_person: null,
  goalkeeper_turns: [],
}
const free = players.map((p) => ({ ...p, team: null }))
const early = message({ m: bare, players: free, place: '', guest: free[1] })
assert.ok(early.includes('Squadre ancora da fare') && !/undefined|null|NaN|Quota|Giro/.test(early))
assert.deepEqual(missing(bare, free), ['campo', 'spogliatoio', 'squadre', 'giro dei portieri'])
assert.equal(new URL(whatsapp(full)).searchParams.get('text'), full)
console.log('Messaggio completo, parziale e link verificati')
