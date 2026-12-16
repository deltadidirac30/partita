import { go, cached, state as s, $, esc, options, on, rpc, toast, vote, skillsOf } from '../core.js'
import { HEIGHT, WIDTH, move, seat, slots, snap, target } from '../pitch.js'
import { poster, preview } from '../poster.js'
import { teams, initials, segments, icon } from '../core.js'
const presets = {
  5: ['1-2-1', '2-1-1', '2-2'],
  6: ['2-2-1', '1-3-1', '3-2'],
  7: ['3-2-1', '2-3-1'],
  8: ['3-3-1', '2-3-2'],
  11: ['4-4-2', '4-3-3', '3-5-2'],
}
const sides = ['A', 'B']
const roleNames = {
  POR: 'Portiere',
  DIF: 'Difensore',
  CEN: 'Centrocampista',
  ATT: 'Attaccante',
}
const roleFor = (p) =>
  ({
    portiere: 'POR',
    difensore: 'DIF',
    centrocampista: 'CEN',
    attaccante: 'ATT',
  })[p.profiles?.preferred_role]
export function shuffle(items) {
  const arr = items.slice()
  for (let i = arr.length - 1; i > 0; i--) {
    const range = i + 1,
      limit = 2 ** 32 - (2 ** 32 % range)
    let n
    do {
      n = crypto.getRandomValues(new Uint32Array(1))[0]
    } while (n >= limit)
    const j = n % range
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}
// Voto da 1 a 5 di ogni giocatore; chi non ce l'ha vale la media degli altri.
export function strengths(players) {
  const known = players.map((p) => p.vote).filter((v) => v != null)
  const fallback = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 3
  return (p) => p.vote ?? fallback
}
// Quanto pesano le due squadre: voti totali, quota dei Chiari e giudizio.
function compare(players) {
  const value = strengths(players)
  const team = (t) => players.filter((p) => p.team === t)
  const sum = (t) => team(t).reduce((a, p) => a + value(p), 0)
  const [a, b] = [sum('A'), sum('B')]
  if (!a || !b) return null
  const share = (100 * a) / (a + b)
  const gap = Math.abs(share - 50)
  const lead = share > 50 ? 'Chiari' : 'Scuri'
  const verdict =
    gap <= 2.5
      ? 'Squadre equilibrate'
      : gap <= 6
        ? 'Leggero vantaggio ' + lead
        : 'Squilibrate · più forti i ' + lead
  const count = { A: team('A').length, B: team('B').length }
  return { a, b, share, gap, verdict, count }
}
function equilibrium(players) {
  const result = compare(players)
  if (!result) return ''
  const { a, b, share, gap, verdict, count } = result
  const missing = players.filter((p) => p.team && p.vote == null).length
  const tone = gap <= 2.5 ? 'even' : gap <= 6 ? 'close' : 'off'
  // Voto totale e medio di ciascuna squadra, uno di fronte all'altro.
  const side = (t, total) =>
    `<div class="side side-${t}"><span class="team">${t === 'A' ? '<i class="dot A"></i>Chiari' : 'Scuri<i class="dot B"></i>'}</span>
 <strong class="total">${vote(total)}</strong><small>media ${vote(total / count[t])} · ${count[t]} ${count[t] === 1 ? 'giocatore' : 'giocatori'}</small></div>`
  return `<div class="balance ${tone}"><div class="sides">${side('A', a)}<span class="vs">vs</span>${side('B', b)}</div><strong>${verdict}</strong>
 <div class="bar-row"><span class="team"><i class="dot A"></i>${Math.round(share)}%</span>
 <div class="scale" role="img" aria-label="Chiari ${Math.round(share)}%, Scuri ${Math.round(100 - share)}%"><div style="width:${share}%"></div><i></i></div>
 <span class="team">${Math.round(100 - share)}%<i class="dot B"></i></span></div>
 ${missing || count.A !== count.B ? `<small>${[count.A !== count.B ? `${count.A} contro ${count.B}` : '', missing ? `${missing} senza voto ${missing === 1 ? 'conta' : 'contano'} come la media` : ''].filter(Boolean).join(' · ')}</small>` : ''}</div>`
}
function balance(players, ratings) {
  let best = Infinity,
    split
  const value = strengths(players)
  for (let i = 0; i < 500; i++) {
    const order = shuffle(players)
    const sums = { POR: 0, DIF: 0, CEN: 0, ATT: 0, score: 0, vote: 0 }
    order.forEach((p, j) => {
      const sign = j % 2 ? 1 : -1
      if (roleFor(p)) sums[roleFor(p)] += sign
      sums.score += sign * Number(ratings[p.user_id || p.guest_id] ?? 0.5)
      sums.vote += sign * value(p)
    })
    // Prima i voti, poi i portieri, poi ruoli e vittorie passate.
    const loss =
      Object.values(sums).reduce((a, v) => a + v * v, 0) + 4 * sums.POR ** 2 + 5 * sums.vote ** 2
    if (loss < best) {
      best = loss
      split = order
    }
  }
  split?.forEach((p, i) => (p.team = i % 2 ? 'B' : 'A'))
}
// Ordine nei posti del modulo secondo il ruolo preferito di ciascuno.
function byRole(players, team, places) {
  const rest = players.filter((p) => p.team === team)
  const order = []
  for (const place of places) {
    if (!rest.length) break
    const idx = rest.findIndex((p) => roleFor(p) === place.role)
    const fallback = rest.findIndex((p) => !roleFor(p))
    order.push(...rest.splice(idx >= 0 ? idx : fallback >= 0 ? fallback : 0, 1))
  }
  return [...order, ...rest]
}
const clamp = (v, a, b) => Math.max(a, Math.min(v, b))
// Nome da mostrare e larghezza del cartellino.
function measure(m, players) {
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.font = '600 12.5px Geist, sans-serif'
  // A 11 ci sono fino a cinque giocatori per riga: cartellini più stretti.
  const widest = m.format > 8 ? 68 : 108
  const fits = (text) => ctx.measureText(text).width + 14 <= widest
  function short(full) {
    const name = full.trim()
    if (fits(name)) return name
    const words = name.split(/\s+/)
    const brief = words.length > 1 ? Array.from(words[0])[0] + '. ' + words.at(-1) : name
    if (fits(brief)) return brief
    const chars = Array.from(brief)
    while (chars.length > 1 && !fits(chars.join('') + '…')) chars.pop()
    return chars.join('') + '…'
  }
  for (const p of players) {
    p.tag = short(p.name)
    p.w = Math.max(p.guest_id ? 66 : 46, Math.ceil(ctx.measureText(p.tag).width) + 14)
  }
}
function art(players, empty = []) {
  const h = HEIGHT
  const color = getComputedStyle(document.documentElement).getPropertyValue('--pitch').trim()
  const dots = players.filter((p) => p.team).map((p) => ({ ...p, cx: p.x * WIDTH, cy: p.y * h }))
  function label(p) {
    const { w, tag } = p
    const x = -w / 2,
      y = 23
    // Cartellino del colore della squadra: bianco per i Chiari, nero per gli Scuri.
    const light = p.team === 'A'
    return `<rect x="${x}" y="${y}" width="${w}" height="31" rx="7" fill="${light ? '#fff' : '#161816'}" fill-opacity=".96" stroke="${light ? '#16181626' : '#ffffff40'}"/>
 <text x="${x + w / 2}" y="${y + 13}" fill="${light ? '#141614' : '#fff'}" font-size="12.5" font-weight="600">${esc(tag)}</text>
 <text x="${x + w / 2}" y="${y + 25}" fill="${light ? '#626761' : '#b9bcb6'}" font-size="9.5" font-family="Mono, monospace" font-weight="500">${esc(p.role)}${p.guest_id ? ' · EST.' : ''}</text>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 ${h}" aria-label="Formazione sul campo" font-family="Geist, sans-serif" text-anchor="middle">
 <rect width="360" height="${h}" rx="18" fill="${color}"/>
 ${[0, 2, 4, 6].map((i) => `<rect y="${(h / 8) * i}" width="360" height="${h / 8}" fill="white" opacity=".035"/>`).join('')}
 <rect width="360" height="${h / 2}" fill="#000" opacity=".12"/><rect y="${h / 2}" width="360" height="${h / 2}" fill="#fff" opacity=".07"/>
 <g font-family="Mono, monospace" font-size="10" font-weight="600" letter-spacing="1.2" text-anchor="start">
 <rect x="22" y="22" width="56" height="20" rx="10" fill="#161816" stroke="#ffffff59"/><text x="32" y="36" fill="#fff">SCURI</text>
 <rect x="22" y="${h - 42}" width="62" height="20" rx="10" fill="#f6f6f2"/><text x="32" y="${h - 28}" fill="#141614">CHIARI</text></g>
 <g stroke="white" opacity=".55" fill="none" stroke-width="1.4">
 <rect x="14" y="14" width="332" height="${h - 28}" rx="3"/><path d="M14 ${h / 2}h332M110 14v54h140V14M110 ${h - 14}v-54h140v54"/>
 <circle cx="180" cy="${h / 2}" r="42"/></g>
 ${empty.map((q) => `<g opacity=".75"><circle cx="${q.x * WIDTH}" cy="${q.y * h}" r="19" fill="none" stroke="#fff" stroke-dasharray="4 4"/><text x="${q.x * WIDTH}" y="${q.y * h + 4}" fill="#fff" font-size="9.5" font-family="Mono, monospace">${q.role}</text></g>`).join('')}
 <circle id="target" r="25" fill="#fff" fill-opacity=".16" stroke="#fff" stroke-width="2" visibility="hidden"/>
 ${dots
   .map(
     (
       p,
     ) => `<g data-player="${p.id}" transform="translate(${p.cx} ${p.cy})"><title>${esc(p.name)} · ${teams[p.team]}</title><g>
 <circle r="21" cy="2" fill="#000" opacity=".14"/>
 <circle r="20" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" fill="${p.team === 'A' ? '#f6f6f2' : '#161816'}"/>
 ${p.guest_id ? `<circle r="16.5" stroke="${p.team === 'A' ? '#141614' : '#fff'}" stroke-dasharray="3 2" fill="none"/>` : ''}
 ${
   p.photo
     ? `<clipPath id="face-${p.id}"><circle r="17"/></clipPath><image href="${esc(p.photo)}" x="-17" y="-17" width="34" height="34" preserveAspectRatio="xMidYMid slice" clip-path="url(#face-${p.id})"/>
 <circle r="18.5" fill="none" stroke="${p.team === 'A' ? '#f6f6f2' : '#161816'}" stroke-width="4"/>`
     : `<text y="5" font-weight="600" font-size="14" fill="${p.team === 'A' ? '#141614' : '#fff'}">${esc(initials(p.name))}</text>`
 }
 ${label(p)}</g></g>`,
   )
   .join('')}</svg>`
}

// Giocatori con voto, foto e posto nel modulo salvato.
async function prepare(m, confirmed) {
  const formations = Object.fromEntries(
    sides.map((t) => [
      t,
      m.match_lineups.find((x) => x.team === t)?.formation || presets[m.format][0],
    ]),
  )
  const skills = await skillsOf(m.group_id)
  const players = confirmed.map((p) => ({
    ...p,
    vote: p.guest_id ? (p.rating ?? null) : (skills[p.user_id] ?? null),
    id: p.id,
    name: p.profiles?.nickname || 'Ex membro',
    photo: p.profiles?.photo_url?.startsWith('https://') ? p.profiles.photo_url : null,
    role: p.pitch_role,
    x: p.pitch_x,
    y: p.pitch_y,
  }))
  await document.fonts.load('600 12.5px Geist').catch(() => {})
  measure(m, players)
  // Posti del modulo scelto, sempre completi: quelli vuoti restano disponibili.
  const layout = (t) => slots(t, formations[t], m.format)
  const places = () => ({ A: layout('A'), B: layout('B') })
  return { formations, players, layout, places }
}
// Immagine delle squadre salvate, da condividere fuori dalla scheda Squadre.
export async function lineupImage(m, confirmed) {
  const { players, layout } = await prepare(m, confirmed)
  sides.forEach((t) => snap(players, t, layout(t)))
  return poster(m, players, compare(players))
}
export async function lineup({ m, confirmed, manager }) {
  // Anche a partita finita: al campo può capitare di scambiare qualcuno.
  const played = m.status === 'played'
  const can = manager && (m.status === 'scheduled' || played)
  const list = m.match_lineups
  const { formations, players, layout, places } = await prepare(m, confirmed)
  const reset = () => sides.forEach((t) => seat(players, layout(t), byRole(players, t, layout(t))))
  if (!players.length || (!can && !list.length)) {
    $('#panel').textContent = 'Squadre ancora da preparare.'
    return
  }
  const ratings = () =>
    cached('game:ratings:' + m.group_id, () => rpc('ratings', { p_group: m.group_id }))
  if (played)
    for (const p of players.filter((p) => !p.team)) {
      const count = (t) => players.filter((q) => q.team === t).length
      p.team = count('A') <= count('B') ? 'A' : 'B'
      Object.assign(p, { x: 0.5, y: p.team === 'A' ? 0.7 : 0.3 })
    }
  if (can && players.some((p) => !p.team)) {
    balance(players, await ratings())
    reset()
  } else sides.forEach((t) => snap(players, t, layout(t)))
  let manual = false
  const vacant = () =>
    sides.flatMap((t) =>
      layout(t).filter((_, i) => !players.some((p) => p.team === t && p.slot === i)),
    )
  const over = () => sides.find((t) => players.filter((p) => p.team === t).length > m.format)
  function draw(landed) {
    const labels = sides.map((t) => formations[t]).join(' · ')
    $('#modules').textContent = labels
    $('#panel').innerHTML = `${
      can
        ? `<div class="modules">${sides.map((t) => `<div><span class="team"><i class="dot ${t}"></i>${teams[t]}</span>${segments('formation-' + t, presets[m.format], formations[t], 'Modulo ' + teams[t])}</div>`).join('')}</div>`
        : ''
    }
 ${equilibrium(players) || `<div class="legend split">${sides.map((t) => `<span class="team"><i class="dot ${t}"></i>${teams[t]}</span>`).join('')}</div>`}
 ${can && over() ? `<small class="limit">Per salvare servono al massimo ${m.format} giocatori per squadra: spostane uno dai ${teams[over()]}.</small>` : ''}
 <div class="pitch ${can ? 'editable' : ''}">${art(players, can ? vacant() : [])}</div>
 ${can ? `<small class="hint">Trascina un giocatore su un compagno per invertirli, ruolo compreso, o oltre metà campo per cambiargli squadra. ${played ? 'Risultato e gol restano salvati, e nessuno riceve notifiche.' : 'Se le squadre cambiano numero di giocatori, il giro dei portieri va sorteggiato di nuovo.'}</small>` : ''}
 <button id="share">${icon('share', 18)} Condividi immagine delle squadre</button>
 ${
   can
     ? `<details class="card block" id="manual" ${manual ? 'open' : ''}><summary class="line">Modifica a mano</summary>${players
         .map(
           (
             p,
           ) => `<details><summary class="line"><span class="team"><i class="dot ${p.team}"></i>${esc(p.name)}</span><span class="mono">${esc(p.role)} · ${vote(p.vote)}</span></summary>
 <div class="picker">${segments('team-' + p.id, teams, p.team, 'Squadra di ' + p.name)}
 ${segments('role-' + p.id, [...new Set(layout(p.team).map((q) => q.role))], p.role, 'Ruolo di ' + p.name)}</div></details>`,
         )
         .join('')}</details>
 <div class="action-bar">${played ? '' : '<button id="auto" class="grow">Bilancia</button>'}<button id="lineup" class="primary grow">${played ? 'Salva le squadre' : 'Salva e avvisa'}</button></div>`
     : ''
 }`
    $('#manual')?.addEventListener('toggle', (e) => (manual = e.target.open))
    on('#share', async () => preview([await poster(m, players, compare(players))], toast))
    if (!can) return
    if (landed) document.querySelector(`[data-player="${landed}"]`)?.classList.add('landed')
    on(
      '#panel input[type=radio]',
      (el) => {
        const [key, ...tail] = el.name.split('-')
        const id = tail.join('-')
        const p = players.find((p) => p.id === id)
        if (key === 'formation') {
          // Cambiando modulo si tiene l'ordine scelto, dal portiere all'attacco.
          const order = players
            .filter((p) => p.team === id)
            .sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99))
          formations[id] = el.value
          seat(players, layout(id), order)
        }
        if (key === 'role') {
          const taken = (i) => players.some((q) => q.team === p.team && q.slot === i)
          const [spot] = layout(p.team)
            .map((q, i) => ({ ...q, cost: Math.abs(q.x - p.x) + (taken(i) ? 9 : 0) }))
            .filter((q) => q.role === el.value)
            .sort((a, b) => a.cost - b.cost)
          move(players, p, p.team, spot, places())
        }
        if (key === 'team') move(players, p, el.value, { x: p.x, y: 1 - p.y }, places())
        draw()
      },
      'change',
    )

    on('#auto', async (b) => {
      const scores = await ratings()
      if (!b.isConnected) return
      balance(players, scores)
      reset()
      draw()
    })
    on('#lineup', async () => {
      const full = over()
      if (full)
        throw Error(`${teams[full]}: al massimo ${m.format} giocatori. Spostane uno e poi salva.`)
      await rpc('set_lineup', {
        p_match: m.id,
        p_formations: formations,
        p_players: players.map(({ id, team, role, x, y }) => ({
          id,
          team,
          role,
          x,
          y,
        })),
      })
      toast('Squadre salvate')
      // Dopo la partita il passo seguente è segnare i gol.
      if (played) return go('partita/' + m.id + '/risultato')
      await s.render()
    })
    const svg = $('.pitch svg')
    svg.onpointerdown = (e) => {
      const g = e.target.closest('[data-player]')
      if (!g) return
      const p = players.find((p) => p.id === g.dataset.player)
      const all = places()
      const ring = svg.querySelector('#target')
      let point = null
      svg.setPointerCapture(e.pointerId)
      svg.append(g)
      g.classList.add('dragging')
      const h = HEIGHT
      svg.onpointermove = (ev) => {
        if (!point && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(
          svg.getScreenCTM().inverse(),
        )
        point = { x: clamp(pt.x / WIDTH, 0.08, 0.92), y: clamp(pt.y, 24, h - 64) / h }
        g.setAttribute('transform', `translate(${WIDTH * point.x} ${h * point.y})`)
        // Cerchio sul posto in cui finirà lasciandolo.
        const side = point.y > 0.5 ? 'A' : 'B'
        const q = all[side][target(players, p, side, point, all[side])]
        ring.setAttribute('visibility', q ? 'visible' : 'hidden')
        if (q) ring.setAttribute('transform', `translate(${q.x * WIDTH} ${q.y * h})`)
      }
      svg.onpointercancel = () => draw()
      svg.onpointerup = () => {
        if (point) move(players, p, point.y > 0.5 ? 'A' : 'B', point, all)
        draw(p.id)
      }
    }
  }
  draw()
}
