// @vitest-environment node
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildApp } from './app'
import type { OrderDocument, OrderResponse, OrderItem } from './domain'

const root = process.cwd()
const ADMIN_USER = 'admin'
const ADMIN_PASSWORD = 'test-secret'
const AUTH = `Basic ${Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString('base64')}`

let app: FastifyInstance
let workDir: string

interface ErrorBody {
  error: { code: string; message: string; details?: Array<{ path: string; message: string }> }
}

async function createApp(): Promise<FastifyInstance> {
  workDir = await mkdtemp(join(tmpdir(), 'order-cabinet-api-'))
  const distDir = join(workDir, 'dist')
  const adminDir = join(workDir, 'admin')
  const dataDir = join(workDir, 'data')
  await mkdir(distDir, { recursive: true })
  await mkdir(adminDir, { recursive: true })
  await writeFile(
    join(distDir, 'index.html'),
    '<!doctype html><html><head><title>buyer</title></head><body><h1>buyer cabinet</h1></body></html>',
  )
  await writeFile(join(adminDir, 'index.html'), '<!doctype html><title>crm</title><h1>admin crm</h1>')

  return buildApp({
    dataDir,
    distDir,
    adminDir,
    seedPath: resolve(root, 'src/data/order.json'),
    adminUser: ADMIN_USER,
    adminPassword: ADMIN_PASSWORD,
  })
}

async function getOrder(): Promise<OrderResponse> {
  const response = await app.inject({ method: 'GET', url: '/api/orders/853933' })
  expect(response.statusCode).toBe(200)
  return response.json() as OrderResponse
}

async function resetOrder(): Promise<OrderResponse> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/orders/853933/reset',
    headers: { authorization: AUTH },
  })
  expect(response.statusCode).toBe(200)
  return response.json() as OrderResponse
}

beforeAll(async () => {
  app = await createApp()
  await app.ready()
})

afterAll(async () => {
  await app.close()
  await rm(workDir, { recursive: true, force: true })
})

beforeEach(async () => {
  await resetOrder()
})

describe('Система и публичное чтение', () => {
  it('GET /api/health — сервис жив', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ status: 'ok', service: 'order-cabinet-api' })
  })

  it('GET /api/orders — список заявок с итогом и этапом', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/orders' })
    expect(response.statusCode).toBe(200)
    const body = response.json() as { items: Array<Record<string, unknown>> }
    expect(body.items).toHaveLength(1)
    expect(body.items[0]).toMatchObject({
      number: '853933',
      stage: 'matching',
      effectiveScenario: 'matching',
      itemsCount: 10,
      matchedCount: 9,
      pendingCount: 1,
      proposedCount: 0,
      totalKopecks: 13178600,
      totalFinal: false,
    })
  })

  it('GET /api/orders/853933 — базовые данные order.json и производные блоки', async () => {
    const body = await getOrder()

    expect(body.order.number).toBe('853933')
    expect(body.order.stage).toBe('matching')
    expect(body.order.paymentState).toBe('preliminary_unpaid')
    expect(body.order.items).toHaveLength(10)
    expect(body.order.items.every((item) => item.lineTotalKopecks !== null || item.status === 'pending')).toBe(true)

    expect(body.summary).toEqual({
      itemsCount: 10,
      matchedCount: 9,
      pendingCount: 1,
      proposedCount: 0,
      totalKopecks: 13178600,
      totalFinal: false,
    })
    expect(body.status).toMatchObject({
      stage: 'matching',
      stageLabel: 'Подбираем товары',
      paymentState: 'preliminary_unpaid',
      paymentLabel: 'Не оплачен',
      effectiveScenario: 'matching',
    })
    expect(body.invoice).toMatchObject({
      kind: 'preliminary',
      number: 'DEMO-853933',
      fileUrl: 'invoices/invoice-demo.pdf',
      fileName: 'invoice-demo.pdf',
      staticFile: true,
    })
    expect(body.links.self).toBe('/api/orders/853933')
    expect(body.meta.version).toBeGreaterThanOrEqual(1)

    // lineTotalKopecks пересчитан сервером для всех подобранных позиций
    const first = body.order.items[0]!
    expect(first.lineTotalKopecks).toBe(first.unitPriceKopecks! * first.quantity)
    const pending = body.order.items.find((item) => item.id === 10)!
    expect(pending).toMatchObject({
      status: 'pending',
      supplierName: null,
      supplierSku: null,
      unitPriceKopecks: null,
      lineTotalKopecks: null,
      shippingEta: null,
    })
  })

  it('неизвестная заявка — 404 в едином формате ошибки', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/orders/999999' })
    expect(response.statusCode).toBe(404)
    const body = response.json() as ErrorBody
    expect(body.error.code).toBe('ORDER_NOT_FOUND')
    expect(body.error.message).toContain('999999')
  })

  it('неизвестный маршрут /api — 404 JSON; статика кабинета отдаётся', async () => {
    const api404 = await app.inject({ method: 'GET', url: '/api/unknown' })
    expect(api404.statusCode).toBe(404)
    expect((api404.json() as ErrorBody).error.code).toBe('NOT_FOUND')

    const buyer = await app.inject({ method: 'GET', url: '/' })
    expect(buyer.statusCode).toBe(200)
    expect(buyer.body).toContain('buyer cabinet')
    expect(buyer.body).toContain("window.__ORDER_API_BASE__='api';")
    expect(buyer.headers['cache-control']).toBe('no-store')
    expect(buyer.headers['content-security-policy']).toContain("default-src 'self'")
    expect(buyer.headers['content-security-policy']).toContain("object-src 'none'")
    expect(buyer.headers['content-security-policy']).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/)

    const directIndex = await app.inject({ method: 'GET', url: '/index.html' })
    expect(directIndex.statusCode).toBe(200)
    expect(directIndex.headers['cache-control']).toBe('no-store')
    expect(directIndex.headers['content-security-policy']).toContain("default-src 'self'")
  })
})

describe('Аутентификация изменяющих маршрутов', () => {
  it('без Authorization изменяющие запросы возвращают 401 и WWW-Authenticate', async () => {
    const order = (await getOrder()).order
    const cases = [
      { method: 'PUT' as const, url: '/api/orders/853933', payload: order },
      { method: 'PATCH' as const, url: '/api/orders/853933', payload: { stage: 'matching' } },
      { method: 'POST' as const, url: '/api/orders/853933/reset', payload: {} },
      { method: 'DELETE' as const, url: '/api/orders/853933/items/10' },
    ]

    for (const request of cases) {
      const response = await app.inject(request)
      expect(response.statusCode, `${request.method} ${request.url}`).toBe(401)
      expect(response.headers['www-authenticate']).toContain('Basic realm=')
      expect((response.json() as ErrorBody).error.code).toBe('UNAUTHORIZED')
    }

    const wrong = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933',
      headers: { authorization: `Basic ${Buffer.from('admin:wrong').toString('base64')}` },
      payload: { stage: 'matching' },
    })
    expect(wrong.statusCode).toBe(401)
  })

  it('админка /admin защищена Basic Auth: браузеру HTML, API-клиенту JSON', async () => {
    const browser = await app.inject({ method: 'GET', url: '/admin/', headers: { accept: 'text/html' } })
    expect(browser.statusCode).toBe(401)
    expect(browser.headers['www-authenticate']).toContain('Order Cabinet CRM')
    expect(browser.body).toContain('Нужен вход в CRM')

    const client = await app.inject({ method: 'GET', url: '/admin/', headers: { accept: 'application/json' } })
    expect(client.statusCode).toBe(401)
    expect((client.json() as ErrorBody).error.code).toBe('UNAUTHORIZED')

    const authorized = await app.inject({
      method: 'GET',
      url: '/admin/',
      headers: { authorization: AUTH, accept: 'text/html' },
    })
    expect(authorized.statusCode).toBe(200)
    expect(authorized.body).toContain('admin crm')

    const redirect = await app.inject({ method: 'GET', url: '/admin', headers: { authorization: AUTH } })
    expect(redirect.statusCode).toBe(302)
    expect(redirect.headers.location).toBe('/admin/')
  })
})

describe('PUT /api/orders/{number} — полная замена (JSON-редактор)', () => {
  it('подбор позиции 10, переход к решению и пересчёт итога до 136 766 ₽', async () => {
    const before = await getOrder()
    const next: OrderDocument = structuredClone(before.order)

    next.payer.name = 'ООО «Новый покупатель»'
    next.stage = 'awaiting_decision'
    next.paymentState = 'awaiting_payment'
    const tenth = next.items.find((item) => item.id === 10)!
    tenth.status = 'matched'
    tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 124500
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    // lineTotalKopecks намеренно передан неверно — сервер обязан пересчитать
    tenth.lineTotalKopecks = 1

    const response = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: next,
    })
    expect(response.statusCode).toBe(200)
    const updated = response.json() as OrderResponse

    expect(updated.summary).toMatchObject({
      matchedCount: 10,
      pendingCount: 0,
      totalKopecks: 13676600,
      totalFinal: true,
    })
    expect(updated.order.items.find((item) => item.id === 10)?.lineTotalKopecks).toBe(498000)
    expect(updated.status).toMatchObject({
      stage: 'awaiting_decision',
      paymentState: 'awaiting_payment',
      effectiveScenario: 'offer_ready',
    })
    expect(updated.invoice).toMatchObject({
      kind: 'final',
      fileUrl: 'invoices/invoice-demo-853933-unpaid.pdf',
      paymentLabel: 'Ожидает оплаты',
    })
    expect(updated.meta.version).toBe(before.meta.version + 1)
    expect(updated.order.payer.name).toBe('ООО «Новый покупатель»')

    const history = (await app.inject({ method: 'GET', url: '/api/orders/853933/history' })).json() as {
      items: Array<{ version: number; source: string; changed: string[]; action: string }>
    }
    const latest = history.items[0]!
    expect(latest.version).toBe(updated.meta.version)
    expect(latest.source).toBe('json')
    expect(latest.changed).toEqual(
      expect.arrayContaining(['stage', 'paymentState', 'payer.name']),
    )
    expect(latest.changed.some((path) => path.startsWith('items[id=10]'))).toBe(true)

    // Повторная отправка того же документа не создаёт новую версию
    const repeat = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: updated.order,
    })
    expect(repeat.statusCode).toBe(200)
    expect((repeat.json() as OrderResponse).meta.version).toBe(updated.meta.version)
  })

  it('422: нельзя перевести в «Ждём вашего решения», пока есть неподобранные позиции', async () => {
    const before = await getOrder()
    const next: OrderDocument = structuredClone(before.order)
    next.stage = 'awaiting_decision'
    next.paymentState = 'awaiting_payment'

    const response = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: next,
    })
    expect(response.statusCode).toBe(422)
    const body = response.json() as ErrorBody
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.details?.some((issue) => issue.path === 'stage' && issue.message.includes('все позиции подобраны'))).toBe(true)

    // Состояние не изменилось
    expect((await getOrder()).meta.version).toBe(before.meta.version)
  })

  it('422: у pending-позиции нельзя оставлять поставщика и цену', async () => {
    const before = await getOrder()
    const next: OrderDocument = structuredClone(before.order)
    const tenth = next.items.find((item) => item.id === 10)!
    tenth.supplierName = 'Что-то'
    tenth.unitPriceKopecks = 100

    const response = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: next,
    })
    expect(response.statusCode).toBe(422)
    const body = response.json() as ErrorBody
    expect(body.error.details?.[0]?.path).toBe('items[9]')
    expect(body.error.details?.[0]?.message).toContain('supplierName')
    expect(body.error.details?.[0]?.message).toContain('unitPriceKopecks')
  })

  it('422: этап и оплата должны быть согласованной парой; номер в теле совпадает с URL', async () => {
    const before = await getOrder()

    const mismatch: OrderDocument = structuredClone(before.order)
    mismatch.paymentState = 'paid'
    const mismatchResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: mismatch,
    })
    expect(mismatchResponse.statusCode).toBe(422)
    expect((mismatchResponse.json() as ErrorBody).error.details?.[0]?.path).toBe('paymentState')

    const wrongNumber: OrderDocument = structuredClone(before.order)
    wrongNumber.number = '111111'
    const numberResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: wrongNumber,
    })
    expect(numberResponse.statusCode).toBe(422)
    expect((numberResponse.json() as ErrorBody).error.details?.[0]?.path).toBe('number')

    const duplicateIds: OrderDocument = structuredClone(before.order)
    duplicateIds.items[1]!.id = duplicateIds.items[0]!.id
    const duplicateResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: duplicateIds,
    })
    expect(duplicateResponse.statusCode).toBe(422)
    expect((duplicateResponse.json() as ErrorBody).error.details?.some((issue) => issue.message.includes('уже используется'))).toBe(true)
  })

  it('400: ошибки схемы (отрицательная цена, пустой список позиций) приходят в едином формате', async () => {
    const before = await getOrder()
    const negative: OrderDocument = structuredClone(before.order)
    negative.items[0]!.unitPriceKopecks = -1

    const negativeResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: negative,
    })
    expect(negativeResponse.statusCode).toBe(400)
    const body = negativeResponse.json() as ErrorBody
    expect(body.error.code).toBe('BAD_REQUEST')
    expect(body.error.details?.some((issue) => issue.path.includes('items'))).toBe(true)

    const empty = { ...before.order, items: [] }
    const emptyResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: empty,
    })
    expect(emptyResponse.statusCode).toBe(400)

    const brokenJson = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH, 'content-type': 'application/json' },
      payload: '{"number": ',
    })
    expect(brokenJson.statusCode).toBe(400)
    expect((brokenJson.json() as ErrorBody).error.code).toBeTruthy()
  })
})

describe('PATCH заявки и операции с позициями', () => {
  it('PATCH /api/orders/{number}: частичное обновление реквизитов и статуса', async () => {
    const before = await getOrder()
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: { payer: { email: 'new-buyer@example.com' }, stage: 'matching' },
    })
    expect(response.statusCode).toBe(200)
    const updated = response.json() as OrderResponse
    expect(updated.order.payer.email).toBe('new-buyer@example.com')
    expect(updated.order.payer.name).toBe(before.order.payer.name)
    expect(updated.meta.version).toBe(before.meta.version + 1)

    const history = (await app.inject({ method: 'GET', url: '/api/orders/853933/history' })).json() as {
      items: Array<{ source: string; changed: string[] }>
    }
    expect(history.items[0]?.source).toBe('api')
    expect(history.items[0]?.changed).toEqual(['payer.email'])

    const unknownField = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: { foo: 'bar' },
    })
    expect(unknownField.statusCode).toBe(400)
  })

  it('POST /items, PATCH /items/{id}, PUT /items/{id}, DELETE /items/{id}', async () => {
    // 1. Добавляем pending-позицию
    const created = await app.inject({
      method: 'POST',
      url: '/api/orders/853933/items',
      headers: { authorization: AUTH },
      payload: {
        clientName: 'Хомут нейлоновый 200 мм',
        status: 'pending',
        supplierName: null,
        supplierSku: null,
        quantity: 20,
        unit: 'шт.',
        unitPriceKopecks: null,
        shippingEta: null,
      },
    })
    expect(created.statusCode).toBe(201)
    const afterCreate = created.json() as OrderResponse
    const added = afterCreate.order.items.find((item) => item.clientName === 'Хомут нейлоновый 200 мм')!
    expect(added.id).toBe(11)
    expect(afterCreate.summary.itemsCount).toBe(11)
    expect(afterCreate.summary.pendingCount).toBe(2)
    expect(afterCreate.summary.totalKopecks).toBe(13178600)

    // 2. Подбираем позицию 11 (частичный PATCH)
    const matched = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/11',
      headers: { authorization: AUTH },
      payload: {
        status: 'matched',
        supplierName: 'Хомут нейлоновый 200×4,8 мм',
        supplierSku: 'DEMO-011',
        unitPriceKopecks: 1500,
        shippingEta: '2-3 рабочих дня после оплаты',
      },
    })
    expect(matched.statusCode).toBe(200)
    const afterMatch = matched.json() as OrderResponse
    const matchedItem = afterMatch.order.items.find((item) => item.id === 11)!
    expect(matchedItem.lineTotalKopecks).toBe(30000)
    expect(afterMatch.summary.matchedCount).toBe(10)
    expect(afterMatch.summary.totalKopecks).toBe(13208600)

    // 3. Полная замена позиции 11 через PUT (меняем количество и цену)
    const { id: _id, ...replacement } = matchedItem as OrderItem
    const replaced = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933/items/11',
      headers: { authorization: AUTH },
      payload: { ...replacement, quantity: 10, unitPriceKopecks: 2000 },
    })
    expect(replaced.statusCode).toBe(200)
    expect((replaced.json() as OrderResponse).order.items.find((item) => item.id === 11)?.lineTotalKopecks).toBe(20000)

    // 4. Удаляем позицию 11
    const deleted = await app.inject({
      method: 'DELETE',
      url: '/api/orders/853933/items/11',
      headers: { authorization: AUTH },
    })
    expect(deleted.statusCode).toBe(200)
    const afterDelete = deleted.json() as OrderResponse
    expect(afterDelete.order.items).toHaveLength(10)
    expect(afterDelete.summary.totalKopecks).toBe(13178600)

    const missing = await app.inject({
      method: 'DELETE',
      url: '/api/orders/853933/items/11',
      headers: { authorization: AUTH },
    })
    expect(missing.statusCode).toBe(404)
    expect((missing.json() as ErrorBody).error.code).toBe('ITEM_NOT_FOUND')
  })

  it('подтверждение последней позиции через PATCH /items/{id} автоматически переводит заявку к решению', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
      payload: {
        status: 'proposed',
        supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
        supplierSku: 'DEMO-010',
        unitPriceKopecks: 124500,
        shippingEta: '5-7 рабочих дней после оплаты',
      },
    })
    expect(response.statusCode).toBe(200)
    const proposed = response.json() as OrderResponse
    // proposed ещё не входит в итог, но кабинет уже показывает «Нужно уточнение»
    expect(proposed.status).toMatchObject({ stage: 'matching', effectiveScenario: 'clarification' })
    expect(proposed.summary).toMatchObject({ matchedCount: 9, proposedCount: 1, totalKopecks: 13178600 })

    const confirmed = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
      payload: { status: 'matched' },
    })
    expect(confirmed.statusCode).toBe(200)
    const after = confirmed.json() as OrderResponse
    expect(after.status).toMatchObject({
      stage: 'awaiting_decision',
      paymentState: 'awaiting_payment',
      effectiveScenario: 'offer_ready',
    })
    expect(after.summary).toMatchObject({ totalKopecks: 13676600, totalFinal: true })
  })

  it('нельзя удалить последнюю позицию или добавить pending на этапе ожидания решения', async () => {
    // Удаляем позицию 10 (единственную pending) → авто-переход к решению
    const advance = await app.inject({
      method: 'DELETE',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
    })
    expect(advance.statusCode).toBe(200)
    expect((advance.json() as OrderResponse).status.effectiveScenario).toBe('offer_ready')

    // На этапе awaiting_decision новую pending-позицию добавить нельзя
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/orders/853933/items',
      headers: { authorization: AUTH },
      payload: {
        clientName: 'Новая позиция',
        status: 'pending',
        supplierName: null,
        supplierSku: null,
        quantity: 1,
        unit: 'шт.',
        unitPriceKopecks: null,
        shippingEta: null,
      },
    })
    expect(blocked.statusCode).toBe(422)
    expect((blocked.json() as ErrorBody).error.details?.some((issue) => issue.path === 'stage')).toBe(true)

    // Нельзя удалить все позиции
    await resetOrder()
    const order = (await getOrder()).order
    let current = order
    for (const item of [...order.items].sort((a, b) => a.id - b.id)) {
      const response = await app.inject({
        method: 'DELETE',
        url: `/api/orders/853933/items/${item.id}`,
        headers: { authorization: AUTH },
      })
      if (response.statusCode === 200) {
        current = (response.json() as OrderResponse).order
      } else {
        expect(response.statusCode).toBe(422)
        expect(current.items.length).toBe(1)
        return
      }
    }
    throw new Error('Удаление последней позиции должно было завершиться ошибкой 422')
  })

  it('GET /api/orders/{number}/invoice возвращает метаданные счёта', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/orders/853933/invoice' })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({
      kind: 'preliminary',
      fileUrl: 'invoices/invoice-demo.pdf',
      paymentLabel: 'Не оплачен',
    })
  })
})

describe('OpenAPI / Swagger', () => {
  it('GET /api/openapi.json — OpenAPI 3.1 со всеми маршрутами, схемами и security', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/openapi.json' })
    expect(response.statusCode).toBe(200)
    const spec = response.json() as {
      openapi: string
      info: { title: string; description: string; version: string }
      paths: Record<string, Record<string, { summary?: string; description?: string; security?: unknown[]; requestBody?: unknown }>>
      components: { securitySchemes: Record<string, { type: string; scheme: string }> }
      tags: Array<{ name: string }>
    }

    expect(spec.openapi).toMatch(/^3\.1/)
    expect(spec.info.title).toContain('Order Cabinet API')
    expect(spec.info.description).toContain('JSON-редактор')
    expect(spec.components.securitySchemes.basicAuth).toMatchObject({ type: 'http', scheme: 'basic' })

    const expectedRoutes: Array<[string, string[]]> = [
      ['/api/health', ['get']],
      ['/api/orders', ['get']],
      ['/api/orders/{number}', ['get', 'put', 'patch']],
      ['/api/orders/{number}/reset', ['post']],
      ['/api/orders/{number}/invoice', ['get']],
      ['/api/orders/{number}/history', ['get']],
      ['/api/orders/{number}/items', ['post']],
      ['/api/orders/{number}/items/{itemId}', ['put', 'patch', 'delete']],
    ]

    for (const [path, methods] of expectedRoutes) {
      expect(spec.paths[path], `нет пути ${path}`).toBeDefined()
      for (const method of methods) {
        const operation = spec.paths[path]![method]
        expect(operation, `нет ${method.toUpperCase()} ${path}`).toBeDefined()
        expect(operation?.summary, `нет summary у ${method} ${path}`).toBeTruthy()
        expect(operation?.description, `нет description у ${method} ${path}`).toBeTruthy()
      }
    }

    // Изменяющие методы защищены basicAuth, GET — публичные
    expect(spec.paths['/api/orders/{number}']?.put?.security).toEqual([{ basicAuth: [] }])
    expect(spec.paths['/api/orders/{number}']?.patch?.security).toEqual([{ basicAuth: [] }])
    expect(spec.paths['/api/orders/{number}/items']?.post?.security).toEqual([{ basicAuth: [] }])
    expect(spec.paths['/api/orders/{number}']?.get?.security).toBeUndefined()
    expect(spec.paths['/api/orders/{number}']?.put?.requestBody).toBeDefined()

    // Схемы ответов должны быть настоящими JSON-схемами, а не двойной обёрткой content
    const schemaOf = (path: string, method: string, status: string) =>
      (
        spec.paths[path]?.[method] as {
          responses?: Record<string, { content?: { 'application/json'?: { schema?: Record<string, unknown> } } }>
        }
      )?.responses?.[status]?.content?.['application/json']?.schema

    const orderResponseSchema = schemaOf('/api/orders/{number}', 'get', '200')
    expect(orderResponseSchema?.type).toBe('object')
    expect(Object.keys((orderResponseSchema?.properties as Record<string, unknown>) ?? {})).toEqual(
      expect.arrayContaining(['order', 'summary', 'status', 'invoice', 'meta', 'links']),
    )
    expect(orderResponseSchema?.['application/json']).toBeUndefined()

    const createdSchema = schemaOf('/api/orders/{number}/items', 'post', '201')
    expect(createdSchema?.type).toBe('object')
    expect((createdSchema?.properties as Record<string, unknown>)?.order).toBeDefined()

    const errorSchema = schemaOf('/api/orders/{number}', 'get', '404')
    expect((errorSchema?.properties as Record<string, unknown>)?.error).toBeDefined()

    // Служебная админка не должна попадать в публичную спецификацию API
    expect(spec.paths['/admin']).toBeUndefined()
    expect(spec.paths['/admin/']).toBeUndefined()
  })

  it('400: PATCH позиции с неизвестным полем отклоняется, а не молча игнорируется', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
      payload: { foo: 1 },
    })
    expect(response.statusCode).toBe(400)
    const body = response.json() as ErrorBody
    expect(body.error.code).toBe('BAD_REQUEST')
    expect(body.error.details?.some((issue) => issue.path === 'foo')).toBe(true)
    expect(body.error.details?.every((issue) => issue.path !== '')).toBe(true)
  })

  it('400: путь к лишнему полю во вложенном объекте указывается точно', async () => {
    const payerResponse = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: { payer: { name: 'ООО «Ромашка»', foo: 1 } },
    })
    expect(payerResponse.statusCode).toBe(400)
    const payerDetails = (payerResponse.json() as ErrorBody).error.details ?? []
    expect(payerDetails.some((issue) => issue.path === 'payer.foo')).toBe(true)

    const order = (await getOrder()).order
    const withExtra = {
      ...order,
      items: order.items.map((item, index) => (index === 0 ? { ...item, extra: true } : item)),
    }
    const itemResponse = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: withExtra,
    })
    expect(itemResponse.statusCode).toBe(400)
    const itemDetails = (itemResponse.json() as ErrorBody).error.details ?? []
    expect(itemDetails.some((issue) => issue.path === 'items[0].extra')).toBe(true)
  })

  it('422: id позиции в теле должен совпадать с id в URL', async () => {
    const order = (await getOrder()).order
    const first = order.items.find((item) => item.id === 1)!
    const put = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933/items/1',
      headers: { authorization: AUTH },
      payload: { ...first, id: 999 },
    })
    expect(put.statusCode).toBe(422)
    expect((put.json() as ErrorBody).error.details?.some((issue) => issue.path === 'id')).toBe(true)

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
      payload: { id: 1, status: 'pending' },
    })
    expect(patch.statusCode).toBe(422)
    expect((patch.json() as ErrorBody).error.details?.some((issue) => issue.path === 'id')).toBe(true)
  })

  it('PUT/PATCH позиции принимают полный объект позиции из GET (с id)', async () => {
    const order = (await getOrder()).order
    const first = order.items.find((item) => item.id === 1)!
    const put = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933/items/1',
      headers: { authorization: AUTH },
      payload: first,
    })
    expect(put.statusCode).toBe(200)

    const tenth = order.items.find((item) => item.id === 10)!
    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933/items/10',
      headers: { authorization: AUTH },
      payload: {
        ...tenth,
        status: 'matched',
        supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
        supplierSku: 'DEMO-010',
        unitPriceKopecks: 124500,
        shippingEta: '5-7 рабочих дней после оплаты',
      },
    })
    expect(patch.statusCode).toBe(200)
    const patched = patch.json() as OrderResponse
    expect(patched.status.effectiveScenario).toBe('offer_ready')
    expect(patched.summary.totalKopecks).toBe(13676600)
  })

  it('422: на этапе «Заявка получена» нельзя оставить позицию в статусе proposed', async () => {
    const order = (await getOrder()).order
    const tenth = order.items.find((item) => item.id === 10)!
    tenth.status = 'proposed'
    tenth.supplierName = 'Тройник ПВХ'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 124500
    tenth.shippingEta = '5-7 рабочих дней'
    order.stage = 'received'
    order.paymentState = 'not_billed'

    const response = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH },
      payload: order,
    })
    expect(response.statusCode).toBe(422)
    const body = response.json() as ErrorBody
    expect(body.error.details?.some((issue) => issue.path === 'stage')).toBe(true)
  })

  it('409: If-Match с устаревшей версией не даёт перезаписать чужие изменения', async () => {
    const current = await getOrder()
    const version = current.meta.version
    const order = current.order
    order.payer = { ...order.payer, name: 'ООО «Ромашка»' }

    const stale = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH, 'if-match': `"${version - 1}"` },
      payload: order,
    })
    expect(stale.statusCode).toBe(409)
    const staleBody = stale.json() as ErrorBody
    expect(staleBody.error.code).toBe('VERSION_CONFLICT')
    expect(staleBody.error.message).toContain(String(version))
    expect((await getOrder()).order.payer.name).toBe('ООО Учебный покупатель')

    const fresh = await app.inject({
      method: 'PUT',
      url: '/api/orders/853933',
      headers: { authorization: AUTH, 'if-match': `"${version}"` },
      payload: order,
    })
    expect(fresh.statusCode).toBe(200)
    const saved = fresh.json() as OrderResponse
    expect(saved.order.payer.name).toBe('ООО «Ромашка»')
    expect(saved.meta.version).toBe(version + 1)
  })

  it('400: некорректный заголовок If-Match отклоняется с понятной ошибкой', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/orders/853933',
      headers: { authorization: AUTH, 'if-match': 'not-a-version' },
      payload: { payer: { name: 'ООО «Ромашка»' } },
    })
    expect(response.statusCode).toBe(400)
    expect((response.json() as ErrorBody).error.message).toContain('If-Match')
  })

  it('GET /docs — Swagger UI открывается', async () => {
    const response = await app.inject({ method: 'GET', url: '/docs' })
    expect([200, 302]).toContain(response.statusCode)
    const follow = response.statusCode === 302 ? await app.inject({ method: 'GET', url: response.headers.location ?? '/docs/' }) : response
    expect(follow.statusCode).toBe(200)
    expect(follow.body.toLowerCase()).toContain('swagger')
  })
})

describe('Сохранность данных хранилища', () => {
  async function openIsolated(dataDir: string): Promise<FastifyInstance> {
    const instance = await buildApp({
      dataDir,
      distDir: join(workDir, 'dist'),
      adminDir: join(workDir, 'admin'),
      seedPath: resolve(root, 'src/data/order.json'),
      adminUser: ADMIN_USER,
      adminPassword: ADMIN_PASSWORD,
    })
    await instance.ready()
    return instance
  }

  async function savedOrderWithPayer(): Promise<{ order: OrderDocument; meta: Record<string, unknown> }> {
    const order = (await getOrder()).order
    order.payer = { ...order.payer, name: 'ООО «Ромашка»' }
    return {
      order,
      meta: { version: 7, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' },
    }
  }

  it('не откатывает валидный order.json к демо, если history.json отсутствует', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'order-cabinet-recovery-'))
    const isolated = await openIsolated(dir)
    try {
      // Сначала сохраняем заявку через API, затем удаляем только историю и перезапускаем сервер
      const auth = { authorization: AUTH }
      const patch = await isolated.inject({
        method: 'PATCH',
        url: '/api/orders/853933',
        headers: auth,
        payload: { payer: { name: 'ООО «Ромашка»' } },
      })
      expect(patch.statusCode).toBe(200)
      await rm(join(dir, 'history.json'))

      const restarted = await openIsolated(dir)
      try {
        const response = await restarted.inject({ method: 'GET', url: '/api/orders/853933' })
        expect(response.statusCode).toBe(200)
        const body = response.json() as OrderResponse
        expect(body.order.payer.name).toBe('ООО «Ромашка»')
        expect(body.meta.version).toBe(2)
        const history = JSON.parse(await readFile(join(dir, 'history.json'), 'utf8')) as unknown[]
        expect(Array.isArray(history)).toBe(true)
      } finally {
        await restarted.close()
      }
    } finally {
      await isolated.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('сохраняет order.json и восстанавливает журнал, если history.json повреждён', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'order-cabinet-recovery-'))
    const saved = await savedOrderWithPayer()
    await writeFile(join(dir, 'order.json'), `${JSON.stringify(saved, null, 2)}\n`)
    await writeFile(join(dir, 'history.json'), '{ broken json')
    const isolated = await openIsolated(dir)
    try {
      const response = await isolated.inject({ method: 'GET', url: '/api/orders/853933' })
      expect(response.statusCode).toBe(200)
      const body = response.json() as OrderResponse
      expect(body.order.payer.name).toBe('ООО «Ромашка»')
      expect(body.meta.version).toBe(7)
      const files = await readdir(dir)
      expect(files.some((name) => name.startsWith('history.json.corrupt-'))).toBe(true)
    } finally {
      await isolated.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('битый order.json сохраняет в резервную копию и поднимает заявку из демо-данных', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'order-cabinet-recovery-'))
    await writeFile(join(dir, 'order.json'), '{ broken json')
    await writeFile(
      join(dir, 'history.json'),
      JSON.stringify([{ version: 5, at: '2026-01-01T00:00:00.000Z', source: 'form', action: 'Старая запись', changed: [] }]),
    )
    const isolated = await openIsolated(dir)
    try {
      const response = await isolated.inject({ method: 'GET', url: '/api/orders/853933' })
      expect(response.statusCode).toBe(200)
      const body = response.json() as OrderResponse
      expect(body.order.payer.name).toBe('ООО Учебный покупатель')
      expect(body.meta.version).toBe(1)
      const files = await readdir(dir)
      expect(files.some((name) => name.startsWith('order.json.corrupt-'))).toBe(true)
      // Старый журнал не затирается молча: рядом остаётся его резервная копия
      expect(files.some((name) => name.startsWith('history.json.corrupt-'))).toBe(true)
    } finally {
      await isolated.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
