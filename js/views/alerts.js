import { db, cached, state as s, $, esc, on, result, rpc, task } from '../core.js'
import { answer } from './matches.js'
let channel, uid
export async function watch() {
  if (uid !== s.user?.id) {
    if (channel) db.removeChannel(channel)
    uid = s.user?.id
    if (uid)
      channel = db
        .channel('inbox')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + uid },
          () => task(watch),
        )
        .subscribe()
  }
  if (!uid) return
  const user = uid
  const { count } = await db
    .from('notifications')
    .select('id', { head: true, count: 'exact' })
    .is('read_at', null)
  if (s.user?.id === user && $('#count')) {
    $('#count').textContent = count || ''
    $('#count').parentElement.setAttribute(
      'aria-label',
      count ? 'Notifiche da leggere · ' + count : 'Notifiche',
    )
  }
}
export async function alerts() {
  const list = await result(
    db.from('notifications').select('*').order('created_at', { ascending: false }).limit(75),
  )
  $('main').innerHTML = `<h1>Notifiche</h1>${
    list
      .map(
        (n) => `<article class="card">
 <small>${n.read_at ? '' : 'Nuova · '}${new Date(n.created_at).toLocaleString('it-IT')}</small>
 <a href="#partita/${n.match_id}">${esc(n.payload.body)}</a>
 ${n.payload.old_starts_at ? `<small>Prima · ${new Date(n.payload.old_starts_at).toLocaleString('it-IT')} · ${esc(n.payload.old_field)}</small>` : ''}
 ${n.payload.payment?.startsWith('https://') ? `<a href="${esc(n.payload.payment)}" rel="noopener noreferrer" target="_blank">Paga la quota</a>` : ''}</article>`,
      )
      .join('') || '<p>Nessun avviso.</p>'
  }`
  task(async () => {
    if (list.length)
      await result(
        db
          .from('notifications')
          .update({ read_at: new Date().toISOString() })
          .is('read_at', null)
          .lte('created_at', list[0].created_at),
      )
    await watch()
  })
}
export async function controls(m, me, manager, open) {
  if (open && me?.status === 'needs_reconfirm') {
    $('#changes').innerHTML =
      `<section class="card"><h2>La partita è cambiata</h2>Conferma entro ${new Date(m.reconfirm_by).toLocaleString('it-IT')}
 <div class="row"><button id="accept" class="primary">Confermo</button><button id="reject">Non posso più</button></div></section>`
    on('#accept', () => answer(m, 'reconfirm_match'))
    on('#reject', () => answer(m, 'leave_match'))
  }
  if (!manager) return
  const host = $('#controls')
  host.innerHTML = `${open ? `<a class="btn" href="#modifica/${m.id}">Modifica orario o campo</a><button class="danger" id="cancel">Annulla partita</button>` : ''}`
  task(async () => {
    const log = await cached('game:withdrawals:' + m.id, () => rpc('withdrawal_log', { p_match: m.id }))
    if (host.isConnected && log.length)
      host.insertAdjacentHTML(
        'beforeend',
        '<h2>Ritiri</h2>' +
          log
            .map(
              (w) =>
                `<p>${esc(w.nickname || 'Ex membro')} · ${new Date(w.withdrawn_at).toLocaleString('it-IT')}</p>`,
            )
            .join(''),
      )
  })
  on('#cancel', async () => {
    if (confirm('Annullare la partita e avvisare gli iscritti?')) {
      await rpc('change_match', { p_match: m.id, p_start: null, p_field: null })
      await s.render()
    }
  })
}
