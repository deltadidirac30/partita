import { db, state as s, $, esc, field, submit, on, result, rpc, toast } from '../core.js'
import { shuffle } from './lineup.js'
const sides = ['A', 'B']
export async function keeper({ m, confirmed, manager }) {
  const turns = await result(
    db.from('goalkeeper_turns').select('*').eq('match_id', m.id).order('turn_index'),
  )
  const start = Date.parse(m.starts_at)
  const time = (min) =>
    new Date(start + min * 60000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  const name = (t, i) => {
    const id = turns.find((x) => x.team === t && x.turn_index === i)?.user_id
    return esc(confirmed.find((p) => p.user_id === id)?.profiles?.nickname || '—')
  }
  const total = Math.ceil(m.duration_min / m.gk_rotation_min)
  $('#panel').innerHTML = `${
    manager && m.status === 'scheduled'
      ? `<form class="card" id="rotation">
 ${field('Minuti per turno', 'minutes', 'number', m.gk_rotation_min, 'min="1" max="30" required')}
 <label class="row"><input type="checkbox" name="fixed">Portiere fisso se disponibile</label>
 <button class="primary">${turns.length ? 'Rigenera' : 'Genera turni'}</button></form>`
      : ''
  }
 ${
   turns.length
     ? `<button class="primary" id="live">In campo</button><div id="clock" aria-live="off"></div>
 <table><thead><tr><th>Orario</th><th>Squadra A</th><th>Squadra B</th></tr></thead><tbody>
 ${Array.from({ length: total }, (_, i) => `<tr><td>${time(i * m.gk_rotation_min)}–${time(Math.min((i + 1) * m.gk_rotation_min, m.duration_min))}</td><td>${name('A', i)}</td><td>${name('B', i)}</td></tr>`).join('')}</tbody></table>`
     : '<p>Salva prima le squadre, poi genera i turni.</p>'
 }`
  submit('#rotation', async ({ minutes, fixed }) => {
    const order = {}
    for (const t of sides) {
      const team = confirmed.filter((p) => p.team === t)
      if (!team.length) throw Error('Servono entrambe le squadre')
      const keeper = fixed && team.find((p) => p.profiles.preferred_role === 'portiere')
      const count = Math.ceil(m.duration_min / minutes)
      const queue = []
      while (queue.length < count) queue.push(...(keeper ? [keeper] : shuffle(team)))
      order[t] = queue.slice(0, count).map((p) => p.user_id)
    }
    await rpc('generate_goalkeeper_turns', {
      p_match: m.id,
      p_minutes: Number(minutes),
      p_fixed: !!fixed,
      p_order: order,
    })
    await s.render()
  })
  on('#live', async (btn) => {
    let lock,
      interval,
      prev = -1,
      closed = false
    const audio = window.AudioContext ? new AudioContext() : null
    const wake = async () => {
      if (!document.hidden && !closed)
        try {
          lock = await navigator.wakeLock?.request('screen')
          if (closed) lock?.release()
        } catch {}
    }
    function tick() {
      const elapsed = Math.floor((Date.now() - start) / 1000)
      const index = Math.floor(elapsed / (m.gk_rotation_min * 60))
      if (m.status === 'cancelled' || index >= total || elapsed >= m.duration_min * 60) {
        $('#clock').textContent = m.status === 'cancelled' ? 'Partita annullata' : 'Fine partita'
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
      prev = index
      $('#clock').innerHTML =
        `<section class="card"><small>${elapsed < 0 ? 'Inizio tra' : 'Cambio tra'}</small><div class="big">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</div>
 ${sides.map((t) => `<p>Squadra ${t} · <strong>${name(t, Math.max(0, index))}</strong><br>Prossimo · ${name(t, Math.max(0, index) + 1)}</p>`).join('')}</section>`
    }
    function stop() {
      if (closed) return
      closed = true
      clearInterval(interval)
      lock?.release()
      audio?.close()
      document.removeEventListener('visibilitychange', wake)
    }
    btn.hidden = true
    s.cleanup = stop
    document.addEventListener('visibilitychange', wake)
    wake()
    interval = setInterval(tick, 1000)
    tick()
  })
}
