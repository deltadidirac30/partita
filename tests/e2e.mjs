import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
// Due account temporanei già confermati. Il chiamante rimuove il gruppo a fine prova.
// La funzione finish simula lo scorrere del tempo nel database di prova.
export async function test([owner, friend], finish) {
  const engine = process.env.WEBKIT ? webkit : chromium
  const browser = await engine.launch()
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    colorScheme: process.env.WEBKIT ? 'dark' : 'light',
    acceptDownloads: true,
  })
  fs.mkdirSync('tests/shots', { recursive: true })
  const errors = []
  page.setDefaultTimeout(9000)
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.log('Errore pagina', new URL(page.url()).hash, err.stack)
  })
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('supabase.co'))
      console.log('HTTP', r.status(), new URL(r.url()).pathname)
  })
  const find = (s) => page.locator(s)
  // Usa un tocco reale anche sulle caselle. Su WebKit il controllo dei clic
  // del mouse emulato può ricevere coordinate non finite dopo lo scorrimento.
  const tap = (s) => find(s).tap()
  const shot = async (label) => {
    await page.screenshot({ path: 'tests/shots/' + label + '.png', fullPage: true })
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 375),
      label + ' supera il bordo',
    )
  }
  const check = async (q) => {
    const { data, error } = await q
    if (error) throw Error(error.message)
    return data
  }
  await page.route('https://tile.openstreetmap.org/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: fs.readFileSync('icons/icon-192.png') }),
  )
  try {
    await page.goto(process.env.APP_URL || 'http://localhost:8000/')
    await find('[name=email]').fill(owner.email)
    await find('[name=password]').fill(owner.password)
    await tap('form button')
    await find('#new input').fill('Amici <del campo>')
    await tap('#new button')
    await tap('[href="#nuova"]')
    const group = await check(owner.db.from('groups').select('*').single())
    await check(friend.db.rpc('join_group', { p_code: group.invite_code }))
    await find('[name=name]').fill('Campo & amici')
    await find('#map').tap({ position: { x: 120, y: 105 } })
    await find('[name=price]').fill('8')
    await shot('creazione')
    await tap('#match .primary')
    await tap('.tabs [href$="/iscritti"]')
    await tap('#yes')
    await find('#yes[aria-pressed=true]').waitFor()
    const id = page.url().split('/').at(-2)
    await page.waitForTimeout(1400)
    await check(friend.db.rpc('join_match', { p_match: id }))
    await page.getByText('2/10 posti', { exact: true }).waitFor()
    await shot('partita')
    await tap('#paid')
    await page.waitForFunction(() => document.querySelector('#panel')?.textContent.includes('Pagato'))
    await page.waitForTimeout(600)
    await tap('nav [href="#partite"]')
    await find('.fixture').first().waitFor()
    if (engine === chromium) {
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      await page.context().setOffline(true)
      await page.reload()
      await page.getByText('Sei offline', { exact: true }).waitFor()
      await page.getByText('Campo & amici', { exact: true }).waitFor()
      await page.context().setOffline(false)
    }
    await find('.fixture').first().tap()
    await tap('[href^="#modifica"]')
    await find('[name=start]').fill(new Date(Date.now() + 48 * 3600000).toISOString().slice(0, 16))
    await tap('#match .primary')
    await tap('#accept')
    await check(friend.db.rpc('reconfirm_match', { p_match: id }))
    await page.locator('#book').waitFor()
    await page.waitForFunction(
      () =>
        !document.querySelector('#accept') &&
        document.querySelector('.counts')?.textContent.includes('0 da riconfermare'),
    )
    await tap('#guest')
    await find('#add-guest [name=name]').fill('Gianni')
    await tap('#add-guest .primary')
    await page.getByText('Esterno · invitato da Prova 0').waitFor()
    await tap('summary:has(.external)')
    await tap('details[open] [data-action=paid]')
    await page.getByText('Hanno pagato · 2').waitFor()
    await tap('#book')
    await find('#book[checked]').waitFor()
    await tap('.tabs [href$="/squadre"]')
    await tap('#auto')
    await shot('squadre')
    await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false }))
    await tap('#share')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      tap('.poster [download]'),
    ])
    assert.match(download.suggestedFilename(), /^squadre-\d{4}-\d\d-\d\d\.png$/)
    await tap('.poster [data-close]')
    await tap('#lineup')
    await page.getByText('Squadre salvate', { exact: true }).waitFor()
    await page.waitForTimeout(650)
    await tap('.tabs [href$="/porta"]')
    await tap('#draw')
    await find('#remaining').waitFor()
    await shot('porta')
    await tap('[href="#profilo"]')
    await find('#preferences input').first().waitFor()
    await shot('profilo')
    await find('#preferences input').first().tap()
    await page.getByText('Preferenze aggiornate', { exact: true }).waitFor()
    await tap('[href="#avvisi"]')
    await find('article a').first().waitFor()
    await shot('avvisi')
    if (finish) {
      const start = await finish(id)
      await page.goto(new URL('#partita/' + id + '/risultato', page.url()).href)
      await find('[name=score_a]').fill('1')
      await tap('#add')
      await find('[name=minute]').fill('3')
      const scorer = await find('[name=scorer_id] option')
        .filter({ hasText: 'Chiari ·' })
        .first()
        .getAttribute('value')
      await find('[name=scorer_id]').selectOption(scorer)
      await tap('#score .primary')
      await page.getByText('Risultato salvato', { exact: true }).waitFor()
      await page.waitForTimeout(650)
      await tap('.tabs [href$="/corsa"]')
      const match = await check(
        owner.db.from('matches').select('field_lat,field_lng').eq('id', id).single(),
      )
      const xml =
        '<gpx><trk><trkseg>' +
        [0, 1, 2, 3, 4]
          .map(
            (i) =>
              `<trkpt lat="${match.field_lat + i * 0.000055}" lon="${match.field_lng}"><time>${new Date(Date.parse(start) + 1000 * i).toISOString()}</time></trkpt>`,
          )
          .join('') +
        '</trkseg></trk></gpx>'
      await find('#file').setInputFiles({
        name: 'prova.gpx',
        mimeType: 'application/gpx+xml',
        buffer: Buffer.from(xml),
      })
      await find('#sample').waitFor()
      await shot('corsa')
      const [request] = await Promise.all([
        page.waitForRequest((r) => r.url().endsWith('/rpc/save_activity') && r.method() === 'POST'),
        tap('#alignment button'),
      ])
      const { p_summary } = request.postDataJSON()
      assert.deepEqual(Object.keys(p_summary).sort(), [
        'avg_hr',
        'distance_m',
        'duration_s',
        'heat_points',
        'max_speed_kmh',
        'source',
        'sprints',
      ])
      assert.ok(
        p_summary.heat_points.length && p_summary.heat_points.flat().every((v) => v >= 0 && v <= 1),
      )
      await find('#delete').waitFor()
      await tap('[href="#statistiche"]')
      await find('#ranking details').first().waitFor()
      await shot('statistiche')
      await page.getByText('Esterni', { exact: true }).waitFor()
      await tap('nav [href="#gruppo"]')
      page.on('dialog', (d) => d.accept())
      const book = () =>
        friend.db.rpc('organize', { p_match: id, p_action: 'book', p_player: null, p_value: true })
      assert.equal((await book()).error?.code, 'P0001')
      await tap('.management summary')
      await tap('[data-op=promote]')
      await find('[data-op=demote]').waitFor({ state: 'attached' })
      await check(book())
      await tap('.management summary')
      await tap('[data-op=demote]')
      await find('[data-op=promote]').waitFor({ state: 'attached' })
      assert.equal((await book()).error?.code, 'P0001')
    }
    assert.deepEqual(errors, [])
    console.log('Percorso completo verificato su', engine.name())
  } catch (e) {
    console.log('Vista', new URL(page.url()).hash, 'Avviso', await find('#toast').textContent())
    await page.screenshot({ path: 'tests/shots/errore.png' })
    throw e
  } finally {
    await browser.close()
  }
}
