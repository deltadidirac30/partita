import { db, state as s, $, esc, options, on, result, rpc, toast } from '../core.js'
import {teams} from '../core.js'
const presets = {
  5: ['1-2-1', '2-1-1', '2-2'],
  6: ['2-2-1', '1-3-1', '3-2'],
  7: ['3-2-1', '2-3-1'],
  8: ['3-3-1', '2-3-2'],
  11: ['4-4-2', '4-3-3', '3-5-2'],
}
const sides = ['A', 'B']
const roleNames = { POR: 'Portiere', DIF: 'Difensore', CEN: 'Centrocampista', ATT: 'Attaccante' }
const roleFor = (p) =>
  ({ portiere: 'POR', difensore: 'DIF', centrocampista: 'CEN', attaccante: 'ATT' })[
    p.profiles?.preferred_role
  ]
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
function balance(players, ratings) {
  let best = Infinity,
    split
  for (let i = 0; i < 500; i++) {
    const order = shuffle(players)
    const sums = { POR: 0, DIF: 0, CEN: 0, ATT: 0, score: 0 }
    order.forEach((p, j) => {
      const sign = j % 2 ? 1 : -1
      if (roleFor(p)) sums[roleFor(p)] += sign
      sums.score += sign * Number(ratings[p.user_id||p.guest_id] ?? 0.5)
    })
    const loss = Object.values(sums).reduce((a, v) => a + v * v, 0) + 4 * sums.POR ** 2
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
  rows.forEach((count, i) => {
    const role = i === 0 ? 'POR' : i === 1 ? 'DIF' : i === rows.length - 1 ? 'ATT' : 'CEN'
    for (let j = 0; j < count && rest.length; j++) {
      const idx = rest.findIndex((p) => roleFor(p) === role)
      const fallback = rest.findIndex((p) => !roleFor(p))
      const [p] = rest.splice(idx >= 0 ? idx : fallback >= 0 ? fallback : 0, 1)
      p.role = role
      p.x = (j + 0.5) / count
      p.y = 0.08 + (i * 0.36) / (rows.length - 1)
      if (team === 'A') p.y = 1 - p.y
    }
  })
}
export const pitch = `<rect width="360" height="600" fill="#11714b"/><path stroke="#166844" stroke-width="60" d="M0 30H360M0 150H360M0 270H360M0 390H360M0 510H360"/>
 <g stroke="#c6f4ce" opacity=".8" fill="none" stroke-width="1.5">
 <path d="M9 10h342v580H9zM9 300h342M68 10v95h224V10M68 590v-95h224v95M126 10v40h108V10M126 590v-40h108v40"/>
 <circle cx="180" cy="300" r="52"/><circle cx="180" cy="300" r="3" fill="white"/></g>`
function art(m, players) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 600" aria-label="Formazione sul campo">
 ${pitch}${players
   .filter((p) => p.team)
   .map(
     (p) => `<g data-player="${p.id}" transform="translate(${p.x * 360} ${p.y * 600})">
 <circle r="17" stroke="white" stroke-width="1.5" fill="${p.team==='A'?'#f6f6f2':'#161816'}"/>
 <g fill="white" font-family="sans-serif" font-weight="bold" text-anchor="middle" stroke="#09261e" stroke-width="3" paint-order="stroke">
 <text y="5" font-size="13">${esc(p.name.slice(0, 2).toUpperCase())}</text>
 <text y="29" font-size="11">${esc(p.name.slice(0, 10))}</text><text y="40" font-size="9">${esc(p.role)}</text></g></g>`,
   )
   .join('')}</svg>`
}
async function share(svg) {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1800
  canvas.getContext('2d').drawImage(img, 0, 0, 1080, 1800)
  const file = new File([await new Promise((resolve) => canvas.toBlob(resolve))], 'formazione.png', {
    type: 'image/png',
  })
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file], title: 'Partita · Formazione' })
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
  const list = await result(db.from('match_lineups').select('*').eq('match_id', m.id))
  const formations = Object.fromEntries(
    sides.map((t) => [t, list.find((x) => x.team === t)?.formation || presets[m.format][0]]),
  )
  const players = confirmed.map((p) => ({
    ...p,
    id: p.id,
    name: p.profiles?.nickname || 'Ex membro',
    role: p.pitch_role,
    x: p.pitch_x,
    y: p.pitch_y,
  }))
  const reset = () => sides.forEach((t) => arrange(players, t, formations[t]))
  if (!players.length || (!can && !list.length)) {
    $('#panel').textContent = 'Squadre ancora da preparare.'
    return
  }
  const ratings = can ? await rpc('ratings', { p_group: m.group_id }) : {}
  if (can && players.some((p) => !p.team)) {
    balance(players, ratings)
    reset()
  }
  function draw() {
    $('#panel').innerHTML =
      `<div class="row">${sides.map((t) => `<label class="grow">${teams[t]}<select data-side="${t}" ${can ? '' : 'disabled'}>${options(Object.fromEntries(presets[m.format].map((v) => [v, v])), formations[t])}</select></label>`).join('')}</div>
 ${can ? '<button id="auto">Bilancia automaticamente</button><small>Trascina per spostare. Attraversa la metà campo per cambiare squadra. Salva per avvisare il gruppo e azzerare i turni.</small>' : ''}
 <div class="pitch ${can ? 'editable' : ''}">${art(m, players)}</div>
 ${can ? '<button id="lineup" class="primary">Salva e avvisa</button>' : ''}
 <button id="share">Condividi formazione</button>
 ${players
   .map(
     (p) =>
       `<div class="row"><strong class="grow">${esc(p.name)}</strong>${
         can
           ? `<select class="side" aria-label="Squadra di ${esc(p.name)}" data-team="${p.id}">${options(teams, p.team)}</select>
 <select class="grow" aria-label="Ruolo di ${esc(p.name)}" data-role="${p.id}">${options(roleNames, p.role)}</select>`
           : esc(teams[p.team] || 'Da assegnare') + ' ' + esc(p.role)
       }</div>`,
   )
   .join('')}`
    on('#share', () => share(art(m, players)))
    if (!can) return
    on(
      '[data-side]',
      (el) => {
        formations[el.dataset.side] = el.value
        reset()
        draw()
      },
      'change',
    )
    on(
      '[data-role]',
      (el) => {
        players.find((p) => p.id === el.dataset.role).role = el.value
        draw()
      },
      'change',
    )
    on(
      '[data-team]',
      (el) => {
        const p = players.find((p) => p.id === el.dataset.team)
        swap(p, el.value)
        reset()
        draw()
      },
      'change',
    )
    on('#auto', () => {
      balance(players, ratings)
      reset()
      draw()
    })
    on('#lineup', async () => {
      await rpc('set_lineup', {
        p_match: m.id,
        p_formations: formations,
        p_players: players.map(({ id, team, role, x, y }) => ({ id, team, role, x, y })),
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
      svg.onpointermove = (ev) => {
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse())
        p.x = Math.max(0.08, Math.min(0.92, pt.x / 360))
        p.y = Math.max(0.04, Math.min(0.92, pt.y / 600))
        g.setAttribute('transform', `translate(${360 * p.x} ${600 * p.y})`)
      }
      svg.onpointerup = svg.onpointercancel = () => {
        const side = p.y > 0.5 ? 'A' : 'B'
        if (p.team !== side) swap(p, side)
        draw()
      }
    }
  }
  draw()
}
