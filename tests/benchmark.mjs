import { chromium } from 'playwright'
import assert from 'node:assert/strict'
// Misura il tempo fino al primo fotogramma con il controllo della nuova vista.
export async function benchmark([{ email, password, db }]) {
  const b = await chromium.launch()
  try {
    const g = (await db.rpc('create_group', { p_name: 'Test fluidità' }).throwOnError()).data
    const { user } = (await db.auth.getUser()).data
    const f = (
      await db
        .from('fields')
        .insert({ name: 'Test', group_id: g, lat: 42, lng: 12, created_by: user.id })
        .select()
        .single()
        .throwOnError()
    ).data
    const m = (
      await db
        .rpc('create_match', {
          p_group: g,
          p_start: new Date(Date.now() + 4 * 3600000).toISOString(),
          p_field: f.id,
          p_details: { format: 5, duration: 60 },
        })
        .throwOnError()
    ).data
    await db.rpc('join_match', { p_match: m }).throwOnError()
    const p = await b.newPage({ viewport: { width: 375, height: 812 } })
    await p.route('https://tile.openstreetmap.org/**', (r) => r.abort())
    let count = 0
    p.on('request', (r) => {
      if (r.url().includes('/rest/v1/')) count++
    })
    await p.goto(process.env.APP_URL || 'http://localhost:8000/')
    await p.fill('[name=email]', email)
    await p.fill('[name=password]', password)
    await p.click('form button')
    await p.locator('.fixture').first().waitFor()
    const timings = []
    for (const [hash, selector] of [
      ['gruppo', '#join'],
      ['profilo', '#profile'],
      ['partite', '.fixture'],
      ['partita/' + m + '/porta', '#rotation'],
      ['partita/' + m + '/squadre', '#auto'],
      ['partita/' + m + '/porta', '#rotation'],
      ['partita/' + m + '/squadre', '#auto'],
      ['partite', '.fixture'],
    ]) {
      count = 0
      const ms = await p.evaluate(
        ([hash, sel]) =>
          new Promise((resolve, reject) => {
            const start = performance.now()
            location.hash = hash
            function check() {
              if (document.querySelector(sel)) resolve(Math.round(performance.now() - start))
              else if (performance.now() - start > 7000) reject(document.body.innerText.slice(0, 200))
              else requestAnimationFrame(check)
            }
            check()
          }),
        [hash, selector],
      )
      timings.push([hash.split('/').at(-1), ms, count])
      await p.waitForTimeout(300)
    }
    console.table(timings.map(([vista, ms, richieste]) => ({ vista, ms, richieste })))
    assert.deepEqual(
      timings.slice(5, 7).map((row) => row[2]),
      [0, 0],
      'Le schede già aperte devono condividere i dati',
    )
  } finally {
    await b.close()
  }
}
