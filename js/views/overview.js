import { invitation, guestActions, guestButton } from './guests.js'
import { $, state as s, esc, on, submit, avatar, icon, rpc, toast, arrival } from '../core.js'
import { controls } from './alerts.js'
import { open, rsvp, answer } from './matches.js'
import { lineupImage } from './lineup.js'
import { roundImage } from './keeper.js'
import { message, missing as gaps, whatsapp } from '../message.js'
import { preview } from '../poster.js'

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
  // Messaggi pronti da mandare agli iscritti; i testi arrivano dal database quando si apre.
  const nudges =
    can && m.status === 'scheduled' && Date.parse(m.starts_at) > Date.now() - 30 * 60000
      ? `<details class="card block" id="nudges"><summary class="line"><span class="nudge-title">${icon('send', 18)} Manda un avviso</span></summary>
 <div id="nudge-list"><p class="inset muted">Caricamento…</p></div>
 <small class="inset">Arriva solo a chi ha detto «Ci sono», te compreso.${m.nudge_sent_at ? ` Ultimo avviso alle ${new Date(m.nudge_sent_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.` : ''}</small></details>`
      : ''
  // Tutto per WhatsApp: immagini per il gruppo e un messaggio già scritto per ogni esterno.
  const teamsDone = ready(confirmed) && m.match_lineups.length > 0
  const drawn = teamsDone && m.goalkeeper_turns.length > 0
  const write = (guest = null) =>
    whatsapp(
      message({
        m,
        players: confirmed,
        place: arrival(m),
        guest,
        host: s.members.find((x) => x.user_id === guest?.invited_by)?.profiles.nickname,
      }),
    )
  const lacking = gaps(m, confirmed)
  const outbox =
    can && m.status === 'scheduled' && n
      ? `<details class="card block" id="outbox"><summary class="line"><span class="nudge-title">${icon('share', 18)} Manda su WhatsApp</span></summary>
 ${lacking.length ? `<p class="inset warn-text">Manca ancora: ${lacking.join(', ')}.</p>` : ''}
 <h3 class="sub-head">Per il gruppo</h3>
 ${teamsDone ? `<button class="nudge" id="send-images"><span class="grow">${drawn ? 'Immagini di squadre e portieri' : 'Immagine delle squadre'}</span>${icon('share', 18)}</button>` : ''}
 <a class="nudge" target="_blank" rel="noopener noreferrer" href="${esc(write())}"><span class="grow">Messaggio con tutte le info</span>${icon('send', 18)}</a>
 ${guests.length ? `<h3 class="sub-head">Per gli esterni</h3>${guests.map((p) => `<a class="nudge" data-guest="${p.guest_id}" target="_blank" rel="noopener noreferrer" href="${esc(write(p))}"><span class="grow">Scrivi a ${esc(person(p))}</span>${icon('send', 18)}</a>`).join('')}` : ''}
 <small class="inset">Il messaggio è già scritto: in WhatsApp scegli la chat e premi invio.</small></details>`
      : ''
  const faces = confirmed
    .slice(0, 12)
    .map((p) => avatar(p.profiles, p.guest_id))
    .join('')
  const payLink = m.payment_url?.startsWith('https://')
  const mine = me && ['confirmed', 'needs_reconfirm'].includes(me.status) && cost
  $('#panel').innerHTML =
    `<div id="changes"></div>${rsvp(m, me, confirmed, waiting)}${today ? onSite : ''}${nudges}${outbox}
 <a class="card who" href="#partita/${m.id}/iscritti"><div class="split"><strong>Chi viene · ${n}/${m.capacity}</strong>${icon('next', 18)}</div>
 ${n ? `<div class="faces">${faces}${n > 12 ? `<span class="avatar more">+${n - 12}</span>` : ''}</div>` : '<small>Ancora nessuno: rompi il ghiaccio.</small>'}</a>
 ${
   mine
     ? `<section class="card my-quota"><div class="split"><div><strong>La tua quota${quota ? ' · ' + money(quota) : ''}</strong><small>${me.paid ? (me.verified ? 'Pagata e verificata' : 'Segnata come pagata') : 'Da pagare'}</small></div>
 <label class="switch-label"><span class="sr-only">Ho pagato</span><input id="paid" type="checkbox" ${me.paid ? 'checked' : ''}></label></div>
 ${payLink && !me.paid ? `<a class="btn primary" target="_blank" rel="noopener noreferrer" href="${esc(m.payment_url)}">Paga la quota ${icon('external-link', 16)}</a>` : ''}</section>`
     : ''
 }
 <section class="card block"><div class="inset">
 <h2>Organizzazione</h2>
 <div class="kpis"><div>${n}<span>/${m.capacity}</span><small>presenti</small></div>
 <div>${guests.length}<small>esterni</small></div>
 <div>${cost ? paid.length : '–'}<span>${cost ? '/' + n : ''}</span><small>hanno pagato</small></div></div>
 <div class="meter"><div style="width:${bar(n)}"></div><div style="width:${bar(paid.length)}"></div></div>
 <small class="counts">${free} ${free === 1 ? 'libero' : 'liberi'} · ${waiting.length} in attesa · ${missing} da riconfermare</small></div>
 ${quota ? `<div class="split line"><div>Incassati<small>${money(paid.length * quota)} su ${money(n * quota)}</small></div><span class="pill ${due.length ? 'warn' : 'good'}">${due.length ? money(due.length * quota) + ' da incassare' : n ? 'Tutto pagato' : 'Nessuna quota'}</span></div>` : ''}
 ${cost && due.length ? `<h3 class="sub-head">Da pagare · ${due.length}</h3>${due.map(payment).join('')}` : ''}
 ${cost && paid.length ? `<details><summary class="line sub-head">Hanno pagato · ${paid.length}</summary>${paid.map(payment).join('')}</details>` : ''}
 ${!cost && guests.length ? `<h3 class="sub-head">Esterni</h3>${guests.map((p) => personRow(p, invitation(p))).join('')}` : ''}
 ${cost && guests.length ? '<small class="inset">Per ogni esterno la quota la incassa chi lo ha invitato.</small>' : ''}
 ${cost && can && due.some((p) => p.user_id) ? `<div class="inset"><button id="remind" class="grow">${icon('bell', 18)} Sollecita chi non ha pagato</button></div>` : ''}</section>
 ${can && open(m) ? guestButton : ''}
 <section class="card block"><h2>Stato della partita</h2>
 <label class="split line">Campo prenotato<input id="book" type="checkbox" ${can ? '' : 'disabled'} ${m.field_booked ? 'checked' : ''}></label>
 ${check('squadre', 'Squadre fatte', ready(confirmed))}
 ${check('porta', 'Giro dei portieri · ' + (m.goalkeeper_turns.length ? 'sorteggiato' : 'da sorteggiare'), m.goalkeeper_turns.length)}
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
  on(
    '#paid',
    async (el) => {
      await rpc('payment', { p_match: m.id, p_user: s.user.id, p_paid: el.checked })
      await s.render()
    },
    'change',
  )
  on('#send-images', async () =>
    preview(
      [await lineupImage(m, confirmed), ...(drawn ? [await roundImage(m, confirmed)] : [])],
      toast,
    ),
  )
  on(
    '#nudges',
    async (el) => {
      if (!el.open) return
      const list = await rpc('nudge_options', { p_match: m.id })
      if (!el.isConnected) return
      $('#nudge-list').innerHTML = list
        .map(
          ({ key, body }) =>
            `<button class="nudge" data-nudge="${esc(key)}"><span class="grow">${esc(body)}</span>${icon('send', 18)}</button>`,
        )
        .join('')
      on('[data-nudge]', async (b) => {
        if (!confirm(`Mandare questo avviso a chi ha detto «Ci sono»?\n\n${b.textContent.trim()}`))
          return
        const sent = await rpc('send_nudge', { p_match: m.id, p_key: b.dataset.nudge })
        toast(`Avviso inviato a ${sent} ${sent === 1 ? 'giocatore' : 'giocatori'}`)
        await s.render()
      })
    },
    'toggle',
  )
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
  on('#yes', () => answer(m, 'join_match'))
  on('#no', () => answer(m, 'leave_match'))
  on('#leave', () => {
    if (confirm(me?.status === 'confirmed' ? 'Liberi il tuo posto?' : 'Esci dalla lista d’attesa?'))
      return answer(m, 'leave_match')
  })
  if (can && open(m)) guestActions(m, [...confirmed, ...waiting])
  await controls(m, me, manager, open(m))
}
