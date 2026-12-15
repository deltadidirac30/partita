import icons from '../vendor/icons.js'
// Pallone da calcio disegnato con lo stesso tratto delle icone Lucide.
icons.football =
  '<circle cx="12" cy="12" r="10"/><path d="m12 7.5 4.3 3.1-1.6 5h-5.4l-1.6-5z"/><path d="M12 2v5.5M16.3 10.6l5.2-1.8M14.7 15.6l3.2 4.4M9.3 15.6 6.1 20M7.7 10.6 2.5 8.8"/>'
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
// Solo in memoria, per la sessione corrente. Anche le richieste in corso sono condivise.
const reads = new Map()
export function invalidate(prefix = '') {
  for (const key of reads.keys()) if (key.startsWith(prefix)) reads.delete(key)
}
export function cached(key, load, ttl = 30000) {
  const now = Date.now()
  for (const [k, v] of reads) if (v.until <= now) reads.delete(k)
  if (reads.has(key)) return reads.get(key).value
  const value = load().catch((error) => {
    if (reads.get(key)?.value === value) reads.delete(key)
    throw error
  })
  reads.set(key, { value, until: now + ttl })
  return value
}
export async function rpc(name, args) {
  const data = await result(db.rpc(name, args))
  if (['create_group', 'join_group', 'manage_group', 'link_guest'].includes(name)) invalidate()
  else if (
    ![
      'ratings',
      'statistics',
      'withdrawal_log',
      'reserve_search',
      'save_push_subscription',
      'peer_scores',
      'nudge_options',
    ].includes(name)
  )
    invalidate('game:')
  return data
}
export const formData = (f) => Object.fromEntries(new FormData(f))
let timer
export function toast(message) {
  const t = $('#toast')
  t.hidden = false
  t.textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => (t.hidden = true), 3000)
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
export function initials(name) {
  const parts = (String(name || '').trim() || '?').split(/\s+/)
  return (parts.length > 1 ? parts[0][0] + parts.at(-1)[0] : parts[0].slice(0, 2)).toUpperCase()
}
// Mantieni i valori dei profili già salvati e disegna solo icone locali.
const pictures = new Map(
  [9917, 128058, 129409, 129418, 128047].map((code, i) => [
    String.fromCodePoint(code),
    ['volleyball', 'dog', 'crown', 'paw-print', 'cat'][i],
  ]),
)
export const avatar = (p, guest = false) =>
  p?.photo_url?.startsWith('https://')
    ? `<span class="avatar photo"><img src="${esc(p.photo_url)}" alt="" loading="lazy" decoding="async"></span>`
    : `<span class="avatar ${guest ? 'external' : ''} ${p?.avatar_color ? 'tone-' + esc(p.avatar_color) : ''}">${pictures.has(p?.avatar) ? icon(pictures.get(p.avatar), 18) : esc(initials(p?.nickname))}</span>`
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
const symbols = {
  partite: 'calendar-days',
  gruppo: 'users',
  statistiche: 'chart-column',
  profilo: 'user-round',
  next: 'chevron-right',
  dice: 'dice-3',
}
export const icon = (name, size = 21) =>
  `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[symbols[name] || name] || ''}</svg>`
export function segments(name, values, selected, label) {
  const pairs = Array.isArray(values) ? values.map((v) => [v, v]) : Object.entries(values)
  return `<div class="segments" role="radiogroup" aria-label="${esc(label)}">${pairs.map(([v, text]) => `<label><input type="radio" name="${esc(name)}" value="${esc(v)}" ${v == selected ? 'checked' : ''}><span>${esc(text)}</span></label>`).join('')}</div>`
}
export const teams = { A: 'Chiari', B: 'Scuri' }

// Voti da 1 a 5 per categoria: la media è il voto del giocatore.
export const skillNames = {
  shooting: 'Tiro',
  passing: 'Assist',
  running: 'Corsa',
  strength: 'Forza fisica',
  mindset: 'Mentalità',
  heart: 'Cuore',
}
export const vote = (n) =>
  n == null || n === ''
    ? '–'
    : Number(n).toLocaleString('it-IT', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
export const tones = {
  stone: 'Pietra',
  green: 'Prato',
  blue: 'Blu',
  violet: 'Viola',
  red: 'Rosso',
  orange: 'Arancio',
  yellow: 'Giallo',
  black: 'Nero',
}
// Stile ('classico', 'tabellone', 'riflettori') e tema ('light', 'dark' o niente = telefono).
// Tabellone è sempre chiaro e Riflettori sempre scuro.
export const styles = { classico: 'Classico', tabellone: 'Tabellone', riflettori: 'Riflettori' }
export function applyLook(style = localStorage.style, theme = localStorage.theme) {
  const root = document.documentElement
  if (style in styles && style !== 'classico') {
    localStorage.style = style
    root.dataset.style = style
  } else {
    localStorage.removeItem('style')
    delete root.dataset.style
  }
  if (theme === 'light' || theme === 'dark') localStorage.theme = theme
  else localStorage.removeItem('theme')
  const forced = { tabellone: 'light', riflettori: 'dark' }[root.dataset.style]
  const effective = forced || localStorage.theme
  if (effective) root.dataset.theme = effective
  else delete root.dataset.theme
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg)
}
export const setTheme = (theme) => applyLook(localStorage.style, theme)
// "2" diventa "Campo 2", "13-14" diventa "Spogliatoio 13-14": come nelle notifiche.
// Se la parola è già scritta ("Campo centrale", "Spogliatoi 1 e 2") il testo resta com'è.
export function arrival(m) {
  const label = (v, prefix) =>
    !v ? '' : v.toLowerCase().includes(prefix.slice(0, -1).toLowerCase()) ? v : prefix + ' ' + v
  return [label(m.pitch_label, 'Campo'), label(m.locker_room, 'Spogliatoio')]
    .filter(Boolean)
    .join(' · ')
}
// Media dei voti dati dai compagni (solo con almeno due voti): id → { avg, n }.
export const peerScores = () => cached('game:peers', () => rpc('peer_scores', {}))
// Voto di ogni compagno visibile: id → voto. È la media tra autovoto (sei voci)
// e voto dei compagni; se c'è solo uno dei due vale quello.
export const skillsOf = (group) =>
  cached('game:skills:' + group, async () => {
    const [rows, peers] = await Promise.all([
      result(db.from('skills').select('user_id,overall')),
      peerScores(),
    ])
    const own = Object.fromEntries(rows.map((r) => [r.user_id, Number(r.overall)]))
    const ids = new Set([...Object.keys(own), ...Object.keys(peers)])
    return Object.fromEntries(
      [...ids].map((id) => {
        const a = own[id],
          b = peers[id]?.avg
        return [id, a != null && b != null ? (a + Number(b)) / 2 : (a ?? Number(b))]
      }),
    )
  })
// Un menu ⋯ aperto si chiude toccando altrove.
document.addEventListener('click', (e) => {
  const open = document.querySelector('details.menu[open]')
  if (open && !open.contains(e.target)) open.open = false
})
