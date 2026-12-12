// Dati sintetici per confrontare sempre lo stesso stato, senza toccare Supabase.
import { chromium } from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir = 'tests/shots/v2'
fs.mkdirSync(dir, { recursive: true })
const browser = await chromium.launch()
const start = '2026-12-17T20:00:00.000Z'
const names = [
  'Marco Rinaldi',
  'Gianni',
  'Luca Ferri',
  'Andrea Conti',
  'Matteo Sala',
  'Davide Villa',
  'Paolo Neri',
  'Dario Sala',
  'Toni Bassi',
]
const profiles = names.map((nickname, i) => ({
  nickname,
  id: 'u' + i,
  preferred_role: i === 0 ? 'difensore' : 'jolly',
  shirt_number: i + 7,
}))
const pos = [
  [0.5, 0.57, 'ATT'],
  [0.76, 0.73, 'DIF'],
  [0.5, 0.87, 'POR'],
  [0.24, 0.73, 'DIF'],
  [0.5, 0.41, 'ATT'],
  [0.5, 0.065, 'POR'],
  [0.25, 0.23, 'DIF'],
  [0.75, 0.23, 'DIF'],
  [0.5, 0.41, 'ATT'],
]
const players = profiles.map((p, i) => {
  const guest = i === 1 || i === 4
  return {
    id: 'p' + i,
    guest_id: guest ? 'g' + i : null,
    guests: guest ? { name: p.nickname } : null,
    user_id: guest ? null : p.id,
    profiles: guest ? null : p,
    invited_by: guest ? 'u0' : null,
    status: 'confirmed',
    team: i < 5 ? 'A' : 'B',
    paid: ![1, 2, 7].includes(i),
    pitch_x: pos[i][0],
    pitch_y: pos[i][1],
    pitch_role: pos[i][2],
  }
})
players[4].pitch_y = 0.57
players[4].pitch_x = 0.76
players[0].pitch_x = 0.24
const group = { id: 'g', name: 'Calcetto del giovedì', created_by: 'u0', invite_code: 'a1b2c3d4' }
const match = {
  id: 'm',
  format: 5,
  capacity: 10,
  price_per_person: 8,
  field_name: 'Tor di Quinto, campo 3',
  field_booked: true,
  group_id: 'g',
  created_by: 'u0',
  duration_min: 60,
  starts_at: start,
  status: 'scheduled',
  gk_rotation_min: 5,
  match_players: players,
  match_lineups: [
    { team: 'A', formation: '2-2' },
    { team: 'B', formation: '2-2' },
  ],
  match_events: [],
}
const stats = {
  players: players.map((p, i) => ({
    user_id: 'u' + i,
    nickname: names[i],
    external: !!p.guest_id,
    goals: 14 - i,
    assists: 8 - i,
    played: 12,
    wins: 8,
    draws: 2,
    losses: 2,
    keeper: 4,
    rate: 66.7,
    average: 1,
  })),
  seasons: [2026],
  streaks: { A: 3, B: 2 },
  badges: [{ label: 'Fedelissimo', nickname: names[0], value: 8 }],
  history: [],
}
const turns = Array.from({ length: 12 }, (_, i) =>
  ['A', 'B'].map((team, j) => ({
    team,
    turn_index: i,
    player_id: 'p' + (j ? [5, 6, 7, 8][i % 4] : [2, 3, 1, 0, 4][i % 5]),
  })),
).flat()
const views = [
  ['login', '', '.credentials'],
  ['home', 'partite', '.fixture'],
  ['riepilogo', 'partita/m', '.kpis'],
  ['giocatori', 'partita/m/iscritti', '.external'],
  ['squadre', 'partita/m/squadre', '.pitch'],
  ['porta-prima', 'partita/m/porta', '#draw'],
  ['porta-dopo', 'partita/m/porta', '#remaining'],
  ['risultato', 'partita/m/risultato', '#score'],
  ['statistiche', 'statistiche', '#ranking'],
  ['profilo', 'profilo', '#preferences input'],
]
try {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 2,
      locale: 'it-IT',
      timezoneId: 'Europe/Rome',
      colorScheme,
      isMobile: true,
      hasTouch: true,
    })
    await context.routeWebSocket(/supabase/, () => {})
    for (const [name, route, selector] of views) {
      const active = name === 'porta-dopo'
      const finished = name === 'risultato'
      const game = {
        ...match,
        goalkeeper_turns: active ? turns : [],
        ...(finished ? { score_a: 4, score_b: 2, status: 'played' } : {}),
      }
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.clock.setFixedTime(
        new Date(Date.parse(start) + (active ? 378000 : finished ? 7300000 : -86400000)),
      )
      await page.addInitScript(
        ({ signed, user }) => {
          localStorage.offered = '1'
          if (signed)
            localStorage.setItem(
              'sb-zfgckamulyptirxlriqf-auth-token',
              JSON.stringify({
                access_token: 'test',
                refresh_token: 'test',
                expires_at: 4102444800,
                user,
              }),
            )
        },
        { signed: !!route, user: { id: 'u0', email: 'marco@example.com' } },
      )
      await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
      await page.route('https://*.supabase.co/**', (r) => {
        const req = r.request(),
          url = new URL(req.url()),
          table = url.pathname.split('/').pop()
        const data = {
          profiles: profiles[0],
          groups: [group],
          group_members: players
            .filter((p) => p.user_id)
            .map((p) => ({ ...p, role: p.user_id === 'u0' ? 'admin' : 'member' })),
          matches: url.searchParams.has('id')
            ? game
            : [
                game,
                {
                  ...game,
                  id: 'n',
                  starts_at: '2026-12-23T19:00:00Z',
                  field_name: 'Sporting Club',
                  field_booked: false,
                  match_players: players.slice(0, 4),
                },
                {
                  ...game,
                  id: 'z',
                  starts_at: '2026-12-10T20:00:00Z',
                  status: 'played',
                  score_a: 4,
                  score_b: 2,
                },
              ],
          match_players: players,
          match_lineups: game.match_lineups,
          goalkeeper_turns: game.goalkeeper_turns,
          match_events: [],
          preferences: { muted: [] },
          statistics: stats,
          withdrawal_log: [],
          ratings: {},
          notifications: [],
        }
        return r.fulfill({ json: data[table] ?? [], headers: { 'content-range': '*/0' } })
      })
      await page.goto('http://localhost:8000/#' + route)
      try {
        await page.locator(selector).first().waitFor({ timeout: 4000 })
      } catch (e) {
        console.error(name, errors, (await page.locator('body').innerText()).slice(0, 200))
        throw e
      }
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(300)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375), name)
      assert.equal(await page.locator('#toast').isVisible(), false, name)
      assert.ok(!(await page.locator('body').innerText()).includes('${'), name)
      await page.screenshot({ path: `${dir}/${name}-${colorScheme}.png` })
      assert.deepEqual(errors, [])
      await page.close()
    }
    await context.close()
    console.log('Dieci schermate verificate', colorScheme)
  }
} finally {
  await browser.close()
}
