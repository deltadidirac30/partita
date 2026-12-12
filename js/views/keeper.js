import { db, state as s, $, esc, submit, on, result, rpc, toast, icon, segments } from '../core.js'
import { shuffle } from './lineup.js'

const sides = ['A', 'B']
const pad = (n) => String(n).padStart(2, '0')
let drawn
export async function keeper({ m, confirmed, manager }) {
  const turns = await result(
    db.from('goalkeeper_turns').select('*').eq('match_id', m.id).order('turn_index'),
  )
  const start = Date.parse(m.starts_at)
  const time = (min) =>
    new Date(start + min * 60000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  const name = (team, i) => {
    const id = turns.find((t) => t.team === team && t.turn_index === i)?.player_id
    return esc(confirmed.find((p) => p.id === id)?.profiles?.nickname || '—')
  }
  const ready =
    confirmed.every((p) => p.status === 'confirmed' && p.team) &&
    sides.every((t) => confirmed.some((p) => p.team === t))
  const total = Math.ceil(m.duration_min / m.gk_rotation_min)
  const can = manager && m.status === 'scheduled'
  const minutes = [3, 4, 5, 6, 10]
  const selected = minutes.includes(m.gk_rotation_min) ? m.gk_rotation_min : 5
  $('#panel').innerHTML = `<div id="clock" aria-live="off"></div>
 ${
   can
     ? `<form id="rotation">
 <div class="row"><button id="draw" class="primary grow" ${ready ? '' : 'disabled'}>${icon('dice')} Sorteggia ordine</button>
 <button type="button" aria-expanded="false" aria-controls="duration" id="every">Ogni ${selected} min</button></div>
 <div id="duration" hidden>${segments('minutes', minutes, selected, 'Minuti per turno')}</div>
 ${ready ? '<label class="row switch"><input type="checkbox" name="fixed">Portiere fisso se disponibile</label>' : `<p>Prima salva entrambe le <a href="#partita/${m.id}/squadre">squadre</a> con tutti i confermati.</p>`}
 </form>`
     : ''
 }
 ${
   turns.length
     ? `<div class="card turn-table ${drawn === m.id ? 'rolled' : ''}"><table><thead><tr><th>Orario</th><th>Chiari</th><th>Scuri</th></tr></thead><tbody>
 ${Array.from({ length: total }, (_, i) => `<tr><td class="mono">${time(i * m.gk_rotation_min)}</td>${sides.map((t) => `<td><span>${name(t, i)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div>
 <button id="sound">Attiva suono e schermo acceso</button>`
     : `<p class="muted">Turni da sorteggiare. ${can && ready ? 'Ogni giocatore farà un turno prima di tornare in porta.' : can ? '' : 'Li prepara chi organizza la partita.'}</p>`
 }`
  drawn = null
  on('#every', (b) => {
    const el = $('#duration')
    el.hidden = !el.hidden
    b.setAttribute('aria-expanded', String(!el.hidden))
  })
  on(
    '#duration input',
    (el) => {
      $('#every').textContent = 'Ogni ' + el.value + ' min'
    },
    'change',
  )
  submit('#rotation', async ({ minutes, fixed }) => {
    const order = {}
    for (const t of sides) {
      const team = confirmed.filter((p) => p.team === t)
      if (!team.length) throw Error('Servono entrambe le squadre')
      const keeper = fixed && team.find((p) => p.profiles?.preferred_role === 'portiere')
      const count = Math.ceil(m.duration_min / minutes)
      const queue = []
      while (queue.length < count) queue.push(...(keeper ? [keeper] : shuffle(team)))
      order[t] = queue.slice(0, count).map((p) => p.id)
    }
    await rpc('generate_goalkeeper_turns', {
      p_match: m.id,
      p_minutes: Number(minutes),
      p_fixed: !!fixed,
      p_order: order,
    })
    drawn = m.id
    toast('Ordine sorteggiato')
    await s.render()
  })
  if (!turns.length) return
  let lock,
    interval,
    prev = -1,
    closed = false,
    audio,
    enabled = false
  const wake = async () => {
    if (enabled && !document.hidden && !closed)
      try {
        lock = await navigator.wakeLock?.request('screen')
        if (closed) lock?.release()
      } catch {}
  }
  on('#sound', async (b) => {
    enabled = !enabled
    if (enabled) {
      if (window.AudioContext) {
        audio = new AudioContext()
        await audio.resume()
      }
      await wake()
    } else {
      lock?.release()
      audio?.close()
      audio = null
    }
    b.textContent = enabled ? 'Disattiva suono e schermo acceso' : 'Attiva suono e schermo acceso'
  })
  function tick() {
    const elapsed = Math.floor((Date.now() - start) / 1000)
    const index = elapsed < 0 ? -1 : Math.floor(elapsed / (m.gk_rotation_min * 60))
    const ended = m.status !== 'scheduled' || elapsed >= m.duration_min * 60
    if (ended || index !== prev) {
      document.querySelectorAll('.turn-table tbody tr').forEach((row, i) => {
        row.classList.toggle('current', !ended && i === index)
        row.classList.toggle('past', ended || i < index)
      })
    }
    if (ended) {
      $('#clock').textContent = m.status === 'cancelled' ? 'Partita annullata' : 'Fine partita'
      $('#sound').hidden = true
      stop()
      return
    }
    const left =
      elapsed < 0 ? -elapsed : Math.min((index + 1) * m.gk_rotation_min, m.duration_min) * 60 - elapsed
    if (prev !== index && prev >= 0) {
      navigator.vibrate?.([300, 120, 300])
      if (audio) {
        const tone = audio.createOscillator()
        tone.connect(audio.destination)
        tone.start()
        tone.stop(audio.currentTime + 0.4)
      }
    }
    if (prev !== index || !$('#remaining')) {
      $('#clock').innerHTML =
        `<section class="card now"><small>${index < 0 ? 'Primo turno · ' + time(0) : 'In porta adesso'}</small><div class="split"><div class="grow">${sides.map((t) => `<div class="team"><i class="dot ${t}"></i><strong>${name(t, Math.max(0, index))}</strong></div>`).join('')}</div>
 <div id="remaining" class="mono" aria-label="${index < 0 ? 'Inizio tra' : 'Cambio tra'}"></div></div>
 ${index >= 0 && index + 1 < total ? `<small>Poi · ${name('A', index + 1)} e ${name('B', index + 1)}</small>` : ''}</section>`
    }
    prev = index
    $('#remaining').textContent =
      left >= 86400
        ? Math.floor(left / 86400) + ' g'
        : (left >= 3600 ? pad(Math.floor(left / 3600)) + ':' : '') +
          pad(Math.floor(left / 60) % 60) +
          ':' +
          pad(left % 60)
  }
  function stop() {
    if (closed) return
    closed = true
    clearInterval(interval)
    lock?.release()
    audio?.close()
    document.removeEventListener('visibilitychange', wake)
  }
  s.cleanup = stop
  document.addEventListener('visibilitychange', wake)
  interval = setInterval(tick, 1000)
  tick()
}
