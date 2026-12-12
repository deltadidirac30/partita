import { db, state as s, $, esc, field, options, submit, on, result, rpc, toast } from '../core.js'
import { mapAt } from './matches.js'
import { readTrack, geometry, summarize } from '../activity.js'
function heatmap(canvas, points) {
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--pitch').trim()
  ctx.fillRect(0, 0, 360, 600)
  ctx.strokeStyle = '#c8ecd6'
  ctx.lineWidth = 2
  ctx.strokeRect(8, 8, 344, 584)
  ctx.strokeRect(75, 8, 210, 90)
  ctx.strokeRect(75, 502, 210, 90)
  ctx.beginPath()
  ctx.moveTo(8, 300)
  ctx.lineTo(352, 300)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(180, 300, 50, 0, Math.PI * 2)
  ctx.stroke()
  const density = new Float32Array(360 * 600)
  let peak = 0
  for (const [x, y] of points) {
    const cx = Math.round(x * 360),
      cy = Math.round(y * 600)
    for (let j = Math.max(0, cy - 24); j < Math.min(600, cy + 25); j++)
      for (let i = Math.max(0, cx - 24); i < Math.min(360, cx + 25); i++) {
        const d = ((cx - i) ** 2 + (cy - j) ** 2) / 576
        if (d < 1) peak = Math.max(peak, (density[j * 360 + i] += (1 - d) ** 2))
      }
  }
  const image = ctx.getImageData(0, 0, 360, 600)
  density.forEach((v, i) => {
    if (!v) return
    const a = Math.sqrt(v / peak)
    const rgb = [Math.min(255, 510 * a), Math.min(255, 510 * (1 - a)), 32]
    rgb.forEach((value, k) => {
      const j = i * 4 + k
      image.data[j] = image.data[j] * (1 - a) + value * a
    })
  })
  ctx.putImageData(image, 0, 0)
}
const summary = (a) =>
  `<h2>${(a.distance_m / 1000).toFixed(2)} km · ${Math.floor(a.duration_s / 60)} min ${a.duration_s % 60} s</h2><p>Max ${a.max_speed_kmh} km/h · ${a.sprints} scatti · FC media ${a.avg_hr ?? '—'}</p>`
export async function run({ m, confirmed, me }) {
  const activities = await result(db.from('match_activities').select('*').eq('match_id', m.id))
  const can =
    me?.status === 'confirmed' && m.status !== 'cancelled' && Date.now() >= Date.parse(m.starts_at)
  const person = (id) => confirmed.find((p) => p.user_id === id)
  const mine = activities.find((a) => a.user_id === s.user.id)
  $('#panel').innerHTML = `${
    can
      ? `<section class="card"><h2>La tua corsa</h2><label>Importa FIT o GPX<input type="file" id="file" accept=".fit,.gpx"></label>
 <small>Il file resta qui. Il gruppo vedrà i dati di corsa, la frequenza cardiaca media se presente e la mappa di calore del campo.</small>
 ${mine ? '<button id="delete">Elimina attività</button>' : ''}</section><div id="preview"></div>`
      : '<p>Gli iscritti possono caricare la corsa a partita iniziata.</p>'
  }
 ${
   activities.length
     ? `<section class="card"><label>Mappa di calore<select id="who">${options({ ...Object.fromEntries(activities.map((a) => [a.user_id, person(a.user_id)?.profiles?.nickname || 'Ex membro'])), A: 'Chiari', B: 'Scuri' }, s.user.id)}</select></label>
 <div id="metrics"></div><canvas id="heat" width="360" height="600" aria-label="Mappa di calore della corsa"></canvas></section>`
     : ''
 }`
  function show() {
    const id = $('#who').value,
      rows = activities.filter((a) => a.user_id === id || person(a.user_id)?.team === id)
    $('#metrics').innerHTML = rows.length === 1 ? summary(rows[0]) : esc(rows.length) + ' attività'
    heatmap(
      $('#heat'),
      rows.flatMap((a) => a.heat_points),
    )
  }
  if (activities.length) {
    show()
    on('#who', show, 'change')
  }
  const save = async (data) => {
    await rpc('save_activity', { p_match: m.id, p_summary: data })
    await s.render()
  }
  on('#delete', () => {
    if (confirm('Eliminare la tua attività?')) return save(null)
  })
  on(
    '#file',
    async (input) => {
      const file = input.files[0]
      if (!file) return
      const track = await readTrack(file, m)
      s.cleanup?.()
      $('#preview').innerHTML =
        `<form class="card" id="alignment"><h2>Allinea il campo</h2><p>Tocca il centro del campo e regola il rettangolo.</p><div class="map" id="align"></div>
 <div class="row">${field('Larghezza (m)', 'width', 'number', m.format === 11 ? 68 : 22, 'min="10" max="100" required')}${field('Lunghezza (m)', 'length', 'number', m.format === 11 ? 105 : 40, 'min="15" max="150" required')}</div>
 ${field('Orientamento (gradi da nord)', 'angle', 'range', 0, 'min="0" max="359"')}
 <div id="report"></div><canvas id="sample" width="360" height="600"></canvas>
 <button class="primary">Salva attività</button></form>`
      let center = { lat: m.field_lat, lng: m.field_lng }
      const map = mapAt('align', center.lat, center.lng, 18)
      s.cleanup = () => map.remove()
      let rectangle, data
      function update() {
        const { width, length, angle } = Object.fromEntries(new FormData($('#alignment')))
        if (!+width || !+length) return
        const { project, corners } = geometry(center, +width, +length, +angle)
        rectangle?.remove()
        rectangle = L.polygon(corners, { color: '#066549' }).addTo(map)
        data = summarize(track, project)
        $('#report').innerHTML =
          summary(data) + `<small>${data.heat_points.length} punti sul campo</small>`
        heatmap($('#sample'), data.heat_points)
      }
      map.on('click', (e) => {
        center = e.latlng
        update()
      })
      $('#alignment').oninput = update
      update()
      submit('#alignment', () => save(data))
    },
    'change',
  )
}
