/**
 * Снимает скриншоты прототипа для документации (docs/screenshots).
 *
 * Использование:
 *   1) npm run build && npm run preview   — поднять локальный сервер на :4173
 *   2) npm run screenshots                — снять скриншоты с http://localhost:4173/
 *   Можно указать другой адрес: BASE_URL=https://example.com/ npm run screenshots
 */
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outputDir = resolve(projectRoot, 'docs/screenshots')
const baseUrl = process.env.BASE_URL || 'http://localhost:4173/'

const urlFor = (scenario) => (scenario === 'matching' ? baseUrl : `${baseUrl}?scenario=${scenario}`)

const disableSmoothScroll = (page) =>
  page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto'
  })

const scrollToSelector = async (page, selector, offset = 16) => {
  await page.evaluate(
    ({ selector, offset }) => {
      const element = document.querySelector(selector)
      if (!element) return
      window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - offset)
    },
    { selector, offset },
  )
  await page.waitForTimeout(250)
}

const main = async () => {
  await mkdir(outputDir, { recursive: true })
  const browser = await chromium.launch()

  try {
    // ---------- Десктоп 1440×1000 ----------
    const desktop = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    })
    const page = await desktop.newPage()

    for (const [scenario, filename] of [
      ['matching', '01-matching-desktop.png'],
      ['offer_ready', '02-offer-ready-desktop.png'],
      ['clarification', '03-clarification-desktop.png'],
      ['received', '04-received-desktop.png'],
      ['paid', '05-paid-desktop.png'],
    ]) {
      await page.goto(urlFor(scenario), { waitUntil: 'networkidle' })
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: resolve(outputDir, filename), fullPage: true })
      console.log('saved', filename)
    }

    // Демо-плеер: развёрнутый режим
    await page.goto(baseUrl, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    await page.getByTestId('open-scenarios').click()
    await page.waitForTimeout(350)
    await page.screenshot({ path: resolve(outputDir, '06-demo-dock-desktop.png') })
    console.log('saved 06-demo-dock-desktop.png')
    await page.getByTestId('demo-player').getByRole('button', { name: 'Все состояния' }).click()
    await page.waitForTimeout(350)
    await page.screenshot({ path: resolve(outputDir, '06-scenarios-dialog-desktop.png') })
    console.log('saved 06-scenarios-dialog-desktop.png')

    // Диалог оплаты
    await page.goto(urlFor('offer_ready'), { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    await page.getByTestId('primary-action').click()
    await page.waitForTimeout(350)
    await page.screenshot({ path: resolve(outputDir, '07-pay-dialog-desktop.png') })
    console.log('saved 07-pay-dialog-desktop.png')
    await desktop.close()

    // ---------- Телефон 390×844 ----------
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const phone = await mobile.newPage()

    await phone.goto(urlFor('matching'), { waitUntil: 'networkidle' })
    await phone.evaluate(() => document.fonts.ready)
    await disableSmoothScroll(phone)
    await phone.screenshot({ path: resolve(outputDir, '08-matching-mobile-top.png') })
    console.log('saved 08-matching-mobile-top.png')

    await scrollToSelector(phone, '[data-testid="item-matched"]', 12)
    await phone.screenshot({ path: resolve(outputDir, '09-matching-mobile-item.png') })
    console.log('saved 09-matching-mobile-item.png')

    await scrollToSelector(phone, '[data-testid="pending-group"]', 70)
    await phone.screenshot({ path: resolve(outputDir, '10-matching-mobile-pending.png') })
    console.log('saved 10-matching-mobile-pending.png')

    await phone.goto(urlFor('clarification'), { waitUntil: 'networkidle' })
    await phone.evaluate(() => document.fonts.ready)
    await disableSmoothScroll(phone)
    await scrollToSelector(phone, '[data-testid="pending-group"]', 70)
    await phone.screenshot({ path: resolve(outputDir, '13-clarification-mobile-proposed.png') })
    console.log('saved 13-clarification-mobile-proposed.png')

    await phone.goto(urlFor('matching'), { waitUntil: 'networkidle' })
    await phone.evaluate(() => document.fonts.ready)
    await phone.evaluate(() => window.scrollTo(0, 0))
    await phone.getByTestId('open-scenarios').click()
    await phone.waitForTimeout(350)
    await phone.screenshot({ path: resolve(outputDir, '11-demo-dock-mobile.png') })
    console.log('saved 11-demo-dock-mobile.png')
    await phone.getByTestId('demo-player').getByRole('button', { name: 'Все состояния' }).click()
    await phone.waitForTimeout(350)
    await phone.screenshot({ path: resolve(outputDir, '11-scenarios-dialog-mobile.png') })
    console.log('saved 11-scenarios-dialog-mobile.png')

    await phone.goto(urlFor('offer_ready'), { waitUntil: 'networkidle' })
    await phone.evaluate(() => document.fonts.ready)
    await disableSmoothScroll(phone)
    await phone.screenshot({ path: resolve(outputDir, '12-offer-ready-mobile-top.png') })
    console.log('saved 12-offer-ready-mobile-top.png')
    await mobile.close()
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
