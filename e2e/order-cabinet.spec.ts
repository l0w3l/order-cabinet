import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const RUB = /131\s786\s₽/
const RUB_FULL = /136\s766\s₽/

test.describe('Базовый сценарий (данные order.json)', () => {
  test('показывает заявку, статус, итог 131 786 ₽, 9 подобранных и 1 ожидающую позицию', async ({
    page,
  }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Заявка №\s*853933/)
    await expect(page.getByTestId('status-title')).toHaveText('Подбираем товары')
    await expect(page.getByTestId('order-total')).toContainText(RUB)
    await expect(page.getByTestId('total-badge')).toHaveText('Предварительный')
    await expect(page.getByTestId('items-summary')).toContainText('10 позиций · 9 подобрано · 1 ожидает подбора')

    await expect(page.getByTestId('item-matched')).toHaveCount(9)
    await expect(page.getByTestId('item-pending')).toHaveCount(1)

    const first = page.getByTestId('item-matched').first()
    await expect(first).toContainText('Труба НПВХ для наружной канализации SN4 Ду110, 3 м')
    await expect(first).toContainText('Предложение поставщика')
    await expect(first).toContainText('Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм')
    await expect(first).toContainText('Арт. DEMO-001')
    await expect(first).toContainText(/2\s038\s₽/)
    await expect(first).toContainText(/16\s304\s₽/)
    await expect(first).toContainText('2–3 рабочих дня после оплаты')

    const pending = page.getByTestId('item-pending')
    await expect(pending).toContainText('Ожидает подбора')
    await expect(pending).toContainText('Тройник DN160/110 45°')
    await expect(pending).toContainText('Товар поставщика ещё не подобран')
    await expect(pending).toContainText('не рассчитана')
    await expect(pending).not.toContainText('0 ₽')
    await expect(pending).not.toContainText('Бесплатно')

    await expect(page.getByTestId('payment-status')).toHaveText('Не оплачен')
    await expect(page.getByTestId('action-banner')).toHaveAttribute('data-action-required', 'false')
    await expect(page.getByTestId('attention-chip')).toHaveCount(0)

    await expect(page.getByTestId('payer-name')).toHaveText('ООО Учебный покупатель')
    await expect(page.getByText('0000000000').first()).toBeVisible()
    await expect(page.getByText('Вымышленные учебные реквизиты. Не для реальных платежей.')).toBeVisible()
    await expect(page.getByText('Учебный счёт. Не для реальных платежей.')).toBeVisible()
  })

  test('скачивает приложенный PDF-счёт: файл существует и является PDF', async ({ page }) => {
    await page.goto('/')

    const link = page.locator('[data-download-invoice]').first()
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('download', 'invoice-demo.pdf')
    await expect(link).toHaveAttribute('href', /invoices\/invoice-demo\.pdf$/)

    const response = await page.request.get((await link.getAttribute('href')) ?? '')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('application/pdf')

    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    expect(download.suggestedFilename()).toBe('invoice-demo.pdf')
    const bytes = readFileSync(await download.path())
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(50_000)
  })

  test('неизвестный сценарий в адресе откатывается к базовому', async ({ page }) => {
    await page.goto('/?scenario=does-not-exist')
    await expect(page.getByTestId('status-title')).toHaveText('Подбираем товары')
    await expect(page.getByTestId('order-total')).toContainText(RUB)
  })
})

test.describe('Все состояния обработки', () => {
  const cases = [
    { id: 'received', title: 'Заявка получена', total: null, payment: 'Счёт не выставлен' },
    { id: 'matching', title: 'Подбираем товары', total: RUB, payment: 'Не оплачен' },
    { id: 'clarification', title: 'Нужно ваше уточнение', total: RUB, payment: 'Не оплачен' },
    { id: 'offer_ready', title: 'Ждём вашего решения', total: RUB_FULL, payment: 'Ожидает оплаты' },
    { id: 'paid', title: 'Собираем заказ', total: RUB_FULL, payment: 'Оплачен' },
    { id: 'shipped', title: 'Заказ в пути', total: RUB_FULL, payment: 'Оплачен' },
    { id: 'delivered', title: 'Заказ доставлен', total: RUB_FULL, payment: 'Оплачен' },
  ] as const

  for (const item of cases) {
    test(`${item.id}: статус «${item.title}»`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(String(error)))
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })

      await page.goto(item.id === 'matching' ? '/' : `/?scenario=${item.id}`)

      await expect(page.getByTestId('status-title')).toHaveText(item.title)
      if (item.total) {
        await expect(page.getByTestId('order-total')).toContainText(item.total)
      } else {
        await expect(page.getByTestId('order-total')).toHaveText('Пока не рассчитан')
      }
      await expect(page.getByTestId('payment-status')).toHaveText(item.payment)
      expect(errors).toEqual([])
    })
  }

  test('offer_ready: 10 позиций, итог 136 766 ₽, счёт окончательный', async ({ page }) => {
    await page.goto('/?scenario=offer_ready')

    await expect(page.getByTestId('item-matched')).toHaveCount(10)
    await expect(page.getByTestId('item-pending')).toHaveCount(0)
    await expect(page.getByTestId('total-badge')).toHaveText('Окончательный')
    await expect(page.getByTestId('attention-chip')).toBeVisible()
    await expect(page.getByTestId('action-banner')).toHaveAttribute('data-action-required', 'true')
    await expect(page.getByTestId('action-banner')).toContainText(/136\s766\s₽/)

    const tenth = page.locator('[data-testid="item-matched"][data-item-id="10"]')
    await expect(tenth).toContainText('Тройник ПВХ для наружной канализации DN160/110, 45°')
    await expect(tenth).toContainText('Арт. DEMO-010')
    await expect(tenth).toContainText(/4\s980\s₽/)
  })

  test('received: нет счёта, итога и ссылок на скачивание', async ({ page }) => {
    await page.goto('/?scenario=received')

    await expect(page.getByTestId('item-pending')).toHaveCount(10)
    await expect(page.getByTestId('item-matched')).toHaveCount(0)
    await expect(page.locator('[data-download-invoice]')).toHaveCount(0)
    await expect(page.getByTestId('mobile-action-bar')).toHaveCount(0)
    await expect(page.getByTestId('invoice-card')).toContainText('Счёт ещё не сформирован')
    await expect(page.getByTestId('items-summary')).toHaveText('10 позиций ожидают подбора')
  })
})

test.describe('Демо-сценарии и действия покупателя', () => {
  test('переключатель сценариев меняет состояние и сохраняет его в адресе', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('open-scenarios').click()
    await expect(page.getByTestId('scenario-dialog')).toBeVisible()

    await page.getByTestId('scenario-option-offer_ready').click()
    await expect(page.getByTestId('scenario-dialog')).toBeHidden()
    await expect(page).toHaveURL(/\?scenario=offer_ready$/)
    await expect(page.getByTestId('status-title')).toHaveText('Ждём вашего решения')
    await expect(page.getByTestId('order-total')).toContainText(RUB_FULL)
    await expect(page.getByTestId('item-matched')).toHaveCount(10)

    // Прямая ссылка переживает перезагрузку страницы
    await page.reload()
    await expect(page.getByTestId('status-title')).toHaveText('Ждём вашего решения')
    await expect(page.getByTestId('order-total')).toContainText(RUB_FULL)

    // Возврат к базовому сценарию убирает параметр из адреса
    await page.getByTestId('open-scenarios').click()
    await page.getByTestId('scenario-option-matching').click()
    await expect(page).not.toHaveURL(/scenario=/)
    await expect(page.getByTestId('status-title')).toHaveText('Подбираем товары')
    await expect(page.getByTestId('order-total')).toContainText(RUB)
  })

  test('диалог сценариев закрывается по Esc и не меняет состояние', async ({ page }) => {
    await page.goto('/')

    await page.getByTestId('open-scenarios').click()
    await expect(page.getByTestId('scenario-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('scenario-dialog')).toBeHidden()
    await expect(page.getByTestId('status-title')).toHaveText('Подбираем товары')
    await expect(page).not.toHaveURL(/scenario=/)
  })

  test('оплата: диалог прототипа и переход в «Собираем заказ» с оплаченным PDF', async ({ page }) => {
    await page.goto('/?scenario=offer_ready')

    await page.getByTestId('primary-action').click()
    const dialog = page.getByTestId('pay-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('heading')).toHaveText('Оплата в прототипе не подключена')
    await expect(dialog).toContainText('приём платежей и банковские реквизиты не подключены')

    await dialog.getByTestId('confirm-demo-payment').click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\?scenario=paid$/)
    await expect(page.getByTestId('status-title')).toHaveText('Собираем заказ')
    await expect(page.getByTestId('payment-status')).toHaveText('Оплачен')
    await expect(page.getByTestId('toast')).toContainText('Реальный платёж не проводился')

    const link = page.locator('[data-download-invoice]').first()
    await expect(link).toHaveAttribute('download', 'invoice-demo-853933-paid.pdf')
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    expect(download.suggestedFilename()).toBe('invoice-demo-853933-paid.pdf')
    const bytes = readFileSync(await download.path())
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(50_000)
  })

  test('уточнение: вопрос менеджеру и подтверждение варианта', async ({ page }) => {
    await page.goto('/?scenario=clarification')

    await expect(page.getByTestId('status-title')).toHaveText('Нужно ваше уточнение')
    await expect(page.getByTestId('primary-action')).toHaveText('Подтвердить вариант')
    await expect(page.getByTestId('order-total')).toContainText(RUB)

    await page.getByTestId('secondary-action').click()
    const managerDialog = page.getByTestId('manager-dialog')
    await expect(managerDialog).toBeVisible()
    await expect(managerDialog.getByRole('heading')).toHaveText('Написать менеджеру')
    await managerDialog.getByTestId('close-manager-dialog').click()
    await expect(managerDialog).toBeHidden()

    await page.getByTestId('primary-action').click()
    await expect(page.getByTestId('status-title')).toHaveText('Ждём вашего решения')
    await expect(page.getByTestId('order-total')).toContainText(RUB_FULL)
    await expect(page.getByTestId('payment-status')).toHaveText('Ожидает оплаты')
    await expect(page.getByTestId('toast')).toBeVisible()
    await expect(page).toHaveURL(/\?scenario=offer_ready$/)

    // В этом сценарии доступен уже сгенерированный счёт на 10 позиций
    const link = page.locator('[data-download-invoice]').first()
    await expect(link).toHaveAttribute('download', 'invoice-demo-853933-unpaid.pdf')
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
    expect(download.suggestedFilename()).toBe('invoice-demo-853933-unpaid.pdf')
    expect(readFileSync(await download.path()).subarray(0, 5).toString()).toBe('%PDF-')
  })
})

test.describe('Доступность (axe)', () => {
  test('нет серьёзных и критичных нарушений WCAG A/AA на базовом и активном сценариях', async ({
    page,
  }) => {
    for (const url of ['/', '/?scenario=offer_ready', '/?scenario=received']) {
      await page.goto(url)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const serious = results.violations.filter(
        (violation) => violation.impact === 'serious' || violation.impact === 'critical',
      )
      expect(
        serious.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          help: violation.help,
          nodes: violation.nodes.map((node) => node.target.join(' ')),
        })),
        `Нарушения на ${url}`,
      ).toEqual([])
    }
  })

  test('открытый диалог сценариев также проходит проверку доступности', async ({ page }) => {
    await page.goto('/?scenario=offer_ready')
    await page.getByTestId('open-scenarios').click()
    const dialog = page.getByTestId('scenario-dialog')
    await expect(dialog).toBeVisible()
    // Ждём завершения короткой анимации открытия, чтобы axe оценивал финальные цвета
    await page.waitForTimeout(350)

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    const serious = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    )
    expect(
      serious.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((n) => n.target.join(' ')) })),
    ).toEqual([])
  })
})
