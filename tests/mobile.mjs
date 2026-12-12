import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
fs.mkdirSync('tests/shots', { recursive: true })
for (const [engine, colorScheme] of [
  [chromium, 'light'],
  [webkit, 'dark'],
]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({
      ...devices[engine === webkit ? 'iPhone 13' : 'Pixel 5'],
      deviceScaleFactor: 1,
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      colorScheme,
    })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 180))
    })
    page.setDefaultTimeout(5000)
    await page.goto('http://localhost:8000/')
    await page.locator('form').waitFor()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'tests/shots/' + colorScheme + '.png' })
    if (await page.locator('.banner').count()) await page.getByLabel('Chiudi').click()
    await page.getByText('Registrati').click()
    await page.getByLabel('Nickname').fill('Mario')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375))
    await page.locator('[data-mode=login]').click()
    await page.getByText('Password dimenticata?').click()
    await page.getByText('Invia link').waitFor()
    if (engine === chromium) {
      await page.waitForFunction(() => navigator.serviceWorker.controller)
      await page.context().setOffline(true)
      await page.reload()
      await page.getByText('Sei offline', { exact: true }).waitFor()
      await page.context().setOffline(false)
      await page.locator('form').waitFor()
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), colorScheme, 'OK')
  } finally {
    await browser.close()
  }
}
