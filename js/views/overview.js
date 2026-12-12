import { invitation, guestActions, guestButton } from './guests.js'
import {
  $,
  state as s,
  esc,
  on,
  submit,
  avatar,
  icon,
  rpc,
  toast,
  arrival,
  SITE_URL,
} from '../core.js'
import { controls } from './alerts.js'
import { open } from './matches.js'

export const money = (n) =>
  Number(n || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + ' €'
export const person = (p) => p.profiles?.nickname || 'Ex membro'
export function personRow(p, subtitle = '', action = '') {
  return `<div class="person row">${avatar(p.profiles, p.guest_id)}<div class="grow">${esc(person(p))}${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div>${action}</div>`
}
export function ready(players) {
  return (
    players.every((p) => p.team && p.status === 'confirmed') &&
    ['A', 'B'].every((t) => players.some((p) => p.team === t))
  )
}
export async function overview({ m, confirmed, waiting, manager, me }) {
  const can = manager && m.status !== 'cancelled'
  const n = confirmed.length,
    paid = confirmed.filter((p) => p.paid),
    due = confirmed.filter((p) => !p.paid)
  const quota = Number(m.price_per_person || 0),
    free = m.capacity - n
  const guests = confirmed.filter((p) => p.guest_id)
  const missing = confirmed.filter((p) => p.status === 'needs_reconfirm').length
  const cost = !!(quota || m.payment_url)
  const bar = (percent) => (100 * percent) / m.capacity + '%'
  const action = (a, p, value, text) =>
    `<button data-action="${a}" data-player="${p.id}" data-value="${value}">${text}</button>`
  function payment(p) {
    const badge = `<span class="pill ${p.paid ? 'good' : 'warn'}">${p.paid ? (p.verified ? 'Verificato' : 'Pagato') : quota ? money(quota) : 'Da pagare'}</span>`
    const row = personRow(p, invitation(p), badge)
    if (!can) return row
    return `<details><summary>${row}</summary><div class="row wrap inset">
 ${action('paid', p, !p.paid, p.paid ? 'Segna da pagare' : 'Segna pagato')}
 ${p.paid ? action('verify', p, !p.verified, p.verified ? 'Annulla verifica' : 'Verifica quota') : ''}</div></details>`
  }
  const check = (section, title, done) =>
    `<a class="split line" href="#partita/${m.id}/${section}">${title}<span class="${done ? 'positive' : 'muted'}">${done ? icon('circle-check', 18) : icon('circle', 18)}</span></a>`
  // Il giorno della partita il modulo è in cima; prima resta chiuso in fondo.
  const today = Date.parse(m.starts_at) - Date.now() < 12 * 3600000
  const onSite =
    can && m.status === 'scheduled'
      ? `<form class="card" id="arrival"><h2>Al campo</h2>
 <small>Quando arrivi e sai dove si gioca, scrivilo qui: avvisiamo subito tutti gli iscritti.</small>
 <div class="row"><label class="grow">Campo<input name="pitch" maxlength="40" placeholder="Es. 2" value="${esc(m.pitch_label || '')}" autocomplete="off"></label>
 <label class="grow">Spogliatoio<input name="locker" maxlength="40" placeholder="Es. B" value="${esc(m.locker_room || '')}" autocomplete="off"></label></div>
 <button class="primary">${arrival(m) ? 'Aggiorna e avvisa' : 'Salva e avvisa'}</button>
 ${arrival(m) ? `<button type="button" id="resend">${icon('bell', 18)} Invia di nuovo il promemoria</button>${m.arrival_sent_at ? `<small>Ultimo avviso alle ${new Date(m.arrival_sent_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} a tutti gli iscritti, te compreso.</small>` : ''}` : ''}</form>`
      : ''
  $('#panel').innerHTML = `<div id="changes"></div>${today ? onSite : ''}
 <section class="card block"><div class="inset">
 <h2>Organizzazione</h2>
 <div class="kpis"><div>${n}<span>/${m.capacity}</span><small>presenti</small></div>
 <div>${guests.length}<small>esterni</small></div>
 <div>${cost ? paid.length : '–'}<span>${cost ? '/' + n : ''}</span><small>hanno pagato</small></div></div>
 <div class="meter"><div style="width:${bar(n)}"></div><div style="width:${bar(paid.length)}"></div></div>
 <small class="counts">${free} ${free === 1 ? 'libero' : 'liberi'} · ${waiting.length} in attesa · ${missing} da riconfermare</small></div>
 ${quota ? `<div class="split line"><div>Incassati<small>${money(paid.length * quota)} su ${money(n * quota)}</small></div><span class="pill ${due.length ? 'warn' : 'good'}">${due.length ? money(due.length * quota) + ' da incassare' : n ? 'Tutto pagato' : 'Nessuna quota'}</span></div>` : ''}</section>
 ${open(m) && (!me || me.status === 'waitlist') ? `<a class="btn primary" href="#partita/${m.id}/iscritti">${me ? 'Lista d’attesa · ' + (waiting.indexOf(me) + 1) + '° posto' : 'Conferma la presenza'}</a>` : ''}
 ${cost && due.length ? `<section class="card block"><h2>Da pagare</h2>${due.map(payment).join('')}</section>` : ''}
 ${!cost && guests.length ? `<section class="card block"><h2>Esterni</h2>${guests.map((p) => personRow(p, invitation(p))).join('')}</section>` : ''}
 ${can ? `<div class="row actions">${open(m) ? guestButton : ''}<button class="primary grow" id="copy-match">Copia per WhatsApp</button></div>` : ''}
 ${cost && paid.length ? `<details class="card block"><summary class="line">Hanno pagato · ${paid.length}</summary>${paid.map(payment).join('')}</details>` : ''}
 ${cost && guests.length ? '<small>Per ogni esterno la quota la incassa chi lo ha invitato.</small>' : ''}
 ${cost && can && due.some((p) => p.user_id) ? '<button id="remind">Sollecita chi non ha pagato</button>' : ''}
 ${m.payment_url?.startsWith('https://') ? `<a class="btn" target="_blank" rel="noopener noreferrer" href="${esc(m.payment_url)}">Paga la quota</a>` : ''}
 <section class="card block"><h2>Stato della partita</h2>
 <label class="split line">Campo prenotato<input id="book" type="checkbox" ${can ? '' : 'disabled'} ${m.field_booked ? 'checked' : ''}></label>
 ${check('squadre', 'Squadre fatte', ready(confirmed))}
 ${check('porta', 'Turni in porta · ' + (m.goalkeeper_turns.length ? 'sorteggiati' : 'da sorteggiare'), m.goalkeeper_turns.length)}
 ${check('risultato', 'Risultato inserito', m.status === 'played')}</section>
 ${!today && onSite ? `<details class="card" id="arrival-later"><summary class="line">Campo e spogliatoio${arrival(m) ? ' · ' + esc(arrival(m)) : ''}</summary>${onSite.replace('<form class="card" id="arrival"><h2>Al campo</h2>', '<form id="arrival">')}</details>` : ''}
 <div id="controls" class="stack"></div>`
  async function manage(p_action, p_player = null, p_value = true) {
    const count = await rpc('organize', {
      p_match: m.id,
      p_action,
      p_player,
      p_value,
    })
    if (p_action === 'remind') return toast('Solleciti inviati · ' + count)
    if (!count) toast('La lista è cambiata')
    await s.render()
  }
  submit('#arrival', async ({ pitch, locker }) => {
    const sent = await rpc('set_arrival', {
      p_match: m.id,
      p_pitch: pitch,
      p_locker: locker,
    })
    toast(sent ? `Avvisati ${sent} ${sent === 1 ? 'giocatore' : 'giocatori'}` : 'Salvato')
    await s.render()
  })
  on('#resend', async () => {
    const sent = await rpc('resend_arrival', { p_match: m.id })
    toast(`Promemoria inviato a ${sent} ${sent === 1 ? 'giocatore' : 'giocatori'}`)
    await s.render()
  })
  on('[data-action]', (b) => manage(b.dataset.action, b.dataset.player, b.dataset.value === 'true'))
  on(
    '#book',
    async (el) => {
      el.disabled = true
      try {
        await manage('book', null, el.checked)
      } catch (e) {
        el.checked = m.field_booked
        throw e
      } finally {
        el.disabled = false
      }
    },
    'change',
  )
  on('#remind', () => {
    if (confirm('Inviare un sollecito solo agli iscritti con quota da pagare?'))
      return manage('remind')
  })
  async function share(native) {
    const start = new Date(m.starts_at)
    const day = start.toLocaleDateString('it-IT', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
    })
    const text = `${day[0].toUpperCase() + day.slice(1)} ore ${start.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} — ${m.field_name}${arrival(m) ? ' (' + arrival(m) + ')' : ''} — siamo ${n}/${m.capacity}, ${free ? (free === 1 ? 'manca 1' : 'mancano ' + free) : 'al completo'}${cost ? ' — quota ' + money(quota) + ' (pagato ' + paid.length + '/' + n + ')' : ''}: ${SITE_URL}#partita/${m.id}`
    if (native && navigator.share)
      try {
        return await navigator.share({ text })
      } catch (e) {
        if (e.name === 'AbortError') return
      }
    await navigator.clipboard.writeText(text)
    toast('Testo copiato per WhatsApp')
  }
  on('#copy-match', () => share(false))
  on('#share-match', () => share(true))
  if (can && open(m)) guestActions(m, [...confirmed, ...waiting])
  await controls(m, me, manager, open(m))
}
