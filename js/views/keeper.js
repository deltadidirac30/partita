import { state as s, $, esc, submit, on, rpc, toast, icon, segments } from '../core.js'
import { shuffle } from './lineup.js'
import { roundOf } from '../message.js'
import { preview, roundPoster } from '../poster.js'

const sides = ['A', 'B']
const labels = { A: 'Chiari', B: 'Scuri' }
const lengths = [3, 4, 5, 6, 10]
const pad = (n) => String(n).padStart(2, '0')
let drawn
// Immagine del giro, con foto e nomi nell'ordine sorteggiato.
export function roundImage(m, confirmed) {
  const person = (id) => {
    const p = confirmed.find((x) => x.id === id)
    const url = p?.profiles?.photo_url
    return {
      name: p?.profiles?.nickname || 'Ex membro',
      photo: url?.startsWith('https://') ? url : null,
    }
  }
  return roundPoster(
    m,
    Object.fromEntries(sides.map((t) => [t, roundOf(m.goalkeeper_turns, t).map(person)])),
  )
}
// A che punto è il giro: resta su questo telefono, così il timer lo usa chi vuole.
function memory(m, rounds) {
  const key = 'porta:' + m.id
  const draw = sides.map((t) => rounds[t].join()).join('|')
  const fresh = { draw, turn: 0, timer: false, minutes: m.gk_rotation_min, ends: null, left: null }
  let state = fresh
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (saved?.draw === draw) state = { ...fresh, ...saved }
  } catch {}
  if (!lengths.includes(state.minutes)) state.minutes = 5
  const save = () => {
    for (const k of Object.keys(localStorage))
      if (k.startsWith('porta:') && k !== key) localStorage.removeItem(k)
    localStorage.setItem(key, JSON.stringify(state))
  }
  return { state, save }
}
export async function keeper({ m, confirmed, manager }) {
  const rounds = Object.fromEntries(sides.map((t) => [t, roundOf(m.goalkeeper_turns, t)]))
  const done = sides.every((t) => rounds[t].length)
  const nick = (id) => esc(confirmed.find((p) => p.id === id)?.profiles?.nickname || '—')
  const at = (t, turn) => nick(rounds[t][turn % rounds[t].length])
  const ready =
    confirmed.every((p) => p.status === 'confirmed' && p.team) &&
    sides.every((t) => confirmed.some((p) => p.team === t))
  const playable = m.status === 'scheduled'
  const can = manager && playable
  const { state, save } = memory(m, rounds)
  const draw = can
    ? `<form id="rotation"><button id="draw" class="${done ? 'quiet' : 'primary'}" ${ready ? '' : 'disabled'}>${done ? 'Rifai il sorteggio' : icon('dice') + ' Sorteggia il giro'}</button>
 ${ready ? `<label class="row switch"><input type="checkbox" name="fixed">Portiere fisso se disponibile</label>` : `<p>Prima salva entrambe le <a href="#partita/${m.id}/squadre">squadre</a> con tutti i confermati.</p>`}</form>`
    : ''
  $('#panel').innerHTML = done
    ? `${playable ? '<section class="card now" id="now"></section>' : ''}
 <section class="card rounds ${drawn === m.id ? 'rolled' : ''}"><h2>Il giro</h2><div class="columns">${sides
   .map(
     (t) =>
       `<div><span class="team"><i class="dot ${t}"></i>${labels[t]}</span><ol>${rounds[t].map((id, i) => `<li data-turn="${t}${i}"><span>${nick(id)}</span></li>`).join('')}</ol></div>`,
   )
   .join(
     '',
   )}</div><small>${sides.every((t) => rounds[t].length === 1) ? 'Portieri fissi.' : 'Finito il giro si riparte dal primo, sempre nello stesso ordine.'}</small></section>
 <button id="share-round">${icon('share', 18)} Condividi immagine del giro</button>
 ${can ? `<details class="card"><summary>Cambia il sorteggio</summary>${draw}</details>` : ''}`
    : draw +
      `<p class="muted">${can ? (ready ? 'Si sorteggia una volta sola: l’ordine resta lo stesso per tutta la partita.' : '') : 'Giro da sorteggiare: lo prepara chi organizza la partita.'}</p>`
  drawn = null
  on('#share-round', async () => preview([await roundImage(m, confirmed)], toast))
  submit('#rotation', async ({ fixed }) => {
    if (done && !confirm('Sostituire il giro già sorteggiato e avvisare di nuovo i giocatori?'))
      return
    const minutes = lengths.includes(m.gk_rotation_min) ? m.gk_rotation_min : 5
    const order = {}
    for (const t of sides) {
      const team = confirmed.filter((p) => p.team === t)
      if (!team.length) throw Error('Servono entrambe le squadre')
      const keeper = fixed && team.find((p) => p.profiles?.preferred_role === 'portiere')
      const round = keeper ? [keeper] : shuffle(team)
      const count = Math.max(round.length, Math.ceil(m.duration_min / minutes))
      order[t] = Array.from({ length: count }, (_, i) => round[i % round.length].id)
    }
    await rpc('generate_goalkeeper_turns', {
      p_match: m.id,
      p_minutes: minutes,
      p_fixed: !!fixed,
      p_order: order,
    })
    drawn = m.id
    toast('Giro sorteggiato')
    await s.render()
  })
  if (!done || !playable) return

  let audio, lock, interval
  let closed = false
  const length = () => state.minutes * 60000
  const running = () => state.timer && state.ends != null
  async function awake() {
    if (!running() || document.hidden || closed) return
    try {
      const next = await navigator.wakeLock?.request('screen')
      if (closed || !running()) next?.release()
      else {
        lock?.release()
        lock = next
      }
    } catch {}
  }
  // Il suono si può attivare solo dopo un tocco.
  function listen() {
    if (!running() || closed || !window.AudioContext) return
    audio ||= new AudioContext()
    if (audio.state !== 'running') audio.resume().catch(() => {})
  }
  function rest() {
    lock?.release()
    lock = null
  }
  function signal() {
    navigator.vibrate?.([300, 120, 300])
    if (audio?.state !== 'running') return
    for (const delay of [0, 0.5]) {
      const tone = audio.createOscillator()
      tone.frequency.value = 880
      tone.connect(audio.destination)
      tone.start(audio.currentTime + delay)
      tone.stop(audio.currentTime + delay + 0.3)
    }
  }
  function advance() {
    state.turn++
    if (running()) state.ends = Date.now() + length()
    else state.left = null
    save()
    show()
  }
  function show() {
    const left = state.left ?? length()
    $('#now').innerHTML = `<small>In porta adesso</small>
 <div class="split"><div class="grow">${sides.map((t) => `<div class="team"><i class="dot ${t}"></i><strong>${at(t, state.turn)}</strong></div>`).join('')}</div>
 ${state.timer ? '<div id="remaining" class="mono" aria-label="Cambio tra"></div>' : ''}</div>
 <small>Poi · ${at('A', state.turn + 1)} e ${at('B', state.turn + 1)}</small>
 <div class="row">${state.timer ? `<button id="run" class="grow ${running() ? '' : 'primary'}">${running() ? 'Pausa' : left < length() ? 'Riprendi' : 'Avvia il timer'}</button>` : ''}<button id="next" class="grow ${state.timer ? '' : 'primary'}">Cambio fatto</button></div>
 <div><span class="label">Cambi</span>${segments('mode', { eye: 'A occhio', timer: 'Con il timer' }, state.timer ? 'timer' : 'eye', 'Come fare i cambi')}</div>
 ${state.timer ? `<div><span class="label">Minuti per turno</span>${segments('minutes', lengths, state.minutes, 'Minuti per turno')}</div><small>Il timer va solo su questo telefono: tienilo acceso a bordo campo.</small>` : ''}
 ${state.turn || state.ends || state.left ? '<button id="restart" class="quiet">Ricomincia dal primo</button>' : ''}`
    for (const row of document.querySelectorAll('[data-turn]')) {
      const t = row.dataset.turn[0]
      row.classList.toggle(
        'current',
        Number(row.dataset.turn.slice(1)) === state.turn % rounds[t].length,
      )
    }
    on('#next', advance)
    on('#run', () => {
      if (running()) {
        state.left = Math.max(0, state.ends - Date.now())
        state.ends = null
        rest()
      } else {
        state.ends = Date.now() + (state.left ?? length())
        state.left = null
        listen()
        awake()
      }
      save()
      show()
    })
    on('#restart', () => {
      if (!confirm('Ripartire dal primo portiere?')) return
      Object.assign(state, { turn: 0, ends: null, left: null })
      rest()
      save()
      show()
    })
    on(
      '#now input',
      (el) => {
        if (el.name === 'mode') state.timer = el.value === 'timer'
        else state.minutes = Number(el.value)
        Object.assign(state, { ends: null, left: null })
        rest()
        save()
        show()
      },
      'change',
    )
    tick()
  }
  function tick() {
    if (!$('#remaining')) return
    if (running() && Date.now() >= state.ends) {
      // Se il telefono era bloccato recupera i cambi passati; dimenticato acceso, si ferma.
      const late = Date.now() - state.ends
      if (late > 3 * 3600000) Object.assign(state, { ends: null, left: null })
      else {
        const missed = Math.floor(late / length())
        state.turn += 1 + missed
        state.ends += (1 + missed) * length()
        signal()
      }
      save()
      return show()
    }
    const left = Math.ceil((running() ? state.ends - Date.now() : (state.left ?? length())) / 1000)
    $('#remaining').textContent = pad(Math.floor(left / 60)) + ':' + pad(left % 60)
  }
  s.cleanup = () => {
    closed = true
    clearInterval(interval)
    rest()
    audio?.close()
    document.removeEventListener('visibilitychange', awake)
    document.removeEventListener('pointerdown', listen)
  }
  document.addEventListener('visibilitychange', awake)
  document.addEventListener('pointerdown', listen)
  interval = setInterval(tick, 250)
  show()
  awake()
}
