import { guestActions, guestButton, invitation } from './guests.js'
import { overview, personRow, money } from './overview.js'
import { remember } from '../offline.js'
import { run } from './run.js'
import { score } from './score.js'
import { keeper } from './keeper.js'
import { lineup } from './lineup.js'
import { controls } from './alerts.js'
import {
  db,
  cached,
  invalidate,
  task,
  state as s,
  $,
  esc,
  field,
  options,
  icon,
  segments,
  submit,
  on,
  result,
  rpc,
  toast,
  go,
  arrival,
  vote,
  skillsOf,
} from '../core.js'
const date = (
  v,
  opts = {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  },
) => new Date(v).toLocaleString('it-IT', opts)
const occupied = (p) => ['confirmed', 'needs_reconfirm'].includes(p.status)
export const open = (m) => m.status === 'scheduled' && Date.parse(m.starts_at) > Date.now()
export const tabs = {
  riepilogo: 'Riepilogo',
  iscritti: 'Giocatori',
  squadre: 'Squadre',
  porta: 'Porta',
  risultato: 'Risultato',
  corsa: 'Corsa',
}
export const sections = {
  corsa: run,
  risultato: score,
  porta: keeper,
  squadre: lineup,
  riepilogo: overview,
  iscritti: players,
}
export async function home() {
  const list = await cached(
    'game:home:' + s.group.id,
    () =>
      result(
        db
          .from('matches')
          .select('*,match_players(status,paid)')
          .eq('group_id', s.group.id)
          .order('starts_at'),
      ),
    8000,
  )
  const next = list.filter(open),
    past = list.filter((m) => !open(m)).reverse()
  remember(next)
  const item = (m) => {
    const players = m.match_players.filter(occupied)
    const booked = m.field_booked ? 'campo prenotato' : 'campo da prenotare'
    return `<a class="card fixture" href="#partita/${m.id}">
 <div class="split sub"><span>${date(m.starts_at)} · Calcio a ${m.format}</span>${icon('next', 18)}</div>
 <div class="split"><h2>${esc(m.field_name)}</h2>${m.status === 'played' ? `<b>${m.score_a} – ${m.score_b}</b>` : ''}</div>
 ${m.status === 'cancelled' ? '<small>Annullata</small>' : open(m) ? `<div class="meter"><div style="width:${(100 * players.length) / m.capacity}%"></div><div style="width:${(100 * players.filter((p) => p.paid).length) / m.capacity}%"></div></div><small>${players.length}/${m.capacity} · ${players.filter((p) => p.paid).length} pagati · ${booked}${arrival(m) ? ' · ' + esc(arrival(m)) : ''}</small>` : ''}</a>`
  }
  $('main').innerHTML =
    `<div class="split"><h1>Partite</h1><a class="btn primary" href="#nuova">${icon('plus', 18)} Nuova partita</a></div>
 ${next.length ? '<h2>Prossima partita</h2>' : ''}${next.map(item).join('') || '<section class="card"><h2>Si gioca?</h2><p>Non ci sono partite in programma. Crea la prossima e avvisa il gruppo.</p></section>'}
 ${past.length ? '<h2>Archivio</h2>' + past.map(item).join('') : ''}`
}
export function mapAt(el, lat, lng, zoom = 16) {
  const map = L.map(el).setView([lat, lng], zoom)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map)
  return map
}
export async function editor(id) {
  const m = id ? await result(db.from('matches').select('*').eq('id', id).single()) : null
  if (m && (m.group_id !== s.group.id || !(s.admin || m.created_by === s.user.id) || !open(m)))
    return go('partita/' + id)
  const fields = await result(
    db.from('fields').select('*').eq('group_id', s.group.id).order('name'),
  )
  // Si gioca all'ora piena o alla mezz'ora: di default domani alle 21:00.
  const start = m ? new Date(m.starts_at) : new Date(Date.now() + 86400000)
  if (!m) start.setHours(21, 0, 0, 0)
  const pad = (n) => String(n).padStart(2, '0')
  const day = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
  const clock = `${pad(start.getHours())}:${pad(start.getMinutes())}`
  const slots = []
  for (let h = 7; h < 24; h++) for (const min of ['00', '30']) slots.push(`${pad(h)}:${min}`)
  if (!slots.includes(clock)) slots.push(clock)
  slots.sort()
  const savedLink = (id) => fields.find((f) => f.id === id)?.payment_url || ''
  $('main').innerHTML = `<h1>${m ? 'Modifica' : 'Nuova partita'}</h1>
 <form id="match" class="card">
 <div class="row"><label class="grow">Giorno<input type="date" name="day" value="${day}" required></label>
 <label class="grow">Ora<select name="time">${options(Object.fromEntries(slots.map((t) => [t, t])), clock)}</select></label></div>
 ${
   m
     ? ''
     : `<div>Calcio a${segments('format', [5, 6, 7, 8, 11], 5, 'Formato')}</div>
 ${field('Durata (minuti)', 'duration', 'number', 60, 'required min="20" max="240"')}`
 }
 <label>Campo<select name="field">${options({ '': 'Nuovo campo', ...Object.fromEntries(fields.map((f) => [f.id, f.name])) }, m?.field_id || fields[0]?.id)}</select></label>
 <div id="venue" class="stack">${field('Nome del campo', 'name', 'text', '', 'maxlength="80"')}
 <label>Indirizzo<input name="address" form="search"></label><button form="search">Cerca sulla mappa</button>
 <small id="pin">Tocca la mappa per posizionare lo spillo.</small><div class="map" id="map"></div></div>
 ${
   m
     ? '<small>Se cambi orario o campo, gli iscritti dovranno riconfermare.</small>'
     : `
 ${field('Quota a testa (€)', 'price', 'number', '', 'step="0.01" min="0" max="9999.99"')}
 ${field('Link di pagamento', 'payment', 'url', savedLink(m?.field_id || fields[0]?.id), 'pattern="https://.+" placeholder="https://"')}
 <small>Il link resta salvato sul campo: la prossima volta si compila da solo.</small>
 <label>Note<textarea name="notes" maxlength="1500"></textarea></label>`
 }
 <button class="primary">${m ? 'Salva modifiche' : 'Crea partita'}</button></form><form id="search"></form>`
  const map = mapAt('map', 42.3, 12.5, 5)
  s.cleanup = () => map.remove()
  let marker
  function point(lat, lng) {
    if (marker) marker.remove()
    marker = L.marker([lat, lng]).addTo(map)
    $('#pin').textContent =
      'Posizione selezionata · ' + Number(lat).toFixed(5) + ', ' + Number(lng).toFixed(5)
  }
  map.on('click', (e) => point(e.latlng.lat, e.latlng.lng))
  let prefilled = $('[name=payment]')?.value || ''
  const toggle = () => {
    const pay = $('[name=payment]')
    if (pay && pay.value === prefilled) pay.value = prefilled = savedLink($('[name=field]').value)
    $('#venue').hidden = !!$('[name=field]').value
    if (!$('#venue').hidden) map.invalidateSize()
  }
  toggle()
  on('[name=field]', toggle, 'change')
  submit('#search', async ({ address }) => {
    if (!address.trim()) throw Error('Scrivi un indirizzo')
    if (
      Date.now() - Number(localStorage.searchTime || 0) < 1100 ||
      !(await rpc('reserve_search', {}))
    )
      throw Error('Attendi un secondo e riprova')
    localStorage.searchTime = Date.now()
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.search = new URLSearchParams({
      q: address,
      format: 'jsonv2',
      limit: 1,
    })
    const [place] = await (await fetch(url)).json()
    if (!place) throw Error('Indirizzo non trovato')
    point(place.lat, place.lon)
    map.setView([place.lat, place.lon], 17)
  })
  submit('#match', async ({ day, time, field, name, ...details }) => {
    const when = new Date(day + 'T' + time)
    if (when <= new Date()) throw Error('Scegli una data futura')
    if (!field) {
      if (!marker || !name.trim()) throw Error('Dai un nome al campo e posiziona lo spillo')
      const { lat, lng } = marker.getLatLng()
      field = (
        await result(
          db
            .from('fields')
            .insert({
              name: name.trim(),
              lat,
              lng,
              address: $('[name=address]').value,
              created_by: s.user.id,
              group_id: s.group.id,
            })
            .select()
            .single(),
        )
      ).id
    }
    const args = { p_field: field, p_start: when.toISOString() }
    if (m) await rpc('change_match', { ...args, p_match: id })
    else
      id = await rpc('create_match', {
        ...args,
        p_group: s.group.id,
        p_details: details,
      })
    go('partita/' + id)
  })
}
function loadMatch(id) {
  return cached('game:match:' + id, () =>
    result(
      db
        .from('matches')
        .select(
          '*,match_players(*,profiles!match_players_user_id_fkey(*),guests(name,rating)),match_lineups(*),goalkeeper_turns(*),match_events(*)',
        )
        .eq('id', id)
        .order('waitlist_since', { referencedTable: 'match_players' })
        .order('id', { referencedTable: 'match_players' })
        .order('turn_index', { referencedTable: 'goalkeeper_turns' })
        .order('minute', { referencedTable: 'match_events' })
        .single(),
    ),
  )
}
// La stessa iscrizione Realtime segue tutte le schede della partita.
function follow(id) {
  if (s.following === id) return
  s.following = id
  let timer
  const refresh = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () =>
        task(async () => {
          if (s.following !== id) return
          invalidate('game:')
          const tab = location.hash.split('/')[2] || 'riepilogo'
          // Non interrompere le modifiche a formazione, risultato o traccia GPS.
          if (!['riepilogo', 'iscritti', 'porta'].includes(tab)) return
          const m = await loadMatch(id)
          if (s.following !== id || tab !== (location.hash.split('/')[2] || 'riepilogo')) return
          if (snapshot(m, tab) !== s.snapshot) await s.render()
        }),
      200,
    )
  }
  const channel = db
    .channel('match-' + id)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'match_players',
        filter: 'match_id=eq.' + id,
      },
      refresh,
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'matches',
        filter: 'id=eq.' + id,
      },
      refresh,
    )
    .subscribe()
  s.unwatch = () => {
    s.following = null
    s.unwatch = null
    s.snapshot = null
    clearTimeout(timer)
    db.removeChannel(channel)
    invalidate('game:match:')
  }
}
function snapshot(m, tab) {
  // Lascia attivo il timer dei portieri se è cambiata solo una quota.
  return JSON.stringify(
    tab === 'porta'
      ? [
          m.starts_at,
          m.status,
          m.gk_rotation_min,
          m.goalkeeper_turns,
          m.match_players.map((p) => [p.id, p.team, p.status]),
        ]
      : m,
  )
}
export async function detail(id, section = 'riepilogo') {
  const hash = location.hash
  const m = await loadMatch(id)
  if (location.hash !== hash || !s.user) return
  if (m.group_id !== s.group.id) {
    localStorage.active = m.group_id
    invalidate()
    return s.render()
  }
  follow(id)
  s.snapshot = snapshot(m, section)
  const list = m.match_players.map((p) =>
    p.guest_id
      ? {
          ...p,
          profiles: { nickname: p.guests?.name || 'Esterno' },
          rating: p.guests?.rating,
        }
      : p,
  )
  const confirmed = list.filter(occupied),
    waiting = list.filter((p) => p.status === 'waitlist'),
    me = list.find((p) => p.user_id === s.user.id)
  const manager = s.admin || m.created_by === s.user.id
  const start = new Date(m.starts_at)
  const end = new Date(+start + m.duration_min * 60000)
  const day = date(m.starts_at, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  const time = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  const compact = section === 'squadre' || section === 'porta'
  const back = `<a class="btn square" aria-label="Indietro" href="${compact ? '#partita/' + id : '#partite'}">${icon('chevron-left', 18)}</a>`
  $('main').className = 'match'
  $('main').innerHTML = `${
    compact
      ? `<div class="compact row">${back}<span class="grow">${section === 'squadre' ? 'Squadre' : 'Giro dei portieri'}</span><span id="modules" class="mono muted"></span></div>`
      : `<div class="split title-row">${back}${
          manager && open(m)
            ? `<details class="menu"><summary class="btn square" aria-label="Altre azioni">${icon('ellipsis', 18)}</summary>
 <div class="menu-list"><a href="#modifica/${m.id}">${icon('pencil', 18)} Modifica orario o campo</a>
 <button id="cancel" class="danger">${icon('x', 18)} Annulla partita</button></div></details>`
            : ''
        }</div>
 <section><p class="sub">${day[0].toUpperCase() + day.slice(1)} · ${time(start)}–${time(end)}</p>
 <h1>${esc(m.field_name)}</h1><div class="chips"><span>Calcio a ${m.format}</span>${m.price_per_person ? `<span>${money(m.price_per_person)} a testa</span>` : ''}<span>Chiari vs Scuri</span>${open(m) ? '' : `<span>${m.status === 'cancelled' ? 'Annullata' : m.status === 'played' ? 'Giocata' : 'Iscrizioni chiuse'}</span>`}</div>${arrival(m) ? `<p class="arrival">${icon('map-pin', 17)}<strong>${esc(arrival(m))}</strong></p>` : ''}</section>`
  }
 <div class="tabs" aria-label="Sezioni della partita">${Object.entries(tabs)
   .map(
     ([k, label]) =>
       `<a class="btn ${section === k ? 'active' : ''}" ${section === k ? 'aria-current="page"' : ''} href="#partita/${id}/${k}">${label}</a>`,
   )
   .join('')}</div>
 <div id="panel" class="stack appear"></div>`
  on('#cancel', async () => {
    if (confirm('Annullare la partita e avvisare gli iscritti?')) {
      await rpc('change_match', { p_match: m.id, p_start: null, p_field: null })
      await s.render()
    }
  })
  const active = $('.tabs .active')
  if (active) {
    const tabs = active.parentNode
    const delta = active.getBoundingClientRect().right - tabs.getBoundingClientRect().right
    if (delta > 0) tabs.scrollLeft = delta + 20
  }
  await (Object.hasOwn(sections, section) ? sections[section] : players)({
    m,
    confirmed,
    waiting,
    me,
    manager,
  })
  if (!Object.hasOwn(sections, section) || ['iscritti', 'riepilogo'].includes(section)) {
    const delay = Date.parse(m.starts_at) - Date.now()
    const closing = delay > 0 && delay < 2147483000 ? setTimeout(s.render, delay) : null
    const dispose = s.cleanup
    s.cleanup = () => {
      clearTimeout(closing)
      dispose?.()
    }
  }
}
// La domanda principale della partita: ci sei o no? Sempre in cima e grande.
export function rsvp(m, me, confirmed, waiting) {
  if (!open(m) || me?.status === 'needs_reconfirm') return ''
  const when = new Date(m.starts_at)
  const day = when.toLocaleDateString('it-IT', { weekday: 'long' })
  const hour = when.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  const free = m.capacity - confirmed.length
  const seats = `${confirmed.length}/${m.capacity} · ${free > 0 ? (free === 1 ? '1 posto libero' : free + ' posti liberi') : 'al completo'}`
  const status = me?.status
  if (status === 'confirmed')
    return `<section class="card rsvp done"><div class="row"><span class="badge">${icon('check', 22)}</span>
 <div class="grow"><strong>Ci sei</strong><small>Il posto è tuo · ${seats}</small></div></div>
 <button id="leave" class="quiet">Non posso più venire</button></section>`
  if (status === 'waitlist')
    return `<section class="card rsvp queue"><div class="row"><span class="badge">${waiting.indexOf(me) + 1}°</span>
 <div class="grow"><strong>Sei in lista d’attesa</strong><small>Se si libera un posto entri in automatico · ${seats}</small></div></div>
 <button id="leave" class="quiet">Esci dalla lista</button></section>`
  return `<section class="card rsvp ask"><h2>${status === 'declined' ? 'Hai detto di no' : `Ci sei ${day} alle ${hour}?`}</h2>
 <div class="choice"><button id="yes" class="yes">${icon('check', 22)}${free > 0 ? 'Ci sono' : 'Mettimi in lista'}</button>
 ${status === 'declined' ? '' : `<button id="no" class="nope">${icon('x', 22)}Non ci sono</button>`}</div>
 <small>${seats}</small></section>`
}
export async function answer(m, action) {
  const response = await rpc(action, { p_match: m.id })
  toast(
    {
      confirmed: 'Posto confermato',
      waitlist: 'Sei in lista d’attesa',
      needs_reconfirm: 'Riconferma il posto',
    }[response] || (action === 'leave_match' ? 'Hai detto di no' : 'Posto riconfermato'),
  )
  await s.render()
}
async function players({ m, confirmed, waiting, me, manager }) {
  const skills = await skillsOf(m.group_id)
  const rating = (p) => (p.guest_id ? p.rating : skills[p.user_id])
  const rate = (p) =>
    `<label class="rate">Voto<select data-rate="${p.guest_id}" aria-label="Voto di ${esc(p.profiles.nickname)}">${options({ '': '–', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, p.rating ?? '')}</select></label>`
  const row = (p) => {
    const manageGuest = manager && open(m) && p.guest_id
    const needs = p.status === 'needs_reconfirm'
    const claim = needs || (p.status === 'waitlist' && confirmed.length < m.capacity)
    const action = manageGuest
      ? `<div class="stack">${claim ? `<button data-accept="${p.guest_id}">Conferma</button>` : ''}<button aria-label="Rimuovi ${esc(p.profiles.nickname)}" class="danger" data-remove="${p.guest_id}">Rimuovi</button></div>`
      : p.paid
        ? '<span class="pill good">Pagato</span>'
        : ''
    const score = rating(p) != null ? 'Voto ' + vote(rating(p)) : p.guest_id ? 'Senza voto' : ''
    return personRow(
      p,
      [invitation(p), needs ? 'Da riconfermare' : '', manager && p.guest_id ? '' : score]
        .filter(Boolean)
        .join(' · '),
      manager && p.guest_id ? `<div class="stack">${rate(p)}${action}</div>` : action,
    )
  }
  $('#panel').innerHTML =
    `<div id="changes" class="stack"></div>${rsvp(m, me, confirmed, waiting)}<section class="card"><div class="big">${confirmed.length}/${m.capacity} posti</div>
 <progress aria-label="Posti occupati" value="${confirmed.length}" max="${m.capacity}"></progress>
 
 
 </section><section class="card block"><h2>Giocatori · ${confirmed.length}</h2>${confirmed.map(row).join('') || '<p class="inset muted">Nessun posto confermato.</p>'}${waiting.length ? '<h2>Lista d’attesa</h2>' + waiting.map(row).join('') : ''}</section>
 ${manager && open(m) ? guestButton : ''}<section class="card"><h2>Info partita</h2><span>Chiari vs Scuri</span>
 ${m.notes ? '<p class="notes">' + esc(m.notes) + '</p>' : ''}
 ${m.price_per_person != null ? `<strong>Quota ${Number(m.price_per_person).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}</strong>` : ''}
 ${m.payment_url?.startsWith('https://') ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(m.payment_url)}">Paga la quota ${icon('external-link', 16)}</a>` : ''}
 ${me?.status === 'confirmed' && (m.price_per_person || m.payment_url) ? `<label class="row"><input id="paid" type="checkbox" ${me.paid ? 'checked' : ''}>Ho pagato</label>` : ''}
 ${m.field_address ? '<p>' + esc(m.field_address) + '</p>' : ''}<div id="map" class="map"></div>
 <a class="btn" href="${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'https://maps.apple.com/?ll=' : 'https://www.google.com/maps/search/?api=1&query='}${m.field_lat},${m.field_lng}" target="_blank" rel="noopener">Apri in Mappe ${icon('external-link', 16)}</a></section><div id="controls" class="stack"></div>`
  if (m.field_lat != null) {
    const map = mapAt('map', m.field_lat, m.field_lng)
    L.marker([m.field_lat, m.field_lng]).addTo(map)
    s.cleanup = () => map.remove()
  }
  if (manager && open(m)) guestActions(m, [...confirmed, ...waiting])
  on(
    '[data-rate]',
    async (el) => {
      await rpc('rate_guest', {
        p_guest: el.dataset.rate,
        p_rating: el.value ? Number(el.value) : null,
      })
      toast('Voto salvato')
      await s.render()
    },
    'change',
  )
  on('#yes', () => answer(m, 'join_match'))
  on('#no', () => answer(m, 'leave_match'))
  on('#leave', () => {
    if (confirm(me?.status === 'confirmed' ? 'Liberi il tuo posto?' : 'Esci dalla lista d’attesa?'))
      return answer(m, 'leave_match')
  })
  const pay = async (user, paid) => {
    await rpc('payment', { p_match: m.id, p_user: user, p_paid: paid })
    await s.render()
  }
  await controls(m, me, manager, open(m))
  on('#paid', (el) => pay(s.user.id, el.checked), 'change')
}
