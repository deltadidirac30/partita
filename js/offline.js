import { $, esc, on, state as s, brand } from './core.js'
const key = 'partita:agenda'
export function forget() {
  sessionStorage.removeItem(key)
}
export function remember(matches) {
  // Copia di sola lettura per questa scheda. Nessun token, pagamento o dato di corsa.
  const fixtures = matches
    .slice(0, 20)
    .map((m) => ({ name: m.field_name, time: m.starts_at, format: m.format }))
  try {
    sessionStorage.setItem(
      key,
      JSON.stringify({ user: s.user.id, group: s.group.name, fixtures, updated: Date.now() }),
    )
  } catch {
    forget()
  }
}
export function offline() {
  const cache = JSON.parse(sessionStorage.getItem(key) || 'null')
  const usable = cache && cache.user === s.user?.id
  $('#app').innerHTML = `<header>${brand}</header><main><h1>Sei offline</h1>
 <p>Riconnettiti per vedere le modifiche e confermare la presenza.</p><button class="primary" id="retry">Riprova</button>
 ${
   usable
     ? `<h2>${esc(cache.group)}</h2><small>Ultimo aggiornamento · ${new Date(cache.updated).toLocaleString('it-IT')}</small>
 ${cache.fixtures.map((m) => `<article class="card"><strong>${esc(m.name)}</strong>${new Date(m.time).toLocaleString('it-IT')} · Calcio a ${m.format}</article>`).join('')}`
     : ''
 }</main>`
  on('#retry', () => s.render())
}
