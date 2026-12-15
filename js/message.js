// Testo per WhatsApp con tutte le informazioni della partita, senza DOM (prova: tests/message.mjs).
const names = { A: 'Chiari', B: 'Scuri' }
const sides = ['A', 'B']
// Il sorteggio fissa un giro per squadra: dopo l'ultimo si riparte dal primo.
export const roundOf = (turns, team) => [
  ...new Set(
    turns
      .filter((t) => t.team === team)
      .sort((a, b) => a.turn_index - b.turn_index)
      .map((t) => t.player_id),
  ),
]
// Gli asterischi e simili cambierebbero lo stile del testo su WhatsApp.
const plain = (v) =>
  String(v ?? '')
    .replace(/[*_~`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
const nick = (p) => plain(p?.profiles?.nickname) || 'Giocatore'
// Cosa manca perché il messaggio sia completo.
export function missing(m, players) {
  return [
    !m.pitch_label && 'campo',
    !m.locker_room && 'spogliatoio',
    !(players.length && players.every((p) => p.team)) && 'squadre',
    !sides.every((t) => roundOf(m.goalkeeper_turns, t).length) && 'giro dei portieri',
  ].filter(Boolean)
}
// guest: riga dell'esterno a cui si scrive, oppure null per il gruppo.
export function message({ m, players, place, guest = null, host = '' }) {
  const start = new Date(m.starts_at)
  const day = start.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
  const hour = start.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  const rounds = Object.fromEntries(sides.map((t) => [t, roundOf(m.goalkeeper_turns, t)]))
  const drawn = sides.every((t) => rounds[t].length)
  const list = (ids) => ids.map((id) => nick(players.find((p) => p.id === id)))
  const parts = []
  if (guest) parts.push(`Ciao ${nick(guest)}! Ecco tutto per la partita.`)
  const map =
    m.field_lat != null && m.field_lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${m.field_lat},${m.field_lng}`
      : ''
  const quota = Number(m.price_per_person || 0)
  const euro = quota.toLocaleString('it-IT', { maximumFractionDigits: 2 }) + ' €'
  parts.push(
    [
      `*${day[0].toUpperCase() + day.slice(1)}, ore ${hour}*`,
      `Calcio a ${m.format}, ${m.duration_min} minuti`,
      `*Dove:* ${plain(m.field_name)}`,
      place ? `*${plain(place)}*` : 'Campo e spogliatoio: si sanno all’arrivo',
      map && `Mappa: ${map}`,
      quota && !guest?.paid && `Quota: ${euro}${guest && host ? `, da dare a ${plain(host)}` : ''}`,
    ]
      .filter(Boolean)
      .join('\n'),
  )
  if (guest?.team) {
    const turn = rounds[guest.team].indexOf(guest.id) + 1
    const keeper =
      drawn && turn
        ? rounds[guest.team].length === 1
          ? ' In porta ci sei sempre tu.'
          : ` Sei il ${turn}° in porta.`
        : ''
    parts.push(
      `*Giochi con i ${names[guest.team]}*: porta una maglia ${guest.team === 'A' ? 'chiara' : 'scura'}.${keeper}`,
    )
  } else if (guest) parts.push('Squadre ancora da fare: porta una maglia chiara e una scura.')
  if (players.some((p) => p.team))
    parts.push(
      sides
        .map(
          (t) =>
            `*${names[t]}:* ${list(players.filter((p) => p.team === t).map((p) => p.id)).join(', ')}`,
        )
        .join('\n'),
    )
  if (drawn)
    parts.push(
      [
        '*Giro dei portieri* (poi si riparte dal primo)',
        ...sides.map(
          (t) =>
            `${names[t]}: ${list(rounds[t])
              .map((n, i) => `${i + 1}. ${n}`)
              .join(', ')}`,
        ),
      ].join('\n'),
    )
  return parts.join('\n\n')
}
export const whatsapp = (text) => 'https://wa.me/?text=' + encodeURIComponent(text)
