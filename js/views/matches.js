import { remember } from '../offline.js'
import { run } from './run.js'
import { score } from './score.js'
import { keeper } from './keeper.js'
import { lineup } from './lineup.js'
import { controls } from './alerts.js'
import {
  db,
  state as s,
  $,
  esc,
  field,
  options,
  avatar,
  submit,
  on,
  result,
  rpc,
  toast,
  go,
} from '../core.js'
const date = (
  v,
  opts = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
) => new Date(v).toLocaleString('it-IT', opts)
const occupied = (p) => ['confirmed', 'needs_reconfirm'].includes(p.status)
const open = (m) => m.status === 'scheduled' && Date.parse(m.starts_at) > Date.now()
export const colors = {
  '#ffffff': 'Bianca',
  '#121212': 'Nera',
  '#d62035': 'Rossa',
  '#185adb': 'Blu',
  '#ffe438': 'Gialla',
  '#009954': 'Verde',
  '#ff7700': 'Arancione',
}
export const shirt = (m, t) => m['shirt_color_' + t.toLowerCase()]
export const tabs = {
  iscritti: 'Iscritti',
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
  iscritti: players,
}
export async function home() {
  const list = await result(
    db.from('matches').select('*,match_players(status)').eq('group_id', s.group.id).order('starts_at'),
  )
  const next = list.filter(open),
    past = list.filter((m) => !open(m)).reverse()
  remember(next)
  const item = (m, i) => `<a class="card fixture ${!i && open(m) ? 'hero' : ''}" href="#partita/${m.id}">
 <span>${m.status === 'cancelled' ? 'Annullata' : date(m.starts_at)} · Calcio a ${m.format}</span>
 <h2>${esc(m.field_name)}</h2><b class="big">${m.status === 'played' ? m.score_a + ' – ' + m.score_b : m.match_players.filter(occupied).length + '/' + m.capacity + ' posti'}</b></a>`
  $('main').innerHTML =
    `<div class="split"><h1>Partite</h1><a class="btn primary" href="#nuova">+ Nuova partita</a></div>
 ${next.map(item).join('') || '<section class="card"><h2>Si gioca?</h2><p>Non ci sono partite in programma. Crea la prossima e avvisa il gruppo.</p></section>'}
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
const colorPicker = (team, color) => `<div class="grow stack"><label>Maglia ${team.toUpperCase()}
 <select data-color="${team}">${options({ ...colors, '': 'Personalizzata' }, color)}</select></label>
 <input aria-label="Colore ${team.toUpperCase()}" name="${team}" type="color" value="${color}"></div>`
export async function editor(id) {
  const m = id ? await result(db.from('matches').select('*').eq('id', id).single()) : null
  const fields = await result(db.from('fields').select('*').eq('group_id', s.group.id).order('name'))
  const start = new Date(m?.starts_at || Date.now() + 86400000)
  const local = new Date(+start - start.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  $('main').innerHTML = `<h1>${m ? 'Modifica' : 'Nuova partita'}</h1>
 <form id="match" class="card">
 ${field('Inizio', 'start', 'datetime-local', local)}
 ${
   m
     ? ''
     : `<div class="row"><label class="grow">Calcio a<select name="format">${options({ 5: 5, 6: 6, 7: 7, 8: 8, 11: 11 }, 5)}</select></label>
 <div class="grow">${field('Minuti', 'duration', 'number', 60, 'required min="20" max="240"')}</div></div>`
 }
 <label>Campo<select name="field">${options({ '': 'Nuovo campo', ...Object.fromEntries(fields.map((f) => [f.id, f.name])) }, m?.field_id)}</select></label>
 <div id="venue" class="stack">${field('Nome del campo', 'name', 'text', '', 'maxlength="80"')}
 <label>Indirizzo<input name="address" form="search"></label><button form="search">Cerca sulla mappa</button>
 <small id="pin">Tocca la mappa per posizionare lo spillo.</small><div class="map" id="map"></div></div>
 ${
   m
     ? '<small>Se cambi orario o campo, gli iscritti dovranno riconfermare.</small>'
     : `
 ${field('Quota a testa (€)', 'price', 'number', '', 'step="0.01" min="0" max="9999.99"')}
 ${field('Link di pagamento', 'payment', 'url', '', 'pattern="https://.+" placeholder="https://"')}
 <div class="row">${colorPicker('a', '#ffffff')}${colorPicker('b', '#185adb')}</div>
 <label>Note<textarea name="notes" maxlength="1500"></textarea></label>`
 }
 <button class="primary">${m ? 'Salva modifiche' : 'Crea partita'}</button></form><form id="search"></form>`
  on(
    '[data-color]',
    (el) => {
      const picker = $('[name=' + el.dataset.color + ']')
      if (el.value) picker.value = el.value
      else picker.click()
    },
    'change',
  )
  on(
    'input[type=color]',
    (el) => {
      $('[data-color=' + el.name + ']').value = colors[el.value] ? el.value : ''
    },
    'input',
  )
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
  const toggle = () => {
    $('#venue').hidden = !!$('[name=field]').value
    if (!$('#venue').hidden) map.invalidateSize()
  }
  toggle()
  on('[name=field]', toggle, 'change')
  submit('#search', async ({ address }) => {
    if (!address.trim()) throw Error('Scrivi un indirizzo')
    if (Date.now() - Number(localStorage.searchTime || 0) < 1100 || !(await rpc('reserve_search', {})))
      throw Error('Attendi un secondo e riprova')
    localStorage.searchTime = Date.now()
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.search = new URLSearchParams({ q: address, format: 'jsonv2', limit: 1 })
    const [place] = await (await fetch(url)).json()
    if (!place) throw Error('Indirizzo non trovato')
    point(place.lat, place.lon)
    map.setView([place.lat, place.lon], 17)
  })
  submit('#match', async ({ start, field, name, ...details }) => {
    const when = new Date(start)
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
    else id = await rpc('create_match', { ...args, p_group: s.group.id, p_details: details })
    go('partita/' + id)
  })
}
export async function detail(id, section = 'iscritti') {
  const m = await result(db.from('matches').select('*').eq('id', id).single())
  if (m.group_id !== s.group.id) {
    localStorage.active = m.group_id
    return s.render()
  }
  const list = await result(
    db
      .from('match_players')
      .select('*,profiles(*)')
      .eq('match_id', id)
      .order('waitlist_since')
      .order('user_id'),
  )
  const confirmed = list.filter(occupied),
    waiting = list.filter((p) => p.status === 'waitlist'),
    me = list.find((p) => p.user_id === s.user.id)
  const manager = s.admin || m.created_by === s.user.id
  $('main').innerHTML =
    `<a href="#partite">← Partite</a><section class="card hero"><strong>${date(m.starts_at)} · ${m.duration_min} min</strong>
 <h1>${esc(m.field_name)}</h1><span>Calcio a ${m.format} · ${m.status === 'cancelled' ? 'Annullata' : open(m) ? 'Iscrizioni aperte' : 'Iscrizioni chiuse'}</span></section>
 <div class="tabs" aria-label="Sezioni della partita">${Object.entries(tabs)
   .map(
     ([k, label]) =>
       `<a class="btn ${section === k ? 'active' : ''}" href="#partita/${id}/${k}">${label}</a>`,
   )
   .join('')}</div>
 <div id="panel" class="stack"></div>`
  $('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  await (Object.hasOwn(sections, section) ? sections[section] : players)({
    m,
    confirmed,
    waiting,
    me,
    manager,
  })
  if (!Object.hasOwn(sections, section) || section === 'iscritti') {
    let timer
    const refresh = () => {
      clearTimeout(timer)
      timer = setTimeout(s.render, 250)
    }
    const channel = db
      .channel('match-' + id)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'match_players', filter: 'match_id=eq.' + id },
        refresh,
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'matches', filter: 'id=eq.' + id },
        refresh,
      )
      .subscribe()
    const delay = Date.parse(m.starts_at) - Date.now()
    const closing = delay > 0 && delay < 2147483000 ? setTimeout(refresh, delay) : null
    const dispose = s.cleanup
    s.cleanup = () => {
      clearTimeout(timer)
      clearTimeout(closing)
      db.removeChannel(channel)
      dispose?.()
    }
  }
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
  const row = (
    p,
  ) => `<div class="row">${avatar(p.profiles)}<span class="grow">${esc(p.profiles?.nickname)}${p.status === 'needs_reconfirm' ? '<br><small>Da riconfermare</small>' : ''}</span>
 ${p.paid ? (manager && p.user_id !== s.user.id ? `<button data-verify="${p.user_id}">${p.verified ? 'Verificato ✓' : 'Verifica quota'}</button>` : p.verified ? 'Verificato ✓' : 'Pagato ✓') : ''}</div>`
  $('#panel').innerHTML =
    `<div id="changes" class="stack"></div><section class="card"><div class="big">${confirmed.length}/${m.capacity} posti</div>
 <progress aria-label="Posti occupati" value="${confirmed.length}" max="${m.capacity}"></progress>
 ${me?.status === 'waitlist' ? `<strong>Sei ${waiting.indexOf(me) + 1}° in lista d’attesa</strong>` : ''}
 ${open(m) && me?.status !== 'needs_reconfirm' ? `<div class="row"><button id="yes" class="primary grow">Ci sono${me?.status === 'confirmed' ? ' ✓' : ''}</button><button id="no" class="grow">Non ci sono${me?.status === 'declined' ? ' ✓' : ''}</button></div>` : ''}
 ${confirmed.map(row).join('')}${waiting.length ? '<h2>Lista d’attesa</h2>' + waiting.map(row).join('') : ''}</section>
 <section class="card"><h2>Info partita</h2><div class="row">${['A', 'B'].map((t) => `<span class="swatch" style="background:${esc(shirt(m, t))}"></span>${t} · ${colors[shirt(m, t)] || esc(shirt(m, t))}`).join('')}</div>
 ${m.notes ? '<p class="notes">' + esc(m.notes) + '</p>' : ''}
 ${m.price_per_person != null ? `<strong>Quota ${Number(m.price_per_person).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })}</strong>` : ''}
 ${m.payment_url?.startsWith('https://') ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(m.payment_url)}">Paga la quota ↗</a>` : ''}
 ${me?.status === 'confirmed' && (m.price_per_person || m.payment_url) ? `<label class="row"><input id="paid" type="checkbox" ${me.paid ? 'checked' : ''}>Ho pagato</label>` : ''}
 ${m.field_address ? '<p>' + esc(m.field_address) + '</p>' : ''}<div id="map" class="map"></div>
 <a class="btn" href="${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? 'https://maps.apple.com/?ll=' : 'https://www.google.com/maps/search/?api=1&query='}${m.field_lat},${m.field_lng}" target="_blank" rel="noopener">Apri in Mappe ↗</a></section><div id="controls" class="stack"></div>`
  if (m.field_lat != null) {
    const map = mapAt('map', m.field_lat, m.field_lng)
    L.marker([m.field_lat, m.field_lng]).addTo(map)
    s.cleanup = () => map.remove()
  }
  on('#yes', () => answer(m, 'join_match'))
  on('#no', () => answer(m, 'leave_match'))
  const pay = async (user, paid) => {
    await rpc('payment', { p_match: m.id, p_user: user, p_paid: paid })
    await s.render()
  }
  await controls(m, me, manager, open(m))
  on('#paid', (el) => pay(s.user.id, el.checked), 'change')
  on('[data-verify]', (b) =>
    pay(b.dataset.verify, !confirmed.find((p) => p.user_id === b.dataset.verify).verified),
  )
}
