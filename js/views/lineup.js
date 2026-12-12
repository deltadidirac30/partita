import { cached, state as s, $, esc, options, on, rpc, toast, vote, skillsOf } from '../core.js'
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
// Quanto pesano le due squadre: barra dell'equilibrio.
function equilibrium(players) {
  const value = strengths(players)
  const team = (t) => players.filter((p) => p.team === t)
  const sum = (t) => team(t).reduce((a, p) => a + value(p), 0)
  const [a, b] = [sum('A'), sum('B')]
  if (!a || !b) return ''
  const share = (100 * a) / (a + b)
  const gap = Math.abs(share - 50)
  const lead = share > 50 ? 'Chiari' : 'Scuri'
  const verdict =
    gap <= 2.5
      ? 'Squadre equilibrate'
      : gap <= 6
        ? 'Leggero vantaggio ' + lead
        : 'Squilibrate · più forti i ' + lead
  const missing = players.filter((p) => p.team && p.vote == null).length
  const tone = gap <= 2.5 ? 'even' : gap <= 6 ? 'close' : 'off'
  // Voto totale e medio di ciascuna squadra, uno di fronte all'altro.
  const side = (t, total) =>
    `<div class="side side-${t}"><span class="team">${t === 'A' ? '<i class="dot A"></i>Chiari' : 'Scuri<i class="dot B"></i>'}</span>
 <strong class="total">${vote(total)}</strong><small>media ${vote(total / team(t).length)} · ${team(t).length} giocatori</small></div>`
  return `<div class="balance ${tone}"><div class="sides">${side('A', a)}<span class="vs">vs</span>${side('B', b)}</div><strong>${verdict}</strong>
 <div class="bar-row"><span class="team"><i class="dot A"></i>${Math.round(share)}%</span>
 <div class="scale" role="img" aria-label="Chiari ${Math.round(share)}%, Scuri ${Math.round(100 - share)}%"><div style="width:${share}%"></div><i></i></div>
 <span class="team">${Math.round(100 - share)}%<i class="dot B"></i></span></div>
 ${missing || team('A').length !== team('B').length ? `<small>${[team('A').length !== team('B').length ? `${team('A').length} contro ${team('B').length}` : '', missing ? `${missing} senza voto ${missing === 1 ? 'conta' : 'contano'} come la media` : ''].filter(Boolean).join(' · ')}</small>` : ''}</div>`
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
function arrange(players, team, formation) {
  const rows = [1, ...formation.split('-').map(Number)]
  const rest = players.filter((p) => p.team === team)
  const occupied = rows.filter((_, i) => rows.slice(0, i).reduce((a, b) => a + b, 0) < rest.length)
  rows.forEach((count, i) => {
    const role = i === 0 ? 'POR' : i === 1 ? 'DIF' : i === rows.length - 1 ? 'ATT' : 'CEN'
    for (let j = 0; j < count && rest.length; j++) {
      const idx = rest.findIndex((p) => roleFor(p) === role)
      const fallback = rest.findIndex((p) => !roleFor(p))
      const [p] = rest.splice(idx >= 0 ? idx : fallback >= 0 ? fallback : 0, 1)
      p.role = role
      p.x = (j + 0.5) / Math.min(count, rest.length + j + 1)
      const ratio = i / Math.max(1, occupied.length - 1)
      p.y = team === 'A' ? 0.13 + ratio * 0.315 : 0.065 + ratio * 0.335
      if (team === 'A') p.y = 1 - p.y
    }
  })
}
const height = (m) => (m.format > 7 ? 780 : m.format > 5 ? 660 : 528)
const clamp = (v, a, b) => Math.max(a, Math.min(v, b))
function art(m, players, photos = true) {
  const h = height(m)
  const color = getComputedStyle(document.documentElement).getPropertyValue('--pitch').trim()
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.font = '600 12.5px Geist, sans-serif'
  const dots = players
    .filter((p) => p.team)
    .map((p) => ({
      ...p,
      cx: clamp(p.x * 360, 23, 337),
      cy: clamp(p.y * h, 24, h - 64),
    }))
  const boxes = dots.map((p) => ({ x: p.cx - 21, y: p.cy - 21, w: 42, h: 42 }))
  // Le etichette SCURI e CHIARI agli angoli non vanno coperte dai cartellini.
  boxes.push({ x: 22, y: 22, w: 56, h: 20 }, { x: 22, y: h - 42, w: 62, h: 20 })
  function label(p) {
    const raw = Array.from(p.name.trim())
    const name = raw.length > 14 ? raw.slice(0, 13).join('') + '…' : raw.join('')
    const w = Math.max(p.guest_id ? 74 : 48, Math.ceil(ctx.measureText(name).width) + 16)
    // Cerca il cartellino libero più vicino, senza cambiare la posizione salvata.
    const choices = []
    for (const dy of [0, 6, 12, 20, 30, 38, -62, -98]) {
      for (const dx of [0, -6, 6, -14, 14, -24, 24, -36, 36, -48, 48]) {
        const x = clamp(p.cx - w / 2 + dx, 3, 357 - w),
          y = p.cy + 23 + dy
        if (y < 2 || y + 36 > h - 2) continue
        const overlap = boxes.reduce(
          (sum, b) =>
            sum +
            Math.max(0, Math.min(x + w, b.x + b.w) - Math.max(x, b.x) + 2) *
              Math.max(0, Math.min(y + 36, b.y + b.h) - Math.max(y, b.y) + 2),
          0,
        )
        choices.push({
          x,
          y,
          w,
          h: 36,
          loss: overlap * 50 + Math.abs(dx) + Math.abs(dy),
        })
      }
    }
    const best = choices.sort((a, b) => a.loss - b.loss)[0]
    boxes.push(best)
    const x = best.x - p.cx,
      y = best.y - p.cy
    // Cartellino del colore della squadra: bianco per i Chiari, nero per gli Scuri.
    const light = p.team === 'A'
    return `<rect x="${x}" y="${y}" width="${w}" height="36" rx="7" fill="${light ? '#fff' : '#161816'}" fill-opacity=".96" stroke="${light ? '#16181626' : '#ffffff40'}"/>
 <text x="${x + w / 2}" y="${y + 15}" fill="${light ? '#141614' : '#fff'}" font-size="12.5" font-weight="600">${esc(name)}</text>
 <text x="${x + w / 2}" y="${y + 28}" fill="${light ? '#626761' : '#b9bcb6'}" font-size="10" font-family="Mono, monospace" font-weight="500">${esc(p.role)}${p.guest_id ? ' · EST.' : ''}</text>`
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
 ${dots
   .map(
     (
       p,
     ) => `<g data-player="${p.id}" transform="translate(${p.cx} ${p.cy})"><title>${esc(p.name)} · ${teams[p.team]}</title><g>
 <circle r="21" cy="2" fill="#000" opacity=".14"/>
 <circle r="20" stroke="#fff" stroke-opacity=".5" stroke-width="1.5" fill="${p.team === 'A' ? '#f6f6f2' : '#161816'}"/>
 ${p.guest_id ? `<circle r="16.5" stroke="${p.team === 'A' ? '#141614' : '#fff'}" stroke-dasharray="3 2" fill="none"/>` : ''}
 ${
   photos && p.photo
     ? `<clipPath id="face-${p.id}"><circle r="17"/></clipPath><image href="${esc(p.photo)}" x="-17" y="-17" width="34" height="34" preserveAspectRatio="xMidYMid slice" clip-path="url(#face-${p.id})"/>
 <circle r="18.5" fill="none" stroke="${p.team === 'A' ? '#f6f6f2' : '#161816'}" stroke-width="4"/>`
     : `<text y="5" font-weight="600" font-size="14" fill="${p.team === 'A' ? '#141614' : '#fff'}">${esc(initials(p.name))}</text>`
 }
 ${label(p)}</g></g>`,
   )
   .join('')}</svg>`
}

async function share(svg, h) {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = h * 3
  canvas.getContext('2d').drawImage(img, 0, 0, 1080, h * 3)
  const file = new File(
    [await new Promise((resolve) => canvas.toBlob(resolve))],
    'formazione.png',
    {
      type: 'image/png',
    },
  )
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({
        files: [file],
        title: 'Partita · Formazione',
      })
    } catch (e) {
      if (e.name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.download = file.name
  a.href = URL.createObjectURL(file)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function lineup({ m, confirmed, manager }) {
  const can = manager && m.status === 'scheduled'
  const list = m.match_lineups
  const formations = Object.fromEntries(
    sides.map((t) => [t, list.find((x) => x.team === t)?.formation || presets[m.format][0]]),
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
  const reset = () => sides.forEach((t) => arrange(players, t, formations[t]))
  if (!players.length || (!can && !list.length)) {
    $('#panel').textContent = 'Squadre ancora da preparare.'
    return
  }
  const ratings = () =>
    cached('game:ratings:' + m.group_id, () => rpc('ratings', { p_group: m.group_id }))
  if (can && players.some((p) => !p.team)) {
    balance(players, await ratings())
    reset()
  }
  let manual = false
  function draw(landed) {
    const labels = sides.map((t) => formations[t]).join(' · ')
    $('#modules').textContent = labels
    $('#panel').innerHTML = `${
      can
        ? `<div class="modules">${sides.map((t) => `<div><span class="team"><i class="dot ${t}"></i>${teams[t]}</span>${segments('formation-' + t, presets[m.format], formations[t], 'Modulo ' + teams[t])}</div>`).join('')}</div>`
        : ''
    }
 ${equilibrium(players) || `<div class="legend split">${sides.map((t) => `<span class="team"><i class="dot ${t}"></i>${teams[t]}</span>`).join('')}</div>`}
 <div class="pitch ${can ? 'editable' : ''}">${art(m, players)}</div>
 ${can ? '<small class="hint">Trascina un giocatore oltre metà campo per cambiarlo di squadra. Il salvataggio azzera i turni in porta.</small>' : ''}
 <button id="share">${icon('share', 18)} Condividi formazione</button>
 ${
   can
     ? `<details class="card block" id="manual" ${manual ? 'open' : ''}><summary class="line">Modifica a mano</summary>${players
         .map(
           (
             p,
           ) => `<details><summary class="line"><span class="team"><i class="dot ${p.team}"></i>${esc(p.name)}</span><span class="mono">${esc(p.role)} · ${vote(p.vote)}</span></summary>
 <div class="picker">${segments('team-' + p.id, teams, p.team, 'Squadra di ' + p.name)}
 ${segments('role-' + p.id, Object.keys(roleNames), p.role, 'Ruolo di ' + p.name)}</div></details>`,
         )
         .join('')}</details>
 <div class="action-bar"><button id="auto" class="grow">Bilancia</button><button id="lineup" class="primary grow">Salva e avvisa</button></div>`
     : ''
 }`
    $('#manual')?.addEventListener('toggle', (e) => (manual = e.target.open))
    on('#share', () => share(art(m, players, false), height(m)))
    if (!can) return
    if (landed) document.querySelector(`[data-player="${landed}"]`)?.classList.add('landed')
    on(
      '#panel input[type=radio]',
      (el) => {
        const [key, ...tail] = el.name.split('-')
        const target = tail.join('-')
        const p = players.find((p) => p.id === target)
        if (key === 'formation') {
          formations[target] = el.value
          arrange(players, target, el.value)
        }
        if (key === 'role') p.role = el.value
        if (key === 'team') {
          swap(p, el.value)
          reset()
        }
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
      await s.render()
    })
    function swap(p, t) {
      const others = players.filter((q) => q.team === t)
      if (others.length >= m.format) {
        const q = others.sort(
          (a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y),
        )[0]
        q.team = p.team
        q.y = 1 - q.y
      }
      p.team = t
    }
    const svg = $('.pitch svg')
    svg.onpointerdown = (e) => {
      const g = e.target.closest('[data-player]')
      if (!g) return
      const p = players.find((p) => p.id === g.dataset.player)
      svg.setPointerCapture(e.pointerId)
      svg.append(g)
      g.classList.add('dragging')
      const h = height(m)
      svg.onpointermove = (ev) => {
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(
          svg.getScreenCTM().inverse(),
        )
        p.x = Math.max(0.08, Math.min(0.92, pt.x / 360))
        p.y = clamp(pt.y, 24, h - 64) / h
        g.setAttribute('transform', `translate(${360 * p.x} ${h * p.y})`)
      }
      svg.onpointerup = svg.onpointercancel = () => {
        const side = p.y > 0.5 ? 'A' : 'B'
        if (p.team !== side) swap(p, side)
        draw(p.id)
      }
    }
  }
  draw()
}
