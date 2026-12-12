import assert from 'node:assert/strict'
import { readTrack, geometry, summarize } from '../js/activity.js'
import { FitEncoder, FitBaseType as type } from '../vendor/fit/fit-parser.js'
const encoder = new FitEncoder()
const start = new Date('2026-01-03T20:00:00Z')
for (let i = -1; i <= 5; i++) {
  const field = (number, value, baseType = type.Sint32, size = 4) => ({ number, value, baseType, size })
  encoder.writeMessage(20, [
    field(253, FitEncoder.toFitTimestamp(start) + i, type.Uint32),
    field(0, Math.round(((42 + (i * 6) / 111195) * 2 ** 31) / 180)),
    field(1, Math.round((12 * 2 ** 31) / 180)),
    field(3, 141, type.Uint8, 1),
  ])
}
const track = await readTrack(new File([encoder.close()], 'test.fit'), {
  starts_at: start.toISOString(),
  duration_min: 1,
})
assert.equal(track.points.length, 6)
const summary = summarize(track, geometry({ lat: 42, lng: 12 }, 20, 40, 0).project)
assert.equal(summary.sprints, 1)
assert.equal(summary.distance_m, 30)
assert.equal(summary.avg_hr, 141)
assert.equal(summary.heat_points.length, 4)
console.log('FIT, ritaglio temporale, scatti e proiezione verificati')
