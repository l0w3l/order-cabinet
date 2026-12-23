import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

/**
 * E2E полноценного стенда: Fastify-сервер отдаёт API, Swagger (/docs), CRM (/admin)
 * и собранный кабинет покупателя (/). Сервер запускается на отдельном порту с
 * временным DATA_DIR, поэтому тесты не зависят от статического preview.
 */

// Все тесты файла используют один общий стенд на порту 4174, поэтому запускаем их
// последовательно в одном воркере (иначе beforeAll каждого воркера поднимал бы свой сервер).
test.describe.configure({ mode: 'serial' })

const PORT = 4174
const BASE = `http://127.0.0.1:${PORT}`
const ADMIN = { username: 'admin', password: 'stand-e2e-secret' }
const AUTH_HEADER = `Basic ${Buffer.from(`${ADMIN.username}:${ADMIN.password}`).toString('base64')}`

let server: ChildProcess
let dataDir: string

async function waitForHealth(): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < 30_000) {
    try {
      const response = await fetch(`${BASE}/api/health`)
      if (response.ok) return
    } catch {
      // сервер ещё стартует
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 200))
  }
  throw new Error('Стенд не ответил на /api/health за 30 секунд')
}

async function resetViaApi(request: APIRequestContext): Promise<void> {
  const response = await request.post(`${BASE}/api/orders/853933/reset`, {
    headers: { Authorization: AUTH_HEADER },
  })
  expect(response.status()).toBe(200)
}

async function openAdmin(page: Page): Promise<void> {
  await page.goto(`${BASE}/admin/`)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Заявка № 853933')
  await expect(page.getByTestId('stage-select')).toBeVisible()
}

test.beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'order-stand-e2e-'))
  const tsxBin = resolve(process.cwd(), 'node_modules/.bin/tsx')
  server = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      ADMIN_USER: ADMIN.username,
      ADMIN_PASSWORD: ADMIN.password,
      LOG_LEVEL: 'error',
    },
    stdio: 'ignore',
  })
  await waitForHealth()
})

test.afterAll(async () => {
  server?.kill('SIGTERM')
  await rm(dataDir, { recursive: true, force: true })
})

test.beforeEach(async ({ request }) => {
  await resetViaApi(request)
})

test.describe('Стенд: API, Swagger и защита', () => {
  test('OpenAPI 3.1 и Swagger UI доступны, описывают все маршруты', async ({ page, request }) => {
    const specResponse = await request.get(`${BASE}/api/openapi.json`)
    expect(specResponse.status()).toBe(200)
    const spec = (await specResponse.json()) as {
      openapi: string
      paths: Record<string, Record<string, unknown>>
      components: { securitySchemes: Record<string, unknown> }
    }
    expect(spec.openapi).toMatch(/^3\.1/)
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/api/health',
        '/api/orders',
        '/api/orders/{number}',
        '/api/orders/{number}/reset',
        '/api/orders/{number}/invoice',
        '/api/orders/{number}/history',
        '/api/orders/{number}/items',
        '/api/orders/{number}/items/{itemId}',
      ]),
    )
    expect(spec.components.securitySchemes.basicAuth).toBeDefined()

    await page.goto(`${BASE}/docs`)
    await expect(page).toHaveTitle(/Swagger UI/)
    await expect(page.getByText('Order Cabinet API — заявка № 853933').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Authorize' })).toBeVisible()
  })

  test('изменяющие запросы и CRM закрыты Basic Auth, публичное чтение открыто', async ({ request }) => {
    const health = await request.get(`${BASE}/api/health`)
    expect(health.status()).toBe(200)

    const order = await request.get(`${BASE}/api/orders/853933`)
    expect(order.status()).toBe(200)
    const orderBody = (await order.json()) as { summary: { totalKopecks: number } }
    expect(orderBody.summary.totalKopecks).toBe(13178600)

    const adminPage = await request.get(`${BASE}/admin/`, { headers: { Accept: 'text/html' } })
    expect(adminPage.status()).toBe(401)
    expect(adminPage.headers()['www-authenticate']).toContain('Basic')

    const writeWithoutAuth = await request.patch(`${BASE}/api/orders/853933`, {
      data: { payer: { email: 'hacker@example.com' } },
    })
    expect(writeWithoutAuth.status()).toBe(401)
  })
})

test.describe('Стенд: CRM (форма и JSON) → кабинет покупателя', () => {
  test.use({ httpCredentials: ADMIN })

  test('форма: подбор позиции 10, смена этапа и реквизитов сохраняются и видны в кабинете', async ({
    page,
    browser,
  }) => {
    await openAdmin(page)

    // Исходно изменений нет — кнопка сохранения неактивна
    await expect(page.locator('#dirty-flag')).toBeHidden()
    await expect(page.getByTestId('save-button')).toBeDisabled()
    await expect(page.getByTestId('draft-total')).toHaveText('131 786,00 ₽')

    // Меняем статус позиции 10 на «Подобрано» — карточка перестраивается под поля предложения
    const tenthCard = page.locator('.item-card[data-item-id="10"]')
    await tenthCard.locator('select[data-field="status"]').selectOption('matched')
    const tenthMatched = page.locator('.item-card[data-item-id="10"]')
    await tenthMatched.locator('input[data-field="supplierName"]').fill('Тройник ПВХ для наружной канализации DN160/110, 45°')
    await tenthMatched.locator('input[data-field="supplierSku"]').fill('DEMO-010')
    await tenthMatched.locator('input[data-field="unitPrice"]').fill('1245.00')
    await tenthMatched.locator('input[data-field="shippingEta"]').fill('5-7 рабочих дней после оплаты')
    await tenthMatched.locator('input[data-field="unitPrice"]').blur()

    // Черновик сразу пересчитал итог: 131 786 + 4 × 1 245 = 136 766 ₽
    await expect(page.getByTestId('draft-total')).toHaveText('136 766,00 ₽')
    await expect(page.getByTestId('summary-matched')).toHaveText('10')

    // Переводим заявку в «Ждём вашего решения» — оплата определяется этапом,
    // а фокус остаётся на селекте после перерисовки формы
    await page.getByTestId('stage-select').focus()
    await page.getByTestId('stage-select').selectOption('awaiting_decision')
    await expect(page.getByTestId('payment-derived')).toHaveText('Ожидает оплаты')
    await expect(page.getByTestId('stage-select')).toBeFocused()
    await page.getByTestId('payer-name').fill('ООО «Ромашка»')
    await expect(page.locator('#dirty-flag')).toBeVisible()

    await page.getByTestId('save-button').click()
    await expect(page.locator('#toast')).toContainText(/Сохранено из формы · версия \d+/)
    await expect(page.locator('#topbar h1')).toBeFocused()
    await expect(page.getByTestId('topbar-stage')).toHaveText('Ждём вашего решения')
    await expect(page.getByTestId('topbar-payment')).toHaveText('Ожидает оплаты')
    await expect(page.locator('#dirty-flag')).toBeHidden()
    await expect(page.getByTestId('history-list')).toContainText('Сохранение из формы CRM')

    // API подтверждает сохранение
    const apiOrder = await page.request.get(`${BASE}/api/orders/853933`)
    const apiBody = (await apiOrder.json()) as {
      order: { stage: string; payer: { name: string } }
      summary: { totalKopecks: number; matchedCount: number; pendingCount: number }
      status: { effectiveScenario: string }
    }
    expect(apiBody.order.stage).toBe('awaiting_decision')
    expect(apiBody.order.payer.name).toBe('ООО «Ромашка»')
    expect(apiBody.summary).toMatchObject({ totalKopecks: 13676600, matchedCount: 10, pendingCount: 0 })
    expect(apiBody.status.effectiveScenario).toBe('offer_ready')

    // Кабинет покупателя (отдельный контекст без пароля CRM) показывает живые данные
    const buyerContext = await browser.newContext()
    const buyer = await buyerContext.newPage()
    await buyer.goto(`${BASE}/`)
    await expect(buyer.locator('#top')).toHaveAttribute('data-live', 'true')
    await expect(buyer.getByTestId('status-title')).toHaveText('Ждём вашего решения')
    await expect(buyer.getByTestId('order-total')).toContainText(/136\s766\s₽/)
    await expect(buyer.getByTestId('payer-name')).toHaveText('ООО «Ромашка»')
    await expect(buyer.getByTestId('item-matched')).toHaveCount(10)
    await expect(buyer.getByTestId('item-pending')).toHaveCount(0)
    await buyerContext.close()
  })

  test('отмена несохранённых правок и конфликт версий в CRM', async ({ page, request }) => {
    await openAdmin(page)

    // Отмена черновика возвращает данные сервера
    await page.getByTestId('payer-name').fill('ООО «Черновик»')
    await expect(page.locator('#dirty-flag')).toBeVisible()
    await page.getByTestId('discard-button').click()
    await expect(page.getByTestId('payer-name')).toHaveValue('ООО Учебный покупатель')
    await expect(page.locator('#dirty-flag')).toBeHidden()
    await expect(page.locator('#toast')).toContainText('Несохранённые изменения отменены')
    await expect(page.locator('#topbar h1')).toBeFocused()

    // Пока CRM редактирует форму, заявку меняют снаружи (другая вкладка/API)
    await page.getByTestId('payer-name').fill('ООО «Черновик»')
    const external = await request.patch(`${BASE}/api/orders/853933`, {
      headers: { Authorization: AUTH_HEADER },
      data: { payer: { name: 'ООО «Сервер»' } },
    })
    expect(external.status()).toBe(200)

    await page.getByTestId('save-button').click()
    const errorPanel = page.locator('#error-panel')
    await expect(errorPanel).toContainText('уже изменена')
    await expect(errorPanel).toContainText('Актуальная версия')
    await expect(page.getByTestId('reload-server')).toBeVisible()
    // Черновик не перезаписан чужой версией
    await expect(page.getByTestId('payer-name')).toHaveValue('ООО «Черновик»')

    await page.getByTestId('reload-server').click()
    await expect(page.getByTestId('payer-name')).toHaveValue('ООО «Сервер»')
    await expect(page.locator('#toast')).toContainText('Загружена актуальная версия')
    await expect(page.locator('#dirty-flag')).toBeHidden()
  })

  test('JSON-редактор: валидация сервера, применение и переключение на форму', async ({ page, browser }) => {
    await openAdmin(page)
    await page.getByRole('tab', { name: 'JSON' }).click()
    const editor = page.locator('#json-editor')
    await expect(editor).toBeVisible()

    const original = JSON.parse(await editor.inputValue()) as Record<string, unknown>
    expect(original.stage).toBe('matching')
    expect((original.items as unknown[]).length).toBe(10)

    // 1. Синтаксическая ошибка ловится сразу
    await editor.fill('{ "number": ')
    await page.locator('#json-apply').click()
    await expect(page.locator('#error-panel')).toContainText('Синтаксическая ошибка')

    // 2. Нарушение бизнес-правила: awaiting_decision с неподобранной позицией → 422 с путём stage
    const invalid = structuredClone(original) as {
      stage: string
      paymentState: string
      items: Array<Record<string, unknown>>
    }
    invalid.stage = 'awaiting_decision'
    invalid.paymentState = 'awaiting_payment'
    await editor.fill(JSON.stringify(invalid, null, 2))
    await page.locator('#json-apply').click()
    const errorPanel = page.locator('#error-panel')
    await expect(errorPanel).toBeVisible()
    await expect(errorPanel).toContainText('stage')
    await expect(errorPanel).toContainText('все позиции подобраны')
    await expect(page.getByTestId('topbar-stage')).toHaveText('Подбираем товары')

    // 3. Валидная правка через JSON: меняем реквизиты, сервер нормализует и сохраняет
    const valid = structuredClone(original) as {
      payer: { name: string }
      items: Array<Record<string, unknown>>
    }
    valid.payer.name = 'ООО «Вектор»'
    // Намеренно портим вычисляемую сумму — сервер обязан пересчитать её сам
    valid.items[0]!.lineTotalKopecks = 1
    await editor.fill(JSON.stringify(valid))
    await page.locator('#json-apply').click()
    await expect(page.locator('#toast')).toContainText(/JSON применён · версия \d+/)
    await expect(errorPanel).toBeHidden()

    // После применения редактор синхронизирован с нормализованным документом сервера
    const applied = JSON.parse(await editor.inputValue()) as {
      payer: { name: string }
      items: Array<{ id: number; lineTotalKopecks: number }>
    }
    expect(applied.payer.name).toBe('ООО «Вектор»')
    expect(applied.items[0]?.lineTotalKopecks).toBe(1630400)

    // «Форматировать» разворачивает минифицированный JSON
    await editor.fill(JSON.stringify(applied))
    await page.locator('#json-format').click()
    expect((await editor.inputValue()).split('\n').length).toBeGreaterThan(20)

    // 4. Неприменённые правки JSON теряются при переходе на форму только после подтверждения
    await editor.fill('{ "broken": true ')
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByRole('tab', { name: 'Форма' }).click()
    await expect(page.getByTestId('payer-name')).toHaveValue('ООО «Вектор»')

    // История: последнее изменение — из JSON-редактора
    await expect(page.getByTestId('history-list')).toContainText('Сохранение из JSON-редактора')

    // Кабинет покупателя видит обновлённое название плательщика
    const buyerContext = await browser.newContext()
    const buyer = await buyerContext.newPage()
    await buyer.goto(`${BASE}/`)
    await expect(buyer.locator('#top')).toHaveAttribute('data-live', 'true')
    await expect(buyer.getByTestId('payer-name')).toHaveText('ООО «Вектор»')
    await expect(buyer.getByTestId('order-total')).toContainText(/131\s786\s₽/)
    await buyerContext.close()
  })

  test('сброс к демо-данным и добавление/удаление позиции в форме', async ({ page, browser }) => {
    await openAdmin(page)

    // Добавляем позицию: она pending, итог не меняется
    await page.getByTestId('add-item').click()
    const cards = page.getByTestId('item-card')
    await expect(cards).toHaveCount(11)
    const lastCard = cards.last()
    await expect(lastCard.locator('.pos')).toHaveText('№ 11')

    // Удаление из черновика спрашивает подтверждение: отмена сохраняет позицию
    page.once('dialog', (dialog) => void dialog.dismiss())
    await lastCard.getByTestId('delete-item').click()
    await expect(page.getByTestId('item-card')).toHaveCount(11)
    page.once('dialog', (dialog) => void dialog.accept())
    await lastCard.getByTestId('delete-item').click()
    await expect(page.getByTestId('item-card')).toHaveCount(10)

    // Добавляем заново и заполняем
    await page.getByTestId('add-item').click()
    await expect(page.getByTestId('item-card')).toHaveCount(11)
    const newCard = page.getByTestId('item-card').last()
    await expect(newCard.locator('.pos')).toHaveText('№ 11')
    await newCard.locator('input[data-field="clientName"]').fill('Хомут нейлоновый 200 мм')
    await expect(page.getByTestId('draft-total')).toHaveText('131 786,00 ₽')

    // Меняем реквизиты и сохраняем
    await page.getByTestId('payer-name').fill('ООО «Черновик»')
    await page.getByTestId('save-button').click()
    await expect(page.locator('#toast')).toContainText(/Сохранено из формы · версия \d+/)

    const buyerContext = await browser.newContext()
    const buyer = await buyerContext.newPage()
    await buyer.goto(`${BASE}/`)
    await expect(buyer.getByTestId('payer-name')).toHaveText('ООО «Черновик»')
    await expect(buyer.getByTestId('item-pending')).toHaveCount(2)
    await buyerContext.close()

    // Сброс к демо-данным
    page.once('dialog', (dialog) => void dialog.accept())
    await page.getByTestId('reset-button').click()
    await expect(page.locator('#toast')).toContainText('Заявка сброшена к демо-данным')
    await expect(page.getByTestId('payer-name')).toHaveValue('ООО Учебный покупатель')
    await expect(page.getByTestId('item-card')).toHaveCount(10)
    await expect(page.getByTestId('draft-total')).toHaveText('131 786,00 ₽')
    await expect(page.getByTestId('history-list')).toContainText('Сброс к демо-данным')

    // После сброса кабинет снова показывает базовые данные
    const buyerAfter = await browser.newContext()
    const buyerPage = await buyerAfter.newPage()
    await buyerPage.goto(`${BASE}/`)
    await expect(buyerPage.locator('#top')).toHaveAttribute('data-live', 'true')
    await expect(buyerPage.getByTestId('status-title')).toHaveText('Подбираем товары')
    await expect(buyerPage.getByTestId('order-total')).toContainText(/131\s786\s₽/)
    await expect(buyerPage.getByTestId('payer-name')).toHaveText('ООО Учебный покупатель')
    await buyerAfter.close()
  })
})

test.describe('Стенд: устойчивость и доступность CRM', () => {
  test.use({ httpCredentials: ADMIN })

  test('CRM (форма и JSON) не имеет серьёзных нарушений WCAG A/AA', async ({ page }) => {
    await openAdmin(page)
    for (const tab of ['Форма', 'JSON'] as const) {
      await page.getByRole('tab', { name: tab }).click()
      await expect(page.locator(tab === 'Форма' ? '#order-form' : '#json-editor')).toBeVisible()
      await page.waitForTimeout(150)
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const serious = results.violations.filter((violation) =>
        ['serious', 'critical'].includes(violation.impact ?? ''),
      )
      expect(serious, `axe (${tab}): ${serious.map((item) => item.id).join(', ')}`).toEqual([])
    }
  })

  test('если API недоступен, кабинет честно предупреждает и восстанавливается по «Повторить»', async ({
    page,
    context,
  }) => {
    await context.route('**/api/orders/853933', (route) => route.abort())
    await page.goto(`${BASE}/`)
    await expect(page.getByTestId('api-notice')).toContainText('Не удалось загрузить заявку из API')
    await expect(page.locator('#top')).toHaveAttribute('data-live', 'false')

    await context.unroute('**/api/orders/853933')
    await page.getByRole('button', { name: 'Повторить' }).click()
    await expect(page.locator('#top')).toHaveAttribute('data-live', 'true')
    await expect(page.getByTestId('api-notice')).toHaveCount(0)
    await expect(page.getByTestId('live-badge')).toBeVisible()
    await expect(page.getByTestId('order-total')).toContainText(/131\s786\s₽/)
  })
})
