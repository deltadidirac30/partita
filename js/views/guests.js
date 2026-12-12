import {
  $,
  state as s,
  esc,
  on,
  submit,
  field,
  options,
  rpc,
  result,
  db,
  toast,
  segments,
} from '../core.js'
export function invitation(p) {
  if (!p.guest_id) return ''
  const name = s.members.find((x) => x.user_id === p.invited_by)?.profiles.nickname
  return name ? `Esterno · invitato da ${name}` : 'Esterno · incassa chi organizza'
}
export const guestButton = '<button class="grow" id="guest">Aggiungi esterno</button>'
export const guestList = () =>
  result(db.from('guests').select('*').eq('group_id', s.group.id).order('name'))
export const guestOptions = (list) =>
  Object.fromEntries(list.map((g) => [g.id, g.name + (g.note ? ' · ' + g.note : '')]))
export function guestActions(m, roster) {
  on('#guest', async (button) => {
    const list = (await guestList()).filter((g) => !roster.some((p) => p.guest_id === g.id))
    if (!button.isConnected) return
    const dialog = document.createElement('dialog')
    dialog.innerHTML = `<form id="add-guest"><h2>Aggiungi esterno</h2>
 ${list.length ? `<label>Giocatore<select name="guest">${options({ '': 'Nuovo esterno', ...guestOptions(list) })}</select></label>` : ''}
 <div class="stack" id="new-fields">${field('Nome', 'name', 'text', '', 'minlength="2" maxlength="60" required')}
 ${field('Nota facoltativa', 'note', 'text', '', 'maxlength="200"')}</div>
 <div><span class="label">Voto da 1 a 5 · facoltativo</span>${segments('rating', { '': '–', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, '', 'Voto')}</div>
 <small>Il voto serve a bilanciare le squadre. Chi invita raccoglie la quota. A partita piena il giocatore entra in lista d’attesa.</small>
 <div class="row"><button id="close" type="button">Annulla</button><button class="primary grow">Aggiungi</button></div>
 <p id="issue" role="alert"></p></form>`
    document.body.append(dialog)
    dialog.onclose = () => dialog.remove()
    dialog.showModal()
    on('#close', () => dialog.close())
    on(
      '[name=guest]',
      (el) => {
        $('#new-fields').hidden = !!el.value
        $('#new-fields input').required = !el.value
      },
      'change',
    )
    submit('#add-guest', async ({ name, guest, note, rating }) => {
      try {
        const status = await rpc('add_guest_to_match', {
          p_match: m.id,
          p_guest: guest || null,
          p_name: name,
          p_note: note,
        })
        if (rating) {
          const id =
            guest ||
            (
              await result(
                db
                  .from('guests')
                  .select('id')
                  .eq('group_id', m.group_id)
                  .eq('name', name.trim())
                  .order('created_at', { ascending: false })
                  .limit(1)
                  .single(),
              )
            ).id
          await rpc('rate_guest', { p_guest: id, p_rating: Number(rating) })
        }
        dialog.close()
        toast(status === 'waitlist' ? 'Esterno in lista d’attesa' : 'Posto confermato')
        await s.render()
      } catch (e) {
        dialog.querySelector('#issue').textContent =
          e.code === 'P0001' ? e.message : 'Impossibile aggiungere il giocatore. Controlla i dati.'
      }
    })
  })
  on('[data-remove]', async (b) => {
    if (confirm('Rimuovere l’esterno da questa partita?')) {
      await rpc('remove_guest', { p_match: m.id, p_guest: b.dataset.remove })
      await s.render()
    }
  })
  on('[data-accept]', async (b) => {
    const status = await rpc('add_guest_to_match', {
      p_match: m.id,
      p_guest: b.dataset.accept,
      p_name: null,
      p_note: null,
    })
    toast(status === 'confirmed' ? 'Posto confermato' : 'In lista d’attesa')
    await s.render()
  })
}
export async function linkPanel() {
  const host = $('#links')
  const list = await guestList()
  if (!list.length || !host?.isConnected) return
  $('#links').innerHTML = `<details class="card"><summary>Collega un esterno</summary>
 <form id="link-guest">
 <label>Esterno<select name="guest">${options(guestOptions(list))}</select></label>
 <label>Account<select name="member" required>${options({ '': 'Scegli un membro', ...Object.fromEntries(s.members.map((p) => [p.user_id, p.profiles.nickname])) })}</select></label>
 <small>Le presenze, i gol, i turni e le quote passeranno all’account scelto.</small><button>Collega account</button></form></details>`
  submit('#link-guest', async ({ guest, member }, form) => {
    const names = [...form.querySelectorAll('select')].map(
      (el) => el.selectedOptions[0].textContent,
    )
    if (
      !confirm(`Trasferire lo storico di ${names[0]} a ${names[1]}? Il collegamento è definitivo.`)
    )
      return
    await rpc('link_guest', {
      p_group: s.group.id,
      p_guest: guest,
      p_user: member,
    })
    toast('Account collegato')
    await s.render()
  })
}
