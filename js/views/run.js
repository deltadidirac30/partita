import { db, state as s, $, esc, submit, on, result, rpc, toast, avatar } from '../core.js'

const km = (m) =>
  (m / 1000).toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' km'
const heart = (a) =>
  [a.avg_hr && `media ${a.avg_hr}`, a.max_hr && `massima ${a.max_hr}`].filter(Boolean).join(' · ')
export async function run({ m, confirmed, me }) {
  const rows = await result(db.from('match_activities').select('*').eq('match_id', m.id))
  rows.sort((a, b) => b.distance_m - a.distance_m)
  const can =
    me?.status === 'confirmed' && m.status !== 'cancelled' && Date.now() >= Date.parse(m.starts_at)
  const mine = rows.find((a) => a.user_id === s.user.id)
  const number = (label, name, value, hint, mode) =>
    `<label class="grow">${label}<input name="${name}" inputmode="${mode}" autocomplete="off" placeholder="${hint}" value="${esc(value ?? '')}" ${name === 'km' ? 'required' : ''}></label>`
  const person = (a) => confirmed.find((p) => p.user_id === a.user_id)?.profiles
  $('#panel').innerHTML = `${
    can
      ? `<form class="card" id="run"><h2>La tua corsa</h2>
 ${number('Chilometri corsi', 'km', mine && (mine.distance_m / 1000).toLocaleString('it-IT', { maximumFractionDigits: 2 }), 'Es. 5,2', 'decimal')}
 <div class="row">${number('Frequenza media', 'avg', mine?.avg_hr, 'Facoltativa', 'numeric')}${number('Frequenza massima', 'max', mine?.max_hr, 'Facoltativa', 'numeric')}</div>
 <small>Copiali dall’orologio o dall’app che usi per correre. Li vedono i compagni di gruppo.</small>
 <button class="primary">${mine ? 'Aggiorna' : 'Salva'}</button>
 ${mine ? '<button type="button" class="quiet" id="delete">Togli la mia corsa</button>' : ''}</form>`
      : `<p class="muted">${Date.now() < Date.parse(m.starts_at) ? 'La corsa si inserisce a partita iniziata.' : 'La corsa la inserisce chi ha giocato.'}</p>`
  }
 ${
   rows.length
     ? `<section class="card block"><h2>Chi ha corso di più</h2>${rows
         .map(
           (a, i) =>
             `<div class="person row"><span class="mono muted">${i + 1}</span>${avatar(person(a))}<div class="grow">${esc(person(a)?.nickname || 'Ex membro')}${heart(a) ? `<small>Battiti: ${heart(a)}</small>` : ''}</div><strong class="mono">${km(a.distance_m)}</strong></div>`,
         )
         .join('')}</section>`
     : ''
 }`
  const read = (text, what) => {
    const clean = String(text).trim().replace(',', '.')
    if (!clean) return null
    const value = Number(clean)
    if (!Number.isFinite(value)) throw Error(`${what}: scrivi solo un numero`)
    return value
  }
  submit('#run', async (data) => {
    const distance = read(data.km, 'Chilometri')
    if (distance == null) throw Error('Scrivi i chilometri corsi')
    await rpc('save_run', {
      p_match: m.id,
      p_km: distance,
      p_avg: read(data.avg, 'Frequenza media'),
      p_max: read(data.max, 'Frequenza massima'),
    })
    toast('Corsa salvata')
    await s.render()
  })
  on('#delete', async () => {
    if (!confirm('Togliere la tua corsa da questa partita?')) return
    await rpc('save_run', { p_match: m.id, p_km: null, p_avg: null, p_max: null })
    await s.render()
  })
}
