export const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SITE_URL } = window.PARTITA_CONFIG
export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
})
export const state = {},
  $ = (s) => document.querySelector(s)
export const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export async function result(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}
export const rpc = (name, args) => result(db.rpc(name, args))
export const formData = (f) => Object.fromEntries(new FormData(f))
let timer
export function toast(message) {
  const t = $('#toast')
  t.hidden = false
  t.textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => (t.hidden = true), 4500)
}
export async function task(fn, button) {
  if (button) button.disabled = true
  try {
    return await fn()
  } catch (e) {
    const messages = {
      invalid_credentials: 'Email o password errata',
      email_not_confirmed: 'Conferma prima la tua email',
      weak_password: 'Scegli una password più sicura',
      over_email_send_rate_limit: 'Attendi qualche minuto prima di riprovare',
      user_already_exists: 'Email già registrata',
    }
    toast(
      messages[e.code] ||
        (e.code === 'P0001' || (!e.code && e instanceof Error && !/fetch/i.test(e.message))
          ? e.message
          : 'Operazione non riuscita. Controlla la connessione e riprova.'),
    )
  } finally {
    if (button) button.disabled = false
  }
}
export const on = (selector, fn, event = 'click') =>
  document.querySelectorAll(selector).forEach((el) =>
    el.addEventListener(event, (e) => {
      e.preventDefault()
      task(() => fn(el, e), e.submitter || el.closest('button'))
    }),
  )
export const submit = (s, fn) => on(s, (el, e) => fn(formData(el), el, e), 'submit')
export const options = (values, current) =>
  Object.entries(values)
    .map(
      ([v, label]) =>
        `<option value="${esc(v)}" ${v == current ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
export const field = (label, name, type = 'text', value = '', attrs = 'required') =>
  `<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
export const avatar = (p) =>
  `<span class="avatar">${esc(p?.avatar || p?.nickname?.slice(0, 2).toUpperCase() || '?')}</span>`
export const brand =
  '<a class="brand" href="#partite"><img src="icons/mark.svg" alt=""><span>Partita</span></a>'
export const go = (hash) => {
  if (location.hash === '#' + hash) return state.render()
  location.hash = hash
}
export const roles = {
  jolly: 'Jolly',
  portiere: 'Portiere',
  difensore: 'Difensore',
  centrocampista: 'Centrocampista',
  attaccante: 'Attaccante',
}
export const paths = {
  partite: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M8 15h2m4 0h2',
  gruppo:
    'M15 21v-3a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v3M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4a3 3 0 0 1 0 6M18 14q4 1 4 7',
  statistiche: 'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z',
  profilo: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
  bell: 'M4 17h16l-2-4V9a6 6 0 1 0-12 0v4zM10 20q2 3 4 0',
}
export const icon = (k) =>
  `<svg width="22" height="22" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`
export function segments(name,values,selected,label){
 const pairs=Array.isArray(values)?values.map(v=>[v,v]):Object.entries(values)
 return `<div class="segments" role="radiogroup" aria-label="${esc(label)}">${pairs.map(([v,text])=>`<label><input type="radio" name="${esc(name)}" value="${esc(v)}" ${v==selected?'checked':''}><span>${esc(text)}</span></label>`).join('')}</div>`
}
paths.dice='M6 3H18Q21 3 21 6V18Q21 21 18 21H6Q3 21 3 18V6Q3 3 6 3M8 8h.1M12 12h.1M16 16h.1'

export const teams={A:'Chiari',B:'Scuri'}
