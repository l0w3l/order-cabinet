import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { baseOrder } from '../data/baseOrder'
import { buildOrderView, tidyName } from './orderView'
import {
  DEFAULT_SCENARIO,
  DEMO_TOUR_ORDER,
  SCENARIO_IDS,
  SCENARIO_ORDER,
  SCENARIOS,
  readScenarioFromSearch,
} from './scenarios'

const view = (id: Parameters<typeof buildOrderView>[1]) => buildOrderView(baseOrder, id)

describe('tidyName', () => {
  it('не даёт единицам измерения оторваться от числа', () => {
    expect(tidyName('Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм')).toBe(
      'Труба ПВХ Sinikon DN110×3,2 SN4, 3000\u00A0мм',
    )
    expect(tidyName('Труба НПВХ SN4 Ду110, 3 м')).toBe('Труба НПВХ SN4 Ду110, 3\u00A0м')
    expect(tidyName('Тройник DN160/110 45°')).toBe('Тройник DN160/110 45°')
  })
})

describe('Сценарии: реестр и URL', () => {
  it('базовый сценарий — matching, и он использует данные order.json', () => {
    expect(DEFAULT_SCENARIO).toBe('matching')
  })

  it('в SCENARIO_ORDER перечислены все сценарии ровно по одному разу', () => {
    expect([...SCENARIO_ORDER].sort()).toEqual([...SCENARIO_IDS].sort())
    expect(new Set(SCENARIO_ORDER).size).toBe(SCENARIO_IDS.length)
  })

  it('читает сценарий из query-строки и откатывается к базовому', () => {
    expect(readScenarioFromSearch('')).toBe('matching')
    expect(readScenarioFromSearch('?scenario=paid')).toBe('paid')
    expect(readScenarioFromSearch('?foo=1&scenario=clarification')).toBe('clarification')
    expect(readScenarioFromSearch('?scenario=unknown')).toBe('matching')
    expect(readScenarioFromSearch('?scenario=')).toBe('matching')
  })

  it('группы сценариев согласованы с порядком показа', () => {
    const main = SCENARIO_ORDER.filter((id) => SCENARIOS[id].group === 'main')
    const special = SCENARIO_ORDER.filter((id) => SCENARIOS[id].group === 'special')
    expect(main).toEqual(['received', 'matching', 'offer_ready', 'paid', 'shipped', 'delivered'])
    expect(special).toEqual(['clarification'])
  })

  it('авто-тур показывает уточнение перед готовым предложением', () => {
    expect(DEMO_TOUR_ORDER).toEqual([
      'received',
      'matching',
      'clarification',
      'offer_ready',
      'paid',
      'shipped',
      'delivered',
    ])
  })
})

describe('Базовый сценарий matching', () => {
  const v = view('matching')

  it('показывает 9 подобранных и 1 ожидающую позицию, итог 131 786 ₽', () => {
    expect(v.statusTitle).toBe('Подбираем товары')
    expect(v.matchedCount).toBe(9)
    expect(v.pendingCount).toBe(1)
    expect(v.totalKopecks).toBe(13178600)
    expect(v.proposedExtraKopecks).toBe(0)
    expect(v.potentialTotalKopecks).toBe(13178600)
    expect(v.totalFinal).toBe(false)
    expect(v.totalBadge).toBe('Предварительный')
    expect(v.itemsSummary).toBe('10 позиций · 9 подобрано · 1 ожидает подбора')
  })

  it('действие покупателя не требуется, оплата ещё недоступна', () => {
    expect(v.action.required).toBe(false)
    expect(v.invoice.available).toBe(true)
    expect(v.invoice.kind).toBe('preliminary')
    expect(v.invoice.title).toBe('Предварительный счёт')
    expect(v.invoice.url).toBe('invoices/invoice-demo.pdf')
    expect(v.invoice.fileName).toBe('invoice-demo.pdf')
    expect(v.invoice.payment.state).toBe('preliminary_unpaid')
    expect(v.invoice.payment.label).toBe('Не оплачен')
  })

  it('показывает прогресс подбора и название оставшейся позиции', () => {
    expect(v.showProgress).toBe(true)
    expect(v.progressLabel).toBe('Подобрано 9 из 10 позиций')
    expect(v.progressValue).toBeCloseTo(0.9)
    expect(v.progressRemaining).toBe('Осталась 1 позиция — «Тройник DN160/110 45°»')
  })

  it('степпер: первый этап пройден, второй текущий, остальные впереди', () => {
    expect(v.steps.map((step) => step.state)).toEqual([
      'done',
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ])
  })

  it('позиция 10 без цены и суммы, но с количеством', () => {
    const pending = v.pendingItems[0]
    expect(pending?.id).toBe(10)
    expect(pending?.clientName).toBe('Тройник DN160/110 45°')
    expect(pending?.quantity).toBe(4)
    expect(pending?.unit).toBe('шт.')
    expect(pending?.unitPriceKopecks).toBeNull()
    expect(pending?.lineTotalKopecks).toBeNull()
    expect(pending?.shippingEta).toBeNull()
    expect(pending?.supplierName).toBeNull()
  })

  it('сроки отгрузки приведены к типографскому виду', () => {
    expect(v.matchedItems[0]?.shippingEta).toBe('2–3 рабочих дня после оплаты')
    expect(v.matchedItems[7]?.shippingEta).toBe('5–7 рабочих дней после оплаты')
  })
})

describe('Сценарий received', () => {
  const v = view('received')

  it('ничего не подобрано: нет итога, счёта и оплаты', () => {
    expect(v.statusTitle).toBe('Заявка получена')
    expect(v.matchedCount).toBe(0)
    expect(v.pendingCount).toBe(10)
    expect(v.totalKopecks).toBeNull()
    expect(v.proposedExtraKopecks).toBe(0)
    expect(v.potentialTotalKopecks).toBeNull()
    expect(v.totalFinal).toBe(false)
    expect(v.invoice.available).toBe(false)
    expect(v.invoice.url).toBeNull()
    expect(v.invoice.payment.state).toBe('not_billed')
    expect(v.action.required).toBe(false)
    expect(v.showProgress).toBe(false)
    expect(v.itemsSummary).toBe('10 позиций ожидают подбора')
  })

  it('все позиции ожидают подбора без цен', () => {
    for (const item of v.items) {
      expect(item.status).toBe('pending')
      expect(item.unitPriceKopecks).toBeNull()
      expect(item.lineTotalKopecks).toBeNull()
      expect(item.supplierName).toBeNull()
    }
  })
})

describe('Сценарий clarification', () => {
  const v = view('clarification')

  it('требует ответа покупателя, но не оплаты', () => {
    expect(v.statusTitle).toBe('Нужно ваше уточнение')
    expect(v.action.required).toBe(true)
    expect(v.action.primary).toEqual({ label: 'Подтвердить вариант', kind: 'confirm_clarification' })
    expect(v.totalKopecks).toBe(13178600)
    expect(v.invoice.kind).toBe('preliminary')
    expect(v.invoice.payment.state).toBe('preliminary_unpaid')
  })

  it('показывает найденный вариант по позиции 10, но не включает его в итог до подтверждения', () => {
    const tenth = v.items.find((item) => item.id === 10)
    expect(tenth?.status).toBe('pending')
    expect(tenth?.unitPriceKopecks).toBeNull()
    expect(tenth?.proposedOffer).toEqual({
      supplierName: 'Тройник ПВХ для наружной канализации DN160/110, 45°',
      supplierSku: 'DEMO-010',
      unitPriceKopecks: 124500,
      lineTotalKopecks: 498000,
      shippingEta: '5–7 рабочих дней после оплаты',
    })
    // Вариант ещё не в сумме: итог остаётся 131 786 ₽, а не 136 766 ₽
    expect(v.totalKopecks).toBe(13178600)
    expect(v.proposedExtraKopecks).toBe(498000)
    expect(v.potentialTotalKopecks).toBe(13676600)
    expect(v.pendingCount).toBe(1)
    expect(v.matchedCount).toBe(9)
    expect(v.itemsSummary).toBe('10 позиций · 9 подобрано · 1 ждёт подтверждения')
    // Покупатель видит и цену варианта, и будущий итог до подтверждения
    expect(v.action.text).toContain('4 980 ₽')
    expect(v.action.text).toContain('136 766 ₽')
    expect(v.totalNote).toContain('4 980 ₽')
    expect(v.totalNote).toContain('136 766 ₽')
  })

  it('в базовом сценарии и после завершения подбора proposedOffer отсутствует', () => {
    expect(view('matching').items.find((item) => item.id === 10)?.proposedOffer).toBeNull()
    expect(view('received').items.every((item) => item.proposedOffer === null)).toBe(true)
    expect(view('offer_ready').items.every((item) => item.proposedOffer === null)).toBe(true)
  })

  it('в степпере текущим остаётся этап подбора', () => {
    expect(v.stage).toBe('matching')
    expect(v.stageIndex).toBe(1)
    expect(v.steps[1]?.state).toBe('current')
    expect(v.showProgress).toBe(true)
  })
})

describe('Сценарий offer_ready', () => {
  const v = view('offer_ready')

  it('все 10 позиций подобраны, итог пересчитан и окончательный', () => {
    expect(v.statusTitle).toBe('Ждём вашего решения')
    expect(v.matchedCount).toBe(10)
    expect(v.pendingCount).toBe(0)
    expect(v.totalKopecks).toBe(13676600)
    expect(v.proposedExtraKopecks).toBe(0)
    expect(v.potentialTotalKopecks).toBe(13676600)
    expect(v.totalFinal).toBe(true)
    expect(v.totalBadge).toBe('Окончательный')
    expect(v.itemsSummary).toBe('10 позиций · все подобраны')
  })

  it('позиция 10 получает демо-предложение только в этом сценарии', () => {
    const tenth = v.items.find((item) => item.id === 10)
    expect(tenth?.status).toBe('matched')
    expect(tenth?.supplierSku).toBe('DEMO-010')
    expect(tenth?.supplierName).toBe('Тройник ПВХ для наружной канализации DN160/110, 45°')
    expect(tenth?.unitPriceKopecks).toBe(124500)
    expect(tenth?.lineTotalKopecks).toBe(498000)
    expect(tenth?.shippingEta).toBe('5–7 рабочих дней после оплаты')
  })

  it('итог = 131 786 ₽ + 4 × 1 245 ₽ = 136 766 ₽', () => {
    const demoLine = 124500 * 4
    expect(13178600 + demoLine).toBe(v.totalKopecks)
  })

  it('требует оплаты, счёт окончательный и ожидает оплаты', () => {
    expect(v.action.required).toBe(true)
    expect(v.action.primary).toEqual({ label: 'Оплатить счёт', kind: 'pay' })
    expect(v.action.secondary).toEqual({ label: 'Скачать счёт', kind: 'download' })
    expect(v.invoice.kind).toBe('final')
    expect(v.invoice.title).toBe('Счёт на оплату')
    expect(v.invoice.url).toBe('invoices/invoice-demo-853933-unpaid.pdf')
    expect(v.invoice.fileName).toBe('invoice-demo-853933-unpaid.pdf')
    expect(v.invoice.payment.state).toBe('awaiting_payment')
    expect(v.invoice.payment.label).toBe('Ожидает оплаты')
  })
})

describe('Сценарии после оплаты: paid, shipped, delivered', () => {
  it.each([
    ['paid', 3, 'Собираем заказ'],
    ['shipped', 4, 'Заказ в пути'],
    ['delivered', 5, 'Заказ доставлен'],
  ] as const)('%s: этап %i, статус «%s», оплачен', (id, stageIndex, title) => {
    const v = view(id)
    expect(v.stageIndex).toBe(stageIndex)
    expect(v.statusTitle).toBe(title)
    expect(v.action.required).toBe(false)
    expect(v.matchedCount).toBe(10)
    expect(v.totalKopecks).toBe(13676600)
    expect(v.invoice.payment.state).toBe('paid')
    expect(v.invoice.payment.label).toBe('Оплачен')
    expect(v.invoice.url).toBe('invoices/invoice-demo-853933-paid.pdf')
    expect(v.invoice.fileName).toBe('invoice-demo-853933-paid.pdf')
    expect(v.steps[stageIndex]?.state).toBe('current')
    expect(v.steps.filter((step) => step.state === 'done')).toHaveLength(stageIndex)
  })
})

describe('Файлы счетов существуют в public/', () => {
  it.each(['matching', 'offer_ready', 'paid', 'shipped', 'delivered'] as const)(
    '%s: PDF доступен для скачивания',
    (id) => {
      const v = view(id)
      expect(v.invoice.available).toBe(true)
      expect(v.invoice.url).toBeTruthy()
      const filePath = resolve(process.cwd(), 'public', v.invoice.url ?? '')
      expect(existsSync(filePath), `нет файла ${filePath}`).toBe(true)
    },
  )
})
