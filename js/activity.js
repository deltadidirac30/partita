export async function readTrack(file, m) {
  const source = file.name.split('.').pop().toLowerCase()
  let points = []
  if (source === 'fit') {
    const { default: FitParser } = await import('../vendor/fit/fit-parser.js')
    const fit = await new FitParser({ force: false }).parseAsync(await file.arrayBuffer()).catch(() => {
      throw Error('File FIT non valido')
    })
    points =
      fit.records?.map((r) => ({
        time: +new Date(r.timestamp),
        lat: r.position_lat,
        lng: r.position_long,
        hr: r.heart_rate,
      })) || []
  } else if (source === 'gpx') {
    const xml = new DOMParser().parseFromString(await file.text(), 'application/xml')
    points = Array.from(xml.getElementsByTagNameNS('*', 'trkpt'), (pt) => {
      const text = (k) => pt.getElementsByTagNameNS('*', k)[0]?.textContent
      return {
        time: Date.parse(text('time')),
        lat: parseFloat(pt.getAttribute('lat')),
        lng: parseFloat(pt.getAttribute('lon')),
        hr: Number(text('hr')),
      }
    })
  } else throw Error('Scegli un file FIT o GPX')
  const start = Date.parse(m.starts_at)
  points = points
    .filter(
      (p) =>
        p.time >= start &&
        p.time <= start + m.duration_min * 60000 &&
        Math.abs(p.lat) <= 90 &&
        Math.abs(p.lng) <= 180,
    )
    .sort((a, b) => a.time - b.time)
  if (points.length < 2) throw Error('Nessuna traccia GPS valida nell’orario della partita')
  return { points, source }
}
const scale = 111195
const rad = (angle) => (angle * Math.PI) / 180
function meters(p, center) {
  return [(p.lng - center.lng) * scale * Math.cos(rad(center.lat)), (p.lat - center.lat) * scale]
}
export function geometry(center, width, length, angle) {
  const c = Math.cos(rad(angle)),
    s = Math.sin(rad(angle))
  function project(p) {
    const [east, north] = meters(p, center)
    return [0.5 + (east * c - north * s) / width, 0.5 - (east * s + north * c) / length]
  }
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => [
    center.lat + (y * length * c - x * width * s) / (2 * scale),
    center.lng + (x * width * c + y * length * s) / (2 * scale * Math.cos(rad(center.lat))),
  ])
  return { project, corners }
}
export function summarize({ points, source }, project) {
  let distance = 0,
    max = 0,
    sprints = 0,
    streak = 0
  const heart = [],
    heat = []
  points.forEach((p, i) => {
    if (p.hr > 0 && p.hr < 260) heart.push(p.hr)
    const xy = project(p)
    if (xy.every((v) => v >= 0 && v <= 1)) heat.push(xy.map((v) => Math.round(v * 1000) / 1000))
    if (!i) return
    const prev = points[i - 1],
      seconds = (p.time - prev.time) / 1000
    if (seconds <= 0 || seconds > 30) {
      streak = 0
      return
    }
    const segment = Math.hypot(...meters(p, prev))
    const speed = (segment * 3.6) / seconds
    distance += segment
    max = Math.max(max, speed)
    const old = streak
    streak = speed > 18 ? streak + seconds : 0
    if (streak >= 3 && old < 3) sprints++
  })
  return {
    source,
    distance_m: Math.round(distance),
    duration_s: Math.floor((points.at(-1).time - points[0].time) / 1000),
    max_speed_kmh: +max.toFixed(1),
    sprints,
    avg_hr: heart.length ? Math.round(heart.reduce((a, b) => a + b) / heart.length) : null,
    heat_points: heat.filter((_, i) => i % Math.ceil(heat.length / 800) === 0),
  }
}
