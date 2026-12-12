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
  peerScores,
  icon,
  cached,
  initials,
  styles,
  applyLook,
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
// Ritaglio quadrato al centro, 320 px, JPEG: pesa poche decine di KB.
async function shrink(file) {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height),
    size = 320
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  canvas
    .getContext('2d')
    .drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
  if (!blob) throw Error('Foto non leggibile')
  return blob
}
async function removePhoto(url) {
  const path = url?.split('/storage/v1/object/public/avatars/')[1]
  if (path) await db.storage.from('avatars').remove([decodeURIComponent(path)])
}
export async function profile() {
  const p = s.profile
  // Stagione corrente: parte il 1° settembre, come nelle statistiche.
  const now = new Date()
  const season = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1
  const [mine, peers, stats] = await Promise.all([
    result(db.from('skills').select('*').eq('user_id', p.id).maybeSingle()),
    peerScores().catch(() => ({})),
    s.group
      ? cached('stats:' + s.group.id + ':' + season, () =>
          rpc('statistics', { p_group: s.group.id, p_season: season }),
        ).catch(() => null)
      : null,
  ])
  const values = { ...mine }
  const peer = peers[p.id]
  const me = stats?.players?.find((x) => x.user_id === p.id && !x.external)
  const prizes = (stats?.badges || []).filter((b) => b.nickname === p.nickname)
  const number = (v, label) => `<div><strong>${v ?? 0}</strong><small>${label}</small></div>`
  const seasonCard = `<section class="card season"><div class="split"><h2>La mia stagione</h2><span class="mono muted">${season}/${String(season + 1).slice(2)}</span></div>
 ${
   me
     ? `<div class="numbers">${number(me.played, 'presenze')}${number(me.wins, 'vittorie')}${number(me.draws, 'pareggi')}${number(me.losses, 'sconfitte')}
 ${number(me.goals, 'gol')}${number(me.assists, 'assist')}${number(me.keeper, 'in porta')}${number(me.km ? vote(me.km) : 0, 'km')}</div>
 ${prizes.length ? `<div class="chips">${prizes.map((b) => `<span class="prize">${icon('trophy', 15)}${esc(b.label)}</span>`).join('')}</div>` : ''}`
     : '<small>Ancora nessuna partita giocata in questa stagione.</small>'
 }</section>`
  const theme = localStorage.theme || 'auto'
  const facts = [
    roles[p.preferred_role],
    p.shirt_number != null ? 'Maglia ' + p.shirt_number : '',
    p.foot ? 'Piede ' + p.foot : '',
  ].filter(Boolean)
  $('main').innerHTML = `<h1>Profilo</h1>
 <section class="card player-card"><div class="row">${avatar(p).replace('class="avatar', 'class="avatar large')}
 <div class="grow"><h2>${esc(p.nickname)}</h2>${p.motto ? `<p class="motto">“${esc(p.motto)}”</p>` : `<small>${esc(s.user.email)}</small>`}</div>
 <div class="overall"><strong id="overall">${vote(average(values))}</strong><small>autovoto</small>
 ${peer ? `<strong class="peer">${vote(peer.avg)}</strong><small>compagni · ${peer.n}</small>` : ''}</div></div>
 ${facts.length ? `<div class="chips">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''}</section>
 ${seasonCard}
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
 <section class="card"><h2>Foto</h2><div class="row">${avatar(p).replace('class="avatar', 'class="avatar large')}
 <div class="stack grow"><label class="btn" for="photo">${p.photo_url ? 'Cambia foto' : 'Carica una foto'}</label>
 <input type="file" id="photo" accept="image/*" hidden>${p.photo_url ? '<button type="button" id="no-photo" class="quiet">Togli la foto</button>' : ''}</div></div>
 <small>La foto si vede ai compagni al posto delle iniziali. Viene ridotta sul telefono prima dell’invio.</small></section>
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
 <section class="card look"><h2>Aspetto</h2>
 <div class="styles" role="radiogroup" aria-label="Stile dell’app">${Object.entries(styles)
   .map(
     ([k, label]) =>
       `<label class="style-pick pick-${k}"><input type="radio" name="app_style" value="${k}" ${(p.app_style || 'classico') === k ? 'checked' : ''}>
 <span class="preview" aria-hidden="true"><b></b><i></i><i></i></span><span>${label}</span></label>`,
   )
   .join('')}</div>
 <small>${{ classico: 'Pulito e chiaro, con il verde del campo.', tabellone: 'Come un programma di gara stampato: crema, nero e rosso cartellino. Sempre chiaro.', riflettori: 'Nero da partita in notturna, numeri grandi. Sempre scuro.' }[p.app_style || 'classico']}</small>
 ${(p.app_style || 'classico') === 'classico' ? `<div><span class="label">Tema</span>${segments('theme', { auto: 'Automatico', light: 'Chiaro', dark: 'Scuro' }, theme, 'Tema')}</div><small>Automatico segue il tema del telefono.</small>` : ''}</section>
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
  on(
    '[name=app_style]',
    async (el) => {
      applyLook(el.value)
      await result(db.from('profiles').update({ app_style: el.value }).eq('id', p.id))
      invalidate()
      await s.render()
    },
    'change',
  )
  on(
    '#photo',
    async (el) => {
      const file = el.files?.[0]
      if (!file) return
      const blob = await shrink(file)
      const path = `${p.id}/${crypto.randomUUID()}.jpg`
      await result(
        db.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false }),
      )
      const url = db.storage.from('avatars').getPublicUrl(path).data.publicUrl
      await result(db.from('profiles').update({ photo_url: url }).eq('id', p.id))
      await removePhoto(p.photo_url)
      invalidate()
      toast('Foto aggiornata')
      await s.render()
    },
    'change',
  )
  on('#no-photo', async () => {
    await result(db.from('profiles').update({ photo_url: null }).eq('id', p.id))
    await removePhoto(p.photo_url)
    invalidate()
    await s.render()
  })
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
// Campo di casa, albo del gruppo e numeri di ciascuno: arrivano dopo il primo disegno.
async function groupExtras(g) {
  const [fields, stats] = await Promise.all([
    result(db.from('fields').select('id,name').eq('group_id', g.id).order('name')),
    cached('stats:' + g.id + ':all', () =>
      rpc('statistics', { p_group: g.id, p_season: null }),
    ).catch(() => null),
  ])
  if (!$('#records')) return
  const home = fields.find((f) => f.id === g.home_field_id)
  if (home) {
    $('#home-chip').hidden = false
    $('#home-chip').textContent = 'Campo di casa: ' + home.name
  }
  $('#home-field').innerHTML = options(
    { '': 'Nessuno', ...Object.fromEntries(fields.map((f) => [f.id, f.name])) },
    g.home_field_id || '',
  )
  const people = (stats?.players || []).filter((p) => !p.external)
  for (const p of people) {
    const el = document.querySelector(`[data-line="${p.user_id}"]`)
    if (el) el.textContent = `${p.played} presenze · ${p.goals} gol · ${p.assists} assist`
  }
  const member = (id) => s.members.find((m) => m.user_id === id)?.profiles
  const best = (key, min = 1, filter = () => true) =>
    people.filter((p) => Number(p[key]) >= min && filter(p)).sort((a, b) => b[key] - a[key])[0]
  const tiles = [
    ['Capocannoniere', best('goals'), (p) => p.goals + ' gol'],
    ['Re degli assist', best('assists'), (p) => p.assists + ' assist'],
    ['Sempre presente', best('played'), (p) => p.played + ' presenze'],
    ['Talismano', best('rate', 0, (p) => p.played >= 3), (p) => vote(p.rate) + '% vittorie'],
  ].filter(([, p]) => p)
  const games = Math.max(0, ...people.map((p) => p.played))
  if (!tiles.length) return
  $('#records').hidden = false
  $('#records').innerHTML =
    `<div class="split"><h2>Albo del gruppo</h2><a href="#statistiche">Tutte ${icon('next', 16)}</a></div>
 <div class="tiles">${tiles
   .map(
     ([
       label,
       p,
       value,
     ]) => `<div class="tile">${avatar(member(p.user_id) || { nickname: p.nickname })}
 <small>${label}</small><strong>${esc(p.nickname)}</strong><span class="mono">${esc(value(p))}</span></div>`,
   )
   .join('')}</div>
 ${(stats?.badges || []).length ? `<div class="chips">${stats.badges.map((b) => `<span class="prize">${icon('trophy', 15)}${esc(b.label)} · ${esc(b.nickname)}</span>`).join('')}</div>` : ''}`
}
const crest = (g, size = '') =>
  g?.crest_url?.startsWith('https://')
    ? `<span class="crest ${size}"><img src="${esc(g.crest_url)}" alt=""></span>`
    : `<span class="crest ${size} tone-${esc(g?.color || 'green')}">${esc(initials(g?.name))}</span>`
export function groups() {
  const g = s.group
  const owner = g?.created_by === s.user.id
  const since = g
    ? new Date(g.created_at).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
    : ''
  const memberRow = (
    m,
  ) => `<div class="person row wrap member"><a class="member-link" href="#giocatore/${m.user_id}">${avatar(m.profiles)}<div class="grow">${esc(m.profiles.nickname)}
 <small>${[g.created_by === m.user_id ? 'Titolare' : m.role === 'admin' ? 'Admin' : '', roles[m.profiles.preferred_role], m.profiles.shirt_number != null ? 'n. ' + m.profiles.shirt_number : ''].filter(Boolean).join(' · ') || 'Membro'}</small>
 <small data-line="${m.user_id}"></small></div>${icon('next', 18)}</a>
 ${
   s.admin && m.user_id !== s.user.id && (owner || m.role !== 'admin')
     ? `<details class="management"><summary>Gestisci</summary>
 ${owner ? `<button data-op="${m.role === 'admin' ? 'demote' : 'promote'}" data-id="${m.user_id}">${m.role === 'admin' ? 'Revoca admin' : 'Nomina admin'}</button>` : ''}
 <button data-op="remove" data-id="${m.user_id}" class="danger">Rimuovi</button></details>`
     : ''
 }</div>`
  $('main').innerHTML = g
    ? `<section class="card group-hero tone-soft-${esc(g.color || 'green')}">
 <div class="row">${crest(g, 'large')}<div class="grow"><h1>${esc(g.name)}</h1>${g.motto ? `<p class="motto">“${esc(g.motto)}”</p>` : ''}</div></div>
 <div class="chips"><span>${s.members.length} ${s.members.length === 1 ? 'membro' : 'membri'}</span><span>Dal ${esc(since)}</span><span id="home-chip" hidden></span></div>
 ${s.admin ? '<button id="edit-group" class="quiet">Personalizza il gruppo</button>' : ''}</section>
 <form id="group-form" class="card" hidden><h2>Personalizza il gruppo</h2>
 ${field('Nome', 'name', 'text', g.name, 'required minlength="2" maxlength="60"')}
 ${field('Motto', 'motto', 'text', g.motto || '', 'maxlength="80" placeholder="Es. Mai una partita persa a tavolino"')}
 <div><span class="label">Colore</span><div class="tones">${Object.entries(tones)
   .map(
     ([k, label]) =>
       `<label class="tone tone-${k}" title="${label}"><input type="radio" name="color" value="${k}" ${(g.color || 'green') === k ? 'checked' : ''} aria-label="${label}"></label>`,
   )
   .join('')}</div></div>
 <div><span class="label">Stemma</span><div class="row">${crest(g)}<label class="btn grow" for="crest">${g.crest_url ? 'Cambia immagine' : 'Carica un’immagine'}</label><input type="file" id="crest" accept="image/*" hidden></div>
 ${g.crest_url ? '<button type="button" id="no-crest" class="quiet">Togli l’immagine</button>' : ''}</div>
 <label>Campo di casa<select name="home" id="home-field"><option value="">Nessuno</option></select></label>
 <div class="row"><button type="button" id="cancel-group" class="grow">Annulla</button><button class="primary grow">Salva</button></div></form>
 <section class="card records" id="records" hidden></section>
 <section class="card block"><h2>Rosa · ${s.members.length}</h2>${s.members.map(memberRow).join('')}
 <div class="inset"><button class="danger quiet" data-op="remove" data-id="${s.user.id}">Esci dal gruppo</button></div></section>
 <section class="card invite"><h2>Invita gli amici</h2><div class="split"><span class="mono code">${esc(g.invite_code)}</span>
 <button id="copy" class="primary">${icon('copy', 18)} Copia link</button></div>
 ${s.admin ? '<button data-op="renew" class="quiet">Rigenera il codice</button>' : ''}</section>
 ${s.members.length > 1 ? `<details class="card block" id="peers"><summary class="line">Vota i compagni<small>Anonimo: si vede solo la media, quando i voti sono almeno due</small></summary><div id="peer-list"><p class="inset muted">Caricamento…</p></div></details>` : ''}
 <div id="links"></div>
 <details class="card"><summary>Crea o entra in un altro gruppo</summary>
 <form id="new">${field('Nome del nuovo gruppo', 'name', 'text', '', 'required minlength="2" maxlength="60"')}<button class="primary">Crea gruppo</button></form>
 <form id="join">${field('Codice invito', 'code')}<button>Entra nel gruppo</button></form></details>`
    : `<h1>Gruppo</h1><p>Crea il primo gruppo o usa un invito degli amici.</p>
 <form id="new" class="card">${field('Nome del nuovo gruppo', 'name', 'text', '', 'required minlength="2" maxlength="60"')}<button class="primary">Crea gruppo</button></form>
 <form id="join" class="card">${field('Codice invito', 'code')}<button>Entra nel gruppo</button></form>`
  if (g) task(() => groupExtras(g))
  if (s.admin) task(linkPanel)
  let crestUrl = g?.crest_url || ''
  on('#edit-group', () => {
    $('#group-form').hidden = false
    $('#group-form').scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
  on('#cancel-group', () => ($('#group-form').hidden = true))
  on(
    '#crest',
    async (el) => {
      const file = el.files?.[0]
      if (!file) return
      const path = `${s.user.id}/${crypto.randomUUID()}.jpg`
      await result(
        db.storage
          .from('avatars')
          .upload(path, await shrink(file), { contentType: 'image/jpeg', upsert: false }),
      )
      crestUrl = db.storage.from('avatars').getPublicUrl(path).data.publicUrl
      el.closest('div').querySelector('.crest').outerHTML =
        `<span class="crest"><img src="${esc(crestUrl)}" alt=""></span>`
      toast('Immagine pronta: premi Salva')
    },
    'change',
  )
  on('#no-crest', (b) => {
    crestUrl = ''
    b.remove()
    toast('Immagine tolta: premi Salva')
  })
  submit('#group-form', async ({ name, motto, color, home }) => {
    await rpc('update_group', {
      p_group: g.id,
      p_name: name,
      p_motto: motto,
      p_color: color,
      p_crest: crestUrl,
      p_home: home || null,
    })
    invalidate()
    toast('Gruppo aggiornato')
    await s.render()
  })
  on(
    '#peers',
    async (el) => {
      if (!el.open || el.dataset.ready) return
      el.dataset.ready = '1'
      const given = Object.fromEntries(
        (await result(db.from('peer_ratings').select('rated_id,rating'))).map((r) => [
          r.rated_id,
          r.rating,
        ]),
      )
      $('#peer-list').innerHTML = s.members
        .filter((m) => m.user_id !== s.user.id)
        .map(
          (m) =>
            `<div class="person row">${avatar(m.profiles)}<div class="grow">${esc(m.profiles.nickname)}</div>
 <label class="rate">Voto<select data-peer="${m.user_id}" aria-label="Il tuo voto a ${esc(m.profiles.nickname)}">${options({ '': '–', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, given[m.user_id] ?? '')}</select></label></div>`,
        )
        .join('')
      on(
        '[data-peer]',
        async (sel) => {
          await rpc('rate_teammate', {
            p_user: sel.dataset.peer,
            p_rating: sel.value ? Number(sel.value) : null,
          })
          toast('Voto salvato')
        },
        'change',
      )
    },
    'toggle',
  )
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

// Scheda di un compagno: identità, voti, stagione, carriera e premi.
export async function playerSheet(id) {
  const m = s.members.find((x) => x.user_id === id)
  if (!m) return go('gruppo')
  const p = m.profiles
  const now = new Date()
  const season = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1
  const stats = (year) =>
    cached('stats:' + s.group.id + ':' + (year ?? 'all'), () =>
      rpc('statistics', { p_group: s.group.id, p_season: year }),
    ).catch(() => null)
  const [skill, peers, current, all, given] = await Promise.all([
    result(db.from('skills').select('*').eq('user_id', id).maybeSingle()),
    peerScores().catch(() => ({})),
    stats(season),
    stats(null),
    id === s.user.id
      ? null
      : result(db.from('peer_ratings').select('rating').eq('rated_id', id).maybeSingle()),
  ])
  const values = { ...skill }
  const peer = peers[id]
  const row = (st) => st?.players?.find((x) => x.user_id === id && !x.external)
  const now_ = row(current),
    ever = row(all)
  const prizes = (all?.badges || []).filter((b) => b.nickname === p.nickname)
  const number = (v, label) => `<div><strong>${v ?? 0}</strong><small>${label}</small></div>`
  const block = (r) =>
    r
      ? `<div class="numbers">${number(r.played, 'presenze')}${number(r.wins, 'vittorie')}${number(r.draws, 'pareggi')}${number(r.losses, 'sconfitte')}
 ${number(r.goals, 'gol')}${number(r.assists, 'assist')}${number(r.keeper, 'in porta')}${number(r.km ? vote(r.km) : 0, 'km')}</div>`
      : '<small>Nessuna partita giocata.</small>'
  const facts = [
    m.role === 'admin' || s.group.created_by === id
      ? s.group.created_by === id
        ? 'Titolare'
        : 'Admin'
      : '',
    roles[p.preferred_role],
    p.shirt_number != null ? 'Maglia ' + p.shirt_number : '',
    p.foot ? 'Piede ' + p.foot : '',
  ].filter(Boolean)
  $('main').innerHTML =
    `<div class="split title-row"><a class="btn square" aria-label="Indietro" href="#gruppo">${icon('chevron-left', 18)}</a></div>
 <section class="card player-card"><div class="row">${avatar(p).replace('class="avatar', 'class="avatar large')}
 <div class="grow"><h2>${esc(p.nickname)}</h2>${p.motto ? `<p class="motto">“${esc(p.motto)}”</p>` : ''}</div>
 <div class="overall"><strong>${vote(average(values))}</strong><small>autovoto</small>
 ${peer ? `<strong class="peer">${vote(peer.avg)}</strong><small>compagni · ${peer.n}</small>` : ''}</div></div>
 ${facts.length ? `<div class="chips">${facts.map((f) => `<span>${esc(f)}</span>`).join('')}</div>` : ''}</section>
 <section class="card"><h2>Caratteristiche</h2>
 ${
   skill
     ? `${radar(values)}<div class="skill-list">${Object.entries(skillNames)
         .map(
           ([k, label]) =>
             `<div class="skill-row"><span>${label}</span><span class="dots" aria-label="${values[k]} su 5">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= values[k] ? 'on' : ''}"></i>`).join('')}</span><span class="mono">${values[k]}</span></div>`,
         )
         .join(
           '',
         )}</div><small>Autovalutazione${peer ? `; i compagni gli danno in media ${vote(peer.avg)}` : ''}.</small>`
     : '<small>Non si è ancora dato i voti.</small>'
 }</section>
 ${
   given !== null
     ? `<section class="card"><div class="split"><div><strong>Il tuo voto</strong><small>Anonimo: conta nella media dei compagni</small></div>
 <label class="rate"><select id="my-vote" aria-label="Il tuo voto a ${esc(p.nickname)}">${options({ '': '–', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' }, given?.rating ?? '')}</select></label></div></section>`
     : ''
 }
 <section class="card season"><div class="split"><h2>Questa stagione</h2><span class="mono muted">${season}/${String(season + 1).slice(2)}</span></div>${block(now_)}</section>
 <section class="card season"><h2>In carriera</h2>${block(ever)}
 ${prizes.length ? `<div class="chips">${prizes.map((b) => `<span class="prize">${icon('trophy', 15)}${esc(b.label)}</span>`).join('')}</div>` : ''}</section>`
  on(
    '#my-vote',
    async (el) => {
      await rpc('rate_teammate', { p_user: id, p_rating: el.value ? Number(el.value) : null })
      toast('Voto salvato')
    },
    'change',
  )
}
