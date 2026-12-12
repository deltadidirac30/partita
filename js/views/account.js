import { linkPanel } from './guests.js'
import { preferences } from '../pwa.js'
import {
  db,
  invalidate,
  task,
  state as s,
  $,
  esc,
  field,
  options,
  avatar,
  roles,
  brand,
  on,
  submit,
  result,
  rpc,
  toast,
  go,
  SITE_URL,
} from '../core.js'
const nick = (value) =>
  field(
    'Nickname',
    'nickname',
    'text',
    value,
    'required minlength="2" maxlength="30" autocomplete="nickname"',
  )
const email = (value) =>
  field('Email', 'email', 'email', value, 'required autocomplete="email" placeholder="nome@esempio.it"')
const password = (current = false) =>
  field(
    current ? 'Password' : 'Nuova password · almeno 8 caratteri',
    'password',
    'password',
    '',
    'required minlength="8" autocomplete="' + (current ? 'current' : 'new') + '-password"',
  )
export function login(mode = 'login') {
  const register = mode === 'signup',
    forgot = mode === 'forgot',
    reset = mode === 'reset'
  $('#app').innerHTML =
    `<div class="login"><main class="credentials">${brand}<h1>${forgot ? 'Recupera password' : reset ? 'Scegli la password' : register ? 'Crea il tuo account' : 'Bentornato'}</h1>
 ${!forgot && !reset ? `<div class="tabs"><button class="${register ? '' : 'active'}" data-mode="login">Accedi</button><button class="${register ? 'active' : ''}" data-mode="signup">Registrati</button></div>` : ''}
 ${localStorage.invite ? '<small>Accedi per entrare nel gruppo che ti ha invitato.</small>' : ''}
 <form>${register ? nick('') : ''}${reset ? '' : email('')}${forgot ? '' : password(mode === 'login')}
 <button class="primary">${register ? 'Crea account' : forgot ? 'Invia link' : reset ? 'Salva password' : 'Accedi'}</button></form>
 ${register || reset ? '' : `<button class="link" data-mode="${forgot ? 'login' : 'forgot'}">${forgot ? 'Torna al login' : 'Password dimenticata?'}</button>`}</main></div>`
  on('[data-mode]', (b) => login(b.dataset.mode))
  submit('form', async ({ email, password, nickname }) => {
    const url = location.origin + location.pathname
    if (forgot) {
      await result(db.auth.resetPasswordForEmail(email, { redirectTo: url + '?reset=1' }))
      login()
      return toast('Controlla la posta per il link di recupero')
    }
    if (reset) {
      await result(db.auth.updateUser({ password }))
      location.replace(url)
      return
    }
    const { session } = await result(
      register
        ? db.auth.signUp({
            email,
            password,
            options: {
              data: { nickname },
              emailRedirectTo:
                url + (localStorage.invite ? '?invito=' + encodeURIComponent(localStorage.invite) : ''),
            },
          })
        : db.auth.signInWithPassword({ email, password }),
    )
    if (!session) {
      login()
      toast('Conferma la registrazione via email')
    }
  })
}
export async function profile() {
  const p = s.profile
  $('main').innerHTML =
    `<h1>Profilo</h1><div class="person row">${avatar(p)}<div>${esc(p.nickname)}<small>${esc(s.user.email)}</small></div></div><form class="card" id="profile">${nick(p.nickname)}
 <label>Avatar<select name="avatar">${options(Object.fromEntries(['Iniziali', 'Pallone', 'Cane', 'Corona', 'Impronta', 'Gatto'].map((v, i) => [i ? String.fromCodePoint([0, 9917, 128058, 129409, 129418, 128047][i]) : '', v])), p.avatar)}</select></label>
 <label>Ruolo preferito<select name="preferred_role">${options(roles, p.preferred_role)}</select></label>
 ${field('Numero di maglia', 'shirt_number', 'number', p.shirt_number, 'min="0" max="99"')}
 <button class="primary">Salva profilo</button></form><section id="preferences" class="stack"></section>
 <details class="card"><summary>Modifica email o password</summary><form id="email">${email(s.user.email)}<button>Cambia email</button></form><form id="pass">${password()}<button>Cambia password</button></form></details>
 <button id="logout" class="danger">Esci dall’account</button>`
  submit('#profile', async (data) => {
    data.shirt_number = data.shirt_number || null
    await result(db.from('profiles').update(data).eq('id', p.id))
    invalidate()
    toast('Profilo aggiornato')
    await s.render()
  })
  for (const id of ['email', 'pass'])
    submit('#' + id, async (data) => {
      await result(db.auth.updateUser(data, { emailRedirectTo: SITE_URL }))
      toast(id === 'email' ? 'Controlla la posta per confermare' : 'Password aggiornata')
    })
  on('#logout', async () => {
    await s.unsubscribe?.()
    await result(db.auth.signOut({ scope: 'local' }))
  })
  task(preferences)
}
export function groups() {
  const g = s.group
  const owner = g?.created_by === s.user.id
  $('main').innerHTML = `<h1>Gruppo</h1>${
    g
      ? `<section class="card"><h2>${esc(g.name)}</h2><small>Codice invito</small><strong class="big">${esc(g.invite_code)}</strong>
 <button id="copy" class="primary">Copia link di invito</button>${s.admin ? '<button data-op="renew">Rigenera codice</button>' : ''}</section>
 <section class="card"><h2>Membri · ${s.members.length}</h2>${s.members
   .map(
     (
       m,
     ) => `<div class="row wrap">${avatar(m.profiles)}<div class="grow">${esc(m.profiles.nickname)}<br><small>${g.created_by === m.user_id ? 'Titolare' : m.role === 'admin' ? 'Admin' : roles[m.profiles.preferred_role] || 'Membro'}</small></div>
 ${
   s.admin && m.user_id !== s.user.id && (owner || m.role !== 'admin')
     ? `<details class="management"><summary>Gestisci</summary>
 ${owner ? `<button data-op="${m.role === 'admin' ? 'demote' : 'promote'}" data-id="${m.user_id}">${m.role === 'admin' ? 'Revoca admin' : 'Nomina admin'}</button>` : ''}
 <button data-op="remove" data-id="${m.user_id}" class="danger">Rimuovi</button></details>`
     : ''
 }</div>`,
   )
   .join('')}
 <button class="danger" data-op="remove" data-id="${s.user.id}">Esci dal gruppo</button></section>`
      : '<p>Crea il primo gruppo o usa un invito degli amici.</p>'
  }
 <div id="links"></div><form id="new" class="card">${field('Nome del nuovo gruppo', 'name', 'text', '', 'required minlength="2" maxlength="60"')}<button class="primary">Crea gruppo</button></form>
 <form id="join" class="card">${field('Codice invito', 'code')}<button>Entra nel gruppo</button></form>`
  if (s.admin) task(linkPanel)
  on('#copy', async () => {
    await navigator.clipboard.writeText(SITE_URL + '?invito=' + g.invite_code)
    toast('Link copiato')
  })
  on('[data-op]', async (b) => {
    const action = b.dataset.op
    if (
      !confirm(
        action === 'renew'
          ? 'Il vecchio link smetterà di funzionare. Continuare?'
          : s.members.length === 1
            ? 'Se esci verranno eliminati il gruppo e tutte le sue partite. Continuare?'
            : b.textContent + '?',
      )
    )
      return
    await rpc('manage_group', { p_group: g.id, p_action: action, p_user: b.dataset.id || null })
    await s.render()
  })
  for (const id of ['new', 'join'])
    submit('#' + id, async (data) => {
      localStorage.active = await (data.name
        ? rpc('create_group', { p_name: data.name })
        : rpc('join_group', { p_code: data.code }))
      await go('partite')
    })
}
