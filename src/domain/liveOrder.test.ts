import { describe, expect, it } from 'vitest'
import { baseOrder } from '../data/baseOrder'
import { buildOrderViewFromApi, type ApiOrderDocument, type ApiOrderResponse } from './liveOrder'
import { formatRub } from './money'

const plain = (value: string) => value.replace(/[\u00A0\u202F]/g, ' ')

/** Собирает ответ стенда в форме seed-состояния (как его отдаёт GET /api/orders/853933). */
function seedResponse(): ApiOrderResponse {
  const order: ApiOrderDocument = {
    number: baseOrder.number,
    stage: 'matching',
    paymentState: 'preliminary_unpaid',
    payer: {
      name: baseOrder.payer.name,
      inn: baseOrder.payer.inn,
      kpp: baseOrder.payer.kpp,
      address: baseOrder.payer.address,
      email: baseOrder.payer.email,
    },
    items: baseOrder.items.map((item) =>
      item.status === 'pending'
        ? {
            id: item.id,
            clientName: item.clientName,
            supplierName: null,
            supplierSku: null,
            quantity: item.quantity,
            unit: item.unit,
            unitPriceKopecks: null,
            lineTotalKopecks: null,
            shippingEta: null,
            status: 'pending' as const,
          }
        : {
            id: item.id,
            clientName: item.clientName,
            supplierName: item.supplierName,
            supplierSku: item.supplierSku,
            quantity: item.quantity,
            unit: item.unit,
            unitPriceKopecks: item.unitPriceKopecks,
            lineTotalKopecks: (item.unitPriceKopecks ?? 0) * item.quantity,
            shippingEta: item.shippingEta,
            status: 'matched' as const,
          },
    ),
  }

  return {
    order,
    summary: {
      itemsCount: 10,
      matchedCount: 9,
      pendingCount: 1,
      proposedCount: 0,
      totalKopecks: 13178600,
      totalFinal: false,
    },
    status: {
      stage: 'matching',
      stageLabel: 'Подбираем товары',
      paymentState: 'preliminary_unpaid',
      paymentLabel: 'Не оплачен',
      effectiveScenario: 'matching',
    },
    invoice: {
      kind: 'preliminary',
      number: 'DEMO-853933',
      title: 'Предварительный счёт',
      fileUrl: 'invoices/invoice-demo.pdf',
      fileName: 'invoice-demo.pdf',
      paymentState: 'preliminary_unpaid',
      paymentLabel: 'Не оплачен',
      staticFile: true,
      note: 'Учебный PDF',
    },
    meta: { version: 1, createdAt: '2026-12-23T10:00:00.000Z', updatedAt: '2026-12-23T10:00:00.000Z' },
  }
}

function matchTenth(response: ApiOrderResponse, unitPriceKopecks = 124500): ApiOrderResponse {
  const next = structuredClone(response)
  const tenth = next.order.items.find((item) => item.id === 10)!
  tenth.status = 'matched'
  tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
  tenth.supplierSku = 'DEMO-010'
  tenth.unitPriceKopecks = unitPriceKopecks
  tenth.lineTotalKopecks = unitPriceKopecks * tenth.quantity
  tenth.shippingEta = '5-7 рабочих дней после оплаты'

  next.order.stage = 'awaiting_decision'
  next.order.paymentState = 'awaiting_payment'
  next.status = {
    stage: 'awaiting_decision',
    stageLabel: 'Ждём вашего решения',
    paymentState: 'awaiting_payment',
    paymentLabel: 'Ожидает оплаты',
    effectiveScenario: 'offer_ready',
  }
  next.invoice = {
    ...next.invoice,
    kind: 'final',
    title: 'Счёт на оплату',
    fileUrl: 'invoices/invoice-demo-853933-unpaid.pdf',
    fileName: 'invoice-demo-853933-unpaid.pdf',
    paymentState: 'awaiting_payment',
    paymentLabel: 'Ожидает оплаты',
  }
  next.summary = {
    itemsCount: 10,
    matchedCount: 10,
    pendingCount: 0,
    proposedCount: 0,
    totalKopecks: 13178600 + unitPriceKopecks * 4,
    totalFinal: true,
  }
  return next
}

describe('buildOrderViewFromApi: базовое состояние из API', () => {
  it('совпадает с базовым демо-сценарием по ключевым полям', () => {
    const view = buildOrderViewFromApi(baseOrder, seedResponse())

    expect(view.scenarioId).toBe('matching')
    expect(view.statusTitle).toBe('Подбираем товары')
    expect(view.matchedCount).toBe(9)
    expect(view.pendingCount).toBe(1)
    expect(view.totalKopecks).toBe(13178600)
    expect(view.totalFinal).toBe(false)
    expect(view.itemsSummary).toBe('10 позиций · 9 подобрано · 1 ожидает подбора')
    expect(view.invoice.url).toBe('invoices/invoice-demo.pdf')
    expect(view.invoice.fileName).toBe('invoice-demo.pdf')
    expect(view.invoice.payment.label).toBe('Не оплачен')
    expect(view.action.required).toBe(false)
    expect(view.showProgress).toBe(true)
    expect(view.progressLabel).toBe('Подобрано 9 из 10 позиций')
    expect(view.items.find((item) => item.id === 10)?.proposedOffer).toBeNull()
    // Названия из API проходят ту же типографскую правку, что и в демо-режиме
    expect(view.items[0]?.supplierName).toContain('3000\u00A0мм')
    expect(view.items[0]?.shippingEta).toBe('2–3 рабочих дня после оплаты')
  })

  it('«Заявка получена»: все позиции pending, итога и счёта нет', () => {
    const response = seedResponse()
    response.order.stage = 'received'
    response.order.paymentState = 'not_billed'
    response.status = {
      stage: 'received',
      stageLabel: 'Заявка получена',
      paymentState: 'not_billed',
      paymentLabel: 'Счёт не выставлен',
      effectiveScenario: 'received',
    }
    response.invoice = {
      ...response.invoice,
      kind: 'none',
      number: null,
      title: 'Счёт ещё не сформирован',
      fileUrl: null,
      fileName: null,
      paymentState: 'not_billed',
      paymentLabel: 'Счёт не выставлен',
    }
    response.order.items = response.order.items.map((item) => ({
      ...item,
      status: 'pending' as const,
      supplierName: null,
      supplierSku: null,
      unitPriceKopecks: null,
      lineTotalKopecks: null,
      shippingEta: null,
    }))

    const view = buildOrderViewFromApi(baseOrder, response)
    expect(view.scenarioId).toBe('received')
    expect(view.matchedCount).toBe(0)
    expect(view.pendingCount).toBe(10)
    expect(view.totalKopecks).toBeNull()
    expect(view.invoice.available).toBe(false)
    expect(view.invoice.url).toBeNull()
    expect(view.showProgress).toBe(false)
  })
})

describe('buildOrderViewFromApi: уточнение и динамические тексты', () => {
  it('позиция proposed включает сценарий clarification и показывает вариант, не добавляя его в итог', () => {
    const response = seedResponse()
    const tenth = response.order.items.find((item) => item.id === 10)!
    tenth.status = 'proposed'
    tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 124500
    tenth.lineTotalKopecks = 498000
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    response.status.effectiveScenario = 'clarification'
    response.summary.proposedCount = 1
    response.summary.pendingCount = 0

    const view = buildOrderViewFromApi(baseOrder, response)

    expect(view.scenarioId).toBe('clarification')
    expect(view.totalKopecks).toBe(13178600)
    expect(view.proposedExtraKopecks).toBe(498000)
    expect(view.potentialTotalKopecks).toBe(13676600)
    expect(view.pendingCount).toBe(1)
    expect(view.pendingItems[0]?.proposedOffer).toEqual({
      supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
      supplierSku: 'DEMO-010',
      unitPriceKopecks: 124500,
      lineTotalKopecks: 498000,
      shippingEta: '5–7 рабочих дней после оплаты',
    })
    expect(view.itemsSummary).toBe('10 позиций · 9 подобрано · 1 ждёт подтверждения')
    expect(view.action.required).toBe(true)
    expect(view.action.primary).toEqual({ label: 'Подтвердить вариант', kind: 'confirm_clarification' })

    const actionText = plain(view.action.text)
    expect(actionText).toContain('Тройник ПВХ для наружной канализации DN160/110, 45°')
    expect(actionText).toContain('4 980 ₽')
    expect(actionText).toContain('136 766 ₽')
    expect(actionText).toContain('5–7 рабочих дней после оплаты')
    expect(plain(view.totalNote)).toContain('4 980 ₽')
    expect(plain(view.totalNote)).toContain('136 766 ₽')
    expect(plain(view.statusLead)).toContain('Остальные 9 позиций уже подобраны')
    expect(plain(view.statusLead)).toContain('по позиции 10')
  })

  it('тексты считаются по данным API, а не по зашитым числам демо-сценария', () => {
    const response = seedResponse()
    const tenth = response.order.items.find((item) => item.id === 10)!
    tenth.status = 'proposed'
    tenth.supplierName = 'Тройник ПВХ ... 45°'
    tenth.supplierSku = 'SKU-CUSTOM'
    tenth.unitPriceKopecks = 200000 // 2 000,00 ₽ × 4 = 8 000,00 ₽
    tenth.lineTotalKopecks = 800000
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    response.status.effectiveScenario = 'clarification'

    const view = buildOrderViewFromApi(baseOrder, response)
    const futureTotal = 13178600 + 800000 // 13 978 600 копеек = 139 786 ₽
    const expected = plain(formatRub(futureTotal))

    expect(expected).toBe('139 786 ₽')
    expect(plain(view.action.text)).toContain('8 000 ₽')
    expect(plain(view.action.text)).toContain(expected)
    expect(plain(view.action.text)).not.toContain('136 766')
    expect(plain(view.totalNote)).toContain(expected)
    expect(view.pendingItems[0]?.proposedOffer?.supplierSku).toBe('SKU-CUSTOM')
  })
})

describe('buildOrderViewFromApi: предложение готово и оплаченные этапы', () => {
  it('offer_ready: итог и тексты пересчитываются по данным API', () => {
    const response = matchTenth(seedResponse(), 200000) // 2 000 ₽ × 4 = 8 000 ₽
    response.order.payer.name = 'ООО «Ромашка»'

    const view = buildOrderViewFromApi(baseOrder, response)
    const total = plain(formatRub(13178600 + 800000))

    expect(view.scenarioId).toBe('offer_ready')
    expect(view.totalKopecks).toBe(13978600)
    expect(view.totalFinal).toBe(true)
    expect(view.matchedCount).toBe(10)
    expect(view.pendingCount).toBe(0)
    expect(view.totalBadge).toBe('Окончательный')
    expect(view.payer.name).toBe('ООО «Ромашка»')
    expect(view.invoice.url).toBe('invoices/invoice-demo-853933-unpaid.pdf')
    expect(view.invoice.payment.state).toBe('awaiting_payment')
    expect(view.action.required).toBe(true)
    expect(plain(view.action.text)).toContain(total)
    expect(plain(view.totalNote)).toContain('DEMO-853933')
    expect(plain(view.statusLead)).toContain('Все 10 позиций подобраны')
  })

  it('assembling/shipped/delivered: оплачено, счёт paid, итог окончательный', () => {
    const cases = [
      ['assembling', 'paid', 'Собираем заказ', 3],
      ['shipped', 'shipped', 'Заказ в пути', 4],
      ['delivered', 'delivered', 'Заказ доставлен', 5],
    ] as const

    for (const [stage, scenario, title, stageIndex] of cases) {
      const response = matchTenth(seedResponse())
      response.order.stage = stage
      response.order.paymentState = 'paid'
      response.status = {
        stage,
        stageLabel: title,
        paymentState: 'paid',
        paymentLabel: 'Оплачен',
        effectiveScenario: scenario,
      }
      response.invoice = {
        ...response.invoice,
        paymentState: 'paid',
        paymentLabel: 'Оплачен',
        fileUrl: 'invoices/invoice-demo-853933-paid.pdf',
        fileName: 'invoice-demo-853933-paid.pdf',
      }

      const view = buildOrderViewFromApi(baseOrder, response)
      expect(view.scenarioId).toBe(scenario)
      expect(view.statusTitle).toBe(title)
      expect(view.stageIndex).toBe(stageIndex)
      expect(view.totalKopecks).toBe(13676600)
      expect(view.totalFinal).toBe(true)
      expect(view.action.required).toBe(false)
      expect(view.invoice.url).toBe('invoices/invoice-demo-853933-paid.pdf')
      expect(view.invoice.payment.label).toBe('Оплачен')
    }
  })

  it('незнакомое effectiveScenario откатывается к сценарию по этапу', () => {
    const response = matchTenth(seedResponse())
    response.order.stage = 'assembling'
    response.order.paymentState = 'paid'
    response.status = {
      stage: 'assembling',
      stageLabel: 'Собираем заказ',
      paymentState: 'paid',
      paymentLabel: 'Оплачен',
      effectiveScenario: 'unknown-value',
    }
    const view = buildOrderViewFromApi(baseOrder, response)
    expect(view.scenarioId).toBe('paid')
  })
})
