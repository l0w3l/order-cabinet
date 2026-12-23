import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 },
  screen: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
})

const WIDTHS = [360, 390, 768] as const

test.describe('Мобильная вёрстка', () => {
  for (const width of WIDTHS) {
    test(`нет горизонтального переполнения на ширине ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })

      for (const url of ['/', '/?scenario=offer_ready', '/?scenario=received']) {
        await page.goto(url)
        await page.evaluate(() => document.fonts.ready)
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        )
        expect(overflow, `Горизонтальное переполнение на ${url} при ${width}px`).toBeLessThanOrEqual(0)
      }
    })
  }

  test('закреплённая панель показывает итог и скачивает счёт', async ({ page }) => {
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready)

    const bar = page.getByTestId('mobile-action-bar')
    await expect(bar).toBeVisible()
    await expect(bar.getByTestId('bar-total')).toContainText(/131\s786\s₽/)

    const link = bar.locator('[data-download-invoice]')
    await expect(link).toBeVisible()
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    expect(download.suggestedFilename()).toBe('invoice-demo.pdf')
    expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe('%PDF-')
  })

  test('ожидающая позиция читается и не выглядит бесплатной или ошибочной', async ({ page }) => {
    await page.goto('/')

    const pending = page.getByTestId('item-pending')
    await pending.scrollIntoViewIfNeeded()
    await expect(pending).toBeVisible()
    await expect(pending).toContainText('Ожидает подбора')
    await expect(pending).toContainText('Товар поставщика ещё не подобран')
    await expect(pending).toContainText('не рассчитана')
    await expect(pending).not.toContainText('0 ₽')

    // Карточка не выходит за пределы экрана
    const box = await pending.boundingBox()
    expect(box).not.toBeNull()
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390)
  })

  test('в активном сценарии кнопка действия видна до степпера, диалог оплаты открывается', async ({
    page,
  }) => {
    await page.goto('/?scenario=offer_ready')
    await page.evaluate(() => document.fonts.ready)

    const primary = page.getByTestId('primary-action')
    await expect(primary).toBeVisible()
    await expect(primary).toHaveText('Оплатить счёт')
    await expect(page.getByTestId('bar-primary-action')).toHaveText('Оплатить счёт')

    const bannerBox = await page.getByTestId('action-banner').boundingBox()
    const stepperBox = await page.locator('ol[aria-label="Этапы обработки заявки"]').boundingBox()
    expect((bannerBox?.y ?? 0) + (bannerBox?.height ?? 0)).toBeLessThanOrEqual(stepperBox?.y ?? 0)

    // Главная кнопка действия видна в первом экране и не прячется под закреплённой панелью
    const barBox = await page.getByTestId('mobile-action-bar').boundingBox()
    const primaryBox = await primary.boundingBox()
    expect((primaryBox?.y ?? 0) + (primaryBox?.height ?? 0)).toBeLessThanOrEqual(barBox?.y ?? 0)

    await primary.click()
    const dialog = page.getByTestId('pay-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading')).toHaveText('Оплата в прототипе не подключена')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    // В сценарии уточнения кнопка «Подтвердить вариант» тоже видна без прокрутки
    await page.goto('/?scenario=clarification')
    await page.evaluate(() => document.fonts.ready)
    const confirm = page.getByTestId('primary-action')
    await expect(confirm).toHaveText('Подтвердить вариант')
    await expect(page.getByTestId('bar-primary-action')).toHaveText('Подтвердить вариант')
    const confirmBox = await confirm.boundingBox()
    const clarifyBar = await page.getByTestId('mobile-action-bar').boundingBox()
    expect((confirmBox?.y ?? 0) + (confirmBox?.height ?? 0)).toBeLessThanOrEqual(clarifyBar?.y ?? 0)
    const clarifyOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(clarifyOverflow).toBeLessThanOrEqual(0)
  })

  test('панель сценариев открывается как нижний лист и переключает состояние', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('open-scenarios').click()
    await page.getByTestId('demo-player').getByRole('button', { name: 'Все состояния' }).click()
    const dialog = page.getByTestId('scenario-dialog')
    await expect(dialog).toBeVisible()

    await page.getByTestId('scenario-option-delivered').click()
    await expect(dialog).toBeHidden()
    await expect(page.getByTestId('status-title')).toHaveText('Заказ доставлен')
    await expect(page.getByTestId('order-total')).toContainText(/136\s766\s₽/)
    await expect(page).toHaveURL(/\?scenario=delivered$/)
  })

  test('dock не переполняет экран, скрывает action bar и содержит все шаги тура', async ({ page }) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/?scenario=offer_ready')
      await page.getByTestId('open-scenarios').click()

      const dock = page.getByTestId('demo-player')
      await expect(dock).toBeVisible()
      await expect(page.getByTestId('mobile-action-bar')).toHaveCount(0)
      await expect(dock.getByRole('button', { name: /^Шаг [1-7]:/ })).toHaveCount(7)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow, `Горизонтальное переполнение dock на ${width}px`).toBeLessThanOrEqual(0)
    }
  })
})
