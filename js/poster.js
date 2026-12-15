// Immagine PNG delle squadre: partita, voti a confronto e campo con foto, nomi e ruoli.
// Disegnata direttamente sul canvas, così caratteri e foto escono uguali su iPhone e Android.
import { arrival, initials, vote } from './core.js'
import { HEIGHT, WIDTH } from './pitch.js'
const W = 400,
  SCALE = 2.7
async function picture(url) {
  if (!url) return null
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = url
  try {
    await Promise.race([
      img.decode(),
      new Promise((_, fail) => setTimeout(() => fail(Error('lenta')), 5000)),
    ])
    return img
  } catch {
    return null // senza foto restano le iniziali
  }
}
export async function poster(m, players, balance) {
  const list = players.filter((p) => p.team)
  const [faces] = await Promise.all([
    Promise.all(list.map((p) => picture(p.photo))),
    ...['600 12px Geist', '700 12px Geist', '500 12px Geist', '500 12px Mono'].map((f) =>
      document.fonts.load(f).catch(() => {}),
    ),
  ])
  const css = getComputedStyle(document.documentElement)
  const color = (name) => css.getPropertyValue('--' + name).trim()
  const top = balance ? 208 : 104
  const total = top + HEIGHT + 44
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(W * SCALE)
  canvas.height = Math.round(total * SCALE)
  const c = canvas.getContext('2d')
  c.scale(SCALE, SCALE)
  function text(value, x, y, font, fill, align = 'left', max = 360) {
    const [, weight, size, family] = font.match(/^(\d+) ([\d.]+) (\w+)$/)
    let px = Number(size)
    do c.font = `${weight} ${px}px ${family}, sans-serif`
    while (c.measureText(value).width > max && (px -= 0.5) > 8)
    c.fillStyle = fill
    c.textAlign = align
    c.fillText(value, x, y)
  }
  function box(x, y, w, h, r, fill, stroke) {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = 1
      c.stroke()
    }
  }
  function disc(x, y, r, fill, stroke, width = 1) {
    c.beginPath()
    c.arc(x, y, r, 0, 7)
    if (fill) {
      c.fillStyle = fill
      c.fill()
    }
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.stroke()
    }
  }
  const light = '#f6f6f2',
    dark = '#161816'
  c.fillStyle = color('bg')
  c.fillRect(0, 0, W, total)
  const start = new Date(m.starts_at)
  const day = start.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
  const hour = start.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
  text(m.field_name, 20, 46, '700 27 Geist', color('ink'))
  text(
    [`${day[0].toUpperCase() + day.slice(1)}, ${hour}`, 'Calcio a ' + m.format, arrival(m)]
      .filter(Boolean)
      .join(' · '),
    20,
    70,
    '500 13.5 Geist',
    color('ink-2'),
  )
  if (balance) {
    const { a, b, share, verdict, count } = balance
    for (const [t, x, align, value, name] of [
      ['A', 20, 'left', a, 'Chiari'],
      ['B', 380, 'right', b, 'Scuri'],
    ]) {
      const dir = t === 'A' ? 1 : -1
      disc(x + dir * 6, 99, 5.5, t === 'A' ? light : dark, '#8a8d88')
      text(name, x + dir * 18, 104, '600 14 Geist', color('ink'), align)
      text(vote(value), x, 139, '700 34 Geist', color('ink'), align)
      const people = count[t] === 1 ? '1 giocatore' : count[t] + ' giocatori'
      text(
        `media ${vote(value / count[t])} · ${people}`,
        x,
        157,
        '500 11.5 Geist',
        color('ink-2'),
        align,
        170,
      )
    }
    text(verdict, 200, 178, '600 13.5 Geist', color('ink'), 'center')
    box(20, 187, 360, 7, 3.5, dark, '#8a8d88')
    c.save()
    c.beginPath()
    c.roundRect(20, 187, 360, 7, 3.5)
    c.clip()
    c.fillStyle = light
    c.fillRect(20, 187, 3.6 * share, 7)
    c.restore()
    c.fillStyle = color('ink-2')
    c.fillRect(199.5, 184, 1, 13)
  }
  // Campo
  c.save()
  c.translate((W - WIDTH) / 2, top)
  c.beginPath()
  c.roundRect(0, 0, WIDTH, HEIGHT, 18)
  c.clip()
  c.fillStyle = color('pitch')
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.fillStyle = 'rgb(255 255 255 / .035)'
  for (const i of [0, 2, 4, 6]) c.fillRect(0, (HEIGHT / 8) * i, WIDTH, HEIGHT / 8)
  c.fillStyle = 'rgb(0 0 0 / .12)'
  c.fillRect(0, 0, WIDTH, HEIGHT / 2)
  c.fillStyle = 'rgb(255 255 255 / .07)'
  c.fillRect(0, HEIGHT / 2, WIDTH, HEIGHT / 2)
  c.strokeStyle = 'rgb(255 255 255 / .55)'
  c.lineWidth = 1.4
  c.stroke(
    new Path2D(
      `M14 14h332v${HEIGHT - 28}h-332zM14 ${HEIGHT / 2}h332M110 14v54h140V14M110 ${HEIGHT - 14}v-54h140v54M222 ${HEIGHT / 2}a42 42 0 1 1-84 0a42 42 0 1 1 84 0`,
    ),
  )
  box(22, 22, 56, 20, 10, dark, '#ffffff59')
  text('SCURI', 50, 35.5, '500 10 Mono', '#fff', 'center')
  box(22, HEIGHT - 42, 60, 20, 10, light)
  text('CHIARI', 52, HEIGHT - 28.5, '500 10 Mono', '#141614', 'center')
  list.forEach((p, i) => {
    const x = p.x * WIDTH,
      y = p.y * HEIGHT,
      pale = p.team === 'A',
      fill = pale ? light : dark,
      ink = pale ? '#141614' : '#fff'
    disc(x, y + 2, 21, 'rgb(0 0 0 / .14)')
    disc(x, y, 20, fill, 'rgb(255 255 255 / .5)', 1.5)
    if (faces[i]) {
      const img = faces[i],
        side = Math.min(img.naturalWidth, img.naturalHeight)
      c.save()
      c.beginPath()
      c.arc(x, y, 17, 0, 7)
      c.clip()
      c.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        x - 17,
        y - 17,
        34,
        34,
      )
      c.restore()
    } else {
      if (p.guest_id) {
        c.setLineDash([3, 2])
        disc(x, y, 16.5, null, ink)
        c.setLineDash([])
      }
      text(initials(p.name), x, y + 5, '600 14 Geist', ink, 'center')
    }
    box(x - p.w / 2, y + 23, p.w, 31, 7, pale ? '#fff' : dark, pale ? '#16181626' : '#ffffff40')
    text(p.tag, x, y + 36, '600 12.5 Geist', ink, 'center', p.w - 8)
    text(
      p.role + (p.guest_id ? ' · EST.' : ''),
      x,
      y + 48,
      '500 9.5 Mono',
      pale ? '#626761' : '#b9bcb6',
      'center',
      p.w - 6,
    )
  })
  c.restore()
  text('Partita', 200, total - 17, '600 13 Geist', color('ink-2'), 'center')
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
  if (!blob) throw Error('Immagine non riuscita, riprova')
  const stamp = new Intl.DateTimeFormat('sv-SE').format(start)
  return new File([blob], `squadre-${stamp}.png`, { type: 'image/png' })
}
// Anteprima: il secondo tocco apre subito la condivisione (iPhone la blocca se arriva dopo un'attesa).
export function preview(file, notify) {
  const url = URL.createObjectURL(file)
  const data = { files: [file] }
  const native = !!navigator.canShare?.(data)
  const dialog = document.createElement('dialog')
  dialog.className = 'poster'
  dialog.innerHTML = `<img src="${url}" alt="Immagine delle squadre">
 <div class="row">${native ? '<button class="primary grow" data-share>Condividi</button>' : ''}<a class="btn grow ${native ? '' : 'primary'}" download="${file.name}" href="${url}">Salva immagine</a></div>
 <button data-close>Chiudi</button>`
  document.body.append(dialog)
  dialog.onclose = () => {
    dialog.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  dialog.querySelector('[data-close]').onclick = () => dialog.close()
  const button = dialog.querySelector('[data-share]')
  if (button)
    button.onclick = async () => {
      try {
        await navigator.share(data)
        dialog.close()
      } catch (e) {
        if (e.name !== 'AbortError') notify('Condivisione non riuscita: usa Salva immagine')
      }
    }
  dialog.showModal()
}
