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
  segments,
  skillNames,
  vote,
  tones,
  setTheme,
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
  field(
    'Email',
    'email',
    'email',
    value,
    'required autocomplete="email" placeholder="nome@esempio.it"',
  )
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
                url +
                (localStorage.invite ? '?invito=' + encodeURIComponent(localStorage.invite) : ''),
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
const feet = { destro: 'Destro', sinistro: 'Sinistro', entrambi: 'Entrambi' }
// Esagono dei sei voti: ogni vertice è una categoria, il centro vale 0.
function radar(values) {
  const keys = Object.keys(skillNames),
    c = 110,
    r = 78
  const at = (i, k) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 3
    return [c + Math.cos(a) * r * k, c + Math.sin(a) * r * k]
  }
  const ring = (k) => keys.map((_, i) => at(i, k).join(',')).join(' ')
  const shape = keys.map((key, i) => at(i, (values[key] || 0) / 5).join(',')).join(' ')
  return `<svg class="radar" viewBox="0 0 220 220" role="img" aria-label="Voti per categoria">
 ${[0.2, 0.4, 0.6, 0.8, 1].map((k) => `<polygon points="${ring(k)}" class="grid"/>`).join('')}
 ${keys.map((_, i) => `<line x1="${c}" y1="${c}" x2="${at(i, 1)[0]}" y2="${at(i, 1)[1]}" class="grid"/>`).join('')}
 <polygon points="${shape}" class="shape"/>
 ${keys
   .map((key, i) => {
     const [x, y] = at(i, 1.24)
     return `<text x="${x}" y="${y + 4}" text-anchor="middle">${skillNames[key]}</text>`
   })
   .join('')}</svg>`
}
const average = (v) => {
  const list = Object.keys(skillNames).map((k) => Number(v?.[k]))
  return list.every((n) => n >= 1) ? list.reduce((a, b) => a + b, 0) / list.length : null
}
export async function profile() {
  const p = s.profile
  const mine = await result(db.from('skills').select('*').eq('user_id', p.id).maybeSingle())
  const values = { ...mine }
  const theme = localStorage.theme || 'auto'
  const facts = [
    roles[p.preferred_role],
    p.shirt_number != null ? 'Maglia ' + p.shirt_number : '',
    p.foot ? 'Piede ' + p.foot : '',
  ].filter(Boolean)
  $('main').innerHTML = `<h1>Profilo</h1>
 <section class="card player-card"><div class="row">${avatar(p).replace('class="avatar', 'class="avatar large')}
 <div class="grow"><h2>${esc(p.nickname)}</h2>${p.motto ? `<p class="motto">“${esc(p.motto)}”</p>` : `<small>${esc(s.user.email)}</small>`}</div>
 <div class="overall"><strong id="overall">${vote(average(values))}</strong><small>voto</small></div></div>
 ${facts.length ? `<div class="chips">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''}</section>
 <form class="card" id="skills"><h2>Le mie caratteristiche</h2>
 <small>Datti un voto da 1 a 5 per ogni voce, con sincerità: serve a fare squadre equilibrate. Lo vedono i compagni del gruppo.</small>
 <div id="radar">${radar(values)}</div>
 ${Object.entries(skillNames)
   .map(
     ([k, label]) =>
       `<div class="skill"><span>${label}</span>${segments(k, [1, 2, 3, 4, 5], values[k], label)}</div>`,
   )
   .join('')}
 <button class="primary">Salva i voti</button></form>
 <form class="card" id="profile"><h2>Il mio giocatore</h2>${nick(p.nickname)}
 ${field('Motto', 'motto', 'text', p.motto || '', 'maxlength="80" placeholder="Es. Palla a me e vi porto in finale"')}
 <div><span class="label">Colore</span><div class="tones">${Object.entries(tones)
   .map(
     ([k, label]) =>
       `<label class="tone tone-${k}" title="${label}"><input type="radio" name="avatar_color" value="${k}" ${p.avatar_color === k ? 'checked' : ''} aria-label="${label}"></label>`,
   )
   .join('')}</div></div>
 <label>Simbolo<select name="avatar">${options(Object.fromEntries(['Iniziali', 'Pallone', 'Cane', 'Corona', 'Impronta', 'Gatto'].map((v, i) => [i ? String.fromCodePoint([0, 9917, 128058, 129409, 129418, 128047][i]) : '', v])), p.avatar)}</select></label>
 <label>Ruolo preferito<select name="preferred_role">${options(roles, p.preferred_role)}</select></label>
 <div class="row"><label class="grow">Numero di maglia<input type="number" name="shirt_number" min="0" max="99" value="${esc(p.shirt_number ?? '')}"></label></div>
 <div><span class="label">Piede</span>${segments('foot', feet, p.foot, 'Piede preferito')}</div>
 <button class="primary">Salva profilo</button></form>
 <section class="card"><h2>Aspetto</h2>${segments('theme', { auto: 'Automatico', light: 'Chiaro', dark: 'Scuro' }, theme, 'Tema')}
 <small>Automatico segue il tema del telefono.</small></section>
 <section id="preferences" class="stack"></section>
 <details class="card"><summary>Modifica email o password</summary><form id="email">${email(s.user.email)}<button>Cambia email</button></form><form id="pass">${password()}<button>Cambia password</button></form></details>
 <button id="logout" class="danger">Esci dall’account</button>`
  on(
    '#skills input',
    (el) => {
      values[el.name] = Number(el.value)
      $('#radar').innerHTML = radar(values)
      $('#overall').textContent = vote(average(values))
    },
    'change',
  )
  submit('#skills', async (data) => {
    const row = Object.fromEntries(Object.keys(skillNames).map((k) => [k, Number(data[k])]))
    if (Object.values(row).some((n) => !n)) throw Error('Dai un voto a tutte e sei le voci')
    await result(
      db.from('skills').upsert({
        user_id: p.id,
        ...row,
        updated_at: new Date().toISOString(),
      }),
    )
    invalidate()
    toast('Voti salvati')
  })
  on('[name=theme]', (el) => setTheme(el.value), 'change')
  submit('#profile', async (data) => {
    data.shirt_number = data.shirt_number || null
    for (const k of ['motto', 'foot', 'avatar_color']) data[k] = data[k]?.trim() || null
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
    await rpc('manage_group', {
      p_group: g.id,
      p_action: action,
      p_user: b.dataset.id || null,
    })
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
