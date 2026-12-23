import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { baseOrder } from './data/baseOrder'
import type { ApiOrderResponse } from './domain/liveOrder'

const plain = (value: string | null | undefined) => (value ?? '').replace(/[\u00A0\u202F]/g, ' ')

function openAt(search = '') {
  window.history.replaceState(null, '', `/${search}`)
  return render(<App />)
}

function downloadLinks() {
  return Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-download-invoice]'))
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

describe('Кабинет покупателя: базовый сценарий', () => {
  it('показывает заявку, статус, итог 131 786 ₽, 9 подобранных и 1 ожидающую позицию', () => {
    openAt()

    expect(screen.getByRole('heading', { level: 1, name: /Заявка №\s*853933/ })).toBeInTheDocument()
    expect(screen.getByTestId('status-title')).toHaveTextContent('Подбираем товары')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('131 786 ₽')
    expect(screen.getByTestId('total-badge')).toHaveTextContent('Предварительный')

    expect(screen.getAllByTestId('item-matched')).toHaveLength(9)
    const pending = screen.getAllByTestId('item-pending')
    expect(pending).toHaveLength(1)
    const pendingCard = pending[0]!
    expect(within(pendingCard).getByText('Ожидает подбора')).toBeInTheDocument()
    expect(within(pendingCard).getByText('Товар поставщика ещё не подобран')).toBeInTheDocument()
    expect(within(pendingCard).getAllByText('не рассчитана')).toHaveLength(2)
    expect(pendingCard.textContent).not.toContain('0 ₽')
    expect(pendingCard.textContent).not.toContain('Бесплатно')

    expect(screen.getByRole('heading', { name: 'ООО «Учебный поставщик»' })).toBeInTheDocument()
    expect(screen.getByTestId('payer-name')).toHaveTextContent('ООО Учебный покупатель')
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Не оплачен')

    // Действие покупателя не требуется, кнопки оплаты нет
    expect(screen.queryByTestId('primary-action')).not.toBeInTheDocument()

    // Шкала оплаты показывает текущее состояние отдельно от этапов обработки
    const rail = screen.getByTestId('payment-rail')
    expect(within(rail).getByTestId('payment-rail-preliminary_unpaid')).toHaveAttribute(
      'aria-current',
      'step',
    )
    expect(within(rail).getByTestId('payment-rail-awaiting_payment')).not.toHaveAttribute(
      'aria-current',
    )
  })

  it('фильтр «Требуют внимания» оставляет только позицию, которая ждёт подбора', async () => {
    const user = userEvent.setup()
    openAt()

    expect(screen.getAllByTestId('item-matched')).toHaveLength(9)
    const attention = screen.getByTestId('items-filter-attention')
    await user.click(attention)

    expect(attention).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryAllByTestId('item-matched')).toHaveLength(0)
    expect(screen.getAllByTestId('item-pending')).toHaveLength(1)
    expect(screen.getByTestId('items-filter-hint')).toHaveTextContent('Показаны позиции, которые ждут подбора или подтверждения')
    expect(screen.getByTestId('order-total')).toHaveTextContent('131 786 ₽')

    await user.click(screen.getByTestId('items-filter-all'))
    expect(screen.getAllByTestId('item-matched')).toHaveLength(9)
    expect(screen.queryByTestId('items-filter-hint')).not.toBeInTheDocument()
  })

  it('даёт рабочую ссылку на приложенный PDF-счёт', () => {
    openAt()

    const links = downloadLinks()
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link.getAttribute('href')).toContain('invoices/invoice-demo.pdf')
      expect(link.getAttribute('download')).toBe('invoice-demo.pdf')
      expect(link.getAttribute('type')).toBe('application/pdf')
    }
  })

  it('показывает сводку фактов, формулу будущего итога и состав счёта', () => {
    openAt()

    expect(screen.getByTestId('order-facts')).toHaveTextContent('Подобрано 9 из 10')
    expect(plain(screen.getByTestId('order-fact-total-value').textContent)).toBe('131 786 ₽')
    expect(screen.getByTestId('order-fact-awaiting')).toHaveTextContent('Ожидают подбора: 1')
    expect(screen.getByTestId('order-fact-action')).toHaveTextContent('Действий не требуется')

    const forecast = screen.getByTestId('total-forecast')
    expect(forecast).toHaveTextContent('Итог может измениться')
    expect(plain(forecast.textContent)).toContain('131 786 ₽ + стоимость позиции № 10')

    expect(screen.getByTestId('invoice-scope')).toHaveTextContent('В счёт включены 9 позиций из 10')
    // На статическом хостинге нет бейджа LIVE API, но есть ссылка на стенд с API
    expect(screen.queryByTestId('live-badge')).not.toBeInTheDocument()
    expect(screen.getByTestId('footer-stand-link')).toHaveAttribute(
      'href',
      'https://order-cabinet.176-123-168-35.sslip.io/',
    )
  })

  it('сообщает о начале скачивания счёта', async () => {
    const user = userEvent.setup()
    openAt()

    const link = downloadLinks()[0]!
    link.addEventListener('click', (event) => event.preventDefault())
    await user.click(link)

    expect(screen.getByTestId('toast')).toHaveTextContent(
      'Скачивание счёта началось: invoice-demo.pdf',
    )
  })

  it('копирует реквизиты покупателя и ссылку на состояние', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    openAt('?scenario=clarification')

    await user.click(screen.getByTestId('copy-payer'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const payerText = String(writeText.mock.calls[0]?.[0])
    expect(payerText).toContain('ООО Учебный покупатель')
    expect(payerText).toContain('ИНН: 0000000000')
    expect(payerText).toContain('Email: buyer@example.com')
    expect(screen.getByTestId('toast')).toHaveTextContent('Реквизиты покупателя скопированы')

    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    await user.click(screen.getByTestId('copy-scenario-link'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    expect(String(writeText.mock.calls[1]?.[0])).toContain('?scenario=received')
    expect(screen.getByTestId('toast')).toHaveTextContent('Ссылка на состояние скопирована')

    // После закрытия и повторного открытия диалога подпись кнопки снова обычная
    await user.click(screen.getByTestId('checkpoint-offer_ready'))
    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    expect(within(screen.getByTestId('scenario-dialog')).getByTestId('copy-scenario-link')).toHaveTextContent(
      'Скопировать ссылку',
    )
  })

  it('откатывается к базовому сценарию при неизвестном значении в URL', () => {
    openAt('?scenario=unknown-scenario')

    expect(screen.getByTestId('status-title')).toHaveTextContent('Подбираем товары')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('131 786 ₽')
  })
})

describe('Переключение сценариев', () => {
  it('демо-тур запускается из шапки и позволяет выбрать шаг вручную', async () => {
    const user = userEvent.setup()
    openAt()

    await user.click(screen.getByTestId('open-scenarios'))
    expect(screen.getByTestId('demo-player')).toHaveTextContent('Заявка получена')
    expect(screen.getByTestId('demo-play')).toHaveAccessibleName('Пауза демо-тура')

    await user.click(screen.getByRole('button', { name: 'Шаг 7: Заказ доставлен' }))
    expect(screen.getByTestId('status-title')).toHaveTextContent('Заказ доставлен')
    expect(window.location.search).toBe('?scenario=delivered')

    await user.click(screen.getByTestId('demo-play'))
    expect(screen.getByTestId('demo-play')).toHaveAccessibleName('Запустить демо-тур')
    await user.click(screen.getByTestId('demo-play'))
    expect(screen.getByTestId('demo-play')).toHaveAccessibleName('Пауза демо-тура')
  })

  it('через диалог включает «Ждём вашего решения»: 10 позиций, 136 766 ₽, ожидает оплаты', async () => {
    const user = userEvent.setup()
    openAt()

    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    const dialog = screen.getByTestId('scenario-dialog')
    expect(dialog).toHaveAttribute('open')

    await user.click(within(dialog).getByTestId('scenario-option-offer_ready'))

    expect(dialog).not.toHaveAttribute('open')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('136 766 ₽')
    expect(screen.getAllByTestId('item-matched')).toHaveLength(10)
    expect(screen.queryByTestId('item-pending')).not.toBeInTheDocument()
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Ожидает оплаты')
    expect(screen.getByTestId('payment-rail-awaiting_payment')).toHaveAttribute('aria-current', 'step')
    expect(screen.getByTestId('primary-action')).toHaveTextContent('Оплатить счёт')
    expect(screen.getByTestId('invoice-pay')).toHaveTextContent('Оплатить счёт № DEMO-853933')
    expect(window.location.search).toBe('?scenario=offer_ready')

    const links = downloadLinks()
    expect(links.length).toBeGreaterThan(0)
    expect(links[0]?.getAttribute('href')).toContain('invoices/invoice-demo-853933-unpaid.pdf')
    expect(links[0]?.getAttribute('download')).toBe('invoice-demo-853933-unpaid.pdf')
  })

  it('читает сценарий из прямой ссылки и показывает «Собираем заказ»', () => {
    openAt('?scenario=paid')

    expect(screen.getByTestId('status-title')).toHaveTextContent('Собираем заказ')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('136 766 ₽')
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Оплачен')
    expect(screen.queryByTestId('primary-action')).not.toBeInTheDocument()
    expect(downloadLinks()[0]?.getAttribute('href')).toContain('invoices/invoice-demo-853933-paid.pdf')
  })

  it('меняет подпись eyebrow для полученной и доставленной заявки', () => {
    openAt('?scenario=received')
    expect(screen.getByTestId('status-eyebrow')).toHaveTextContent('Заявка в работе')

    cleanup()
    openAt('?scenario=delivered')
    expect(screen.getByTestId('status-eyebrow')).toHaveTextContent('Заявка завершена')
  })

  it('контрольные точки в диалоге сразу переключают на ключевые состояния', async () => {
    const user = userEvent.setup()
    openAt()

    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    const dialog = screen.getByTestId('scenario-dialog')
    expect(within(dialog).getByTestId('checkpoint-received')).toBeInTheDocument()
    expect(within(dialog).getByTestId('checkpoint-clarification')).toBeInTheDocument()
    expect(within(dialog).getByTestId('checkpoint-offer_ready')).toBeInTheDocument()

    await user.click(within(dialog).getByTestId('checkpoint-clarification'))
    expect(dialog).not.toHaveAttribute('open')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Нужно ваше уточнение')
    expect(window.location.search).toBe('?scenario=clarification')

    // Повторное открытие диалога через «Все состояния» доступно из демо-дока
    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    await user.click(within(screen.getByTestId('scenario-dialog')).getByTestId('checkpoint-offer_ready'))
    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(window.location.search).toBe('?scenario=offer_ready')
  })

  it('закрывает диалог сценариев кнопкой «Закрыть»', async () => {
    const user = userEvent.setup()
    openAt()

    await user.click(screen.getByTestId('open-scenarios'))
    await user.click(within(screen.getByTestId('demo-player')).getByRole('button', { name: 'Все состояния' }))
    const dialog = screen.getByTestId('scenario-dialog')
    expect(dialog).toHaveAttribute('open')

    await user.click(within(dialog).getByRole('button', { name: 'Закрыть' }))
    expect(dialog).not.toHaveAttribute('open')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Заявка получена')
  })
})

describe('Сценарий «Заявка получена»', () => {
  it('не показывает итог, счёт и ссылки на скачивание', () => {
    openAt('?scenario=received')

    expect(screen.getByTestId('status-title')).toHaveTextContent('Заявка получена')
    expect(screen.getByTestId('order-total')).toHaveTextContent('Пока не рассчитан')
    expect(screen.getByTestId('order-fact-total')).toHaveTextContent('Итог пока не рассчитан')
    expect(screen.getByTestId('order-fact-awaiting')).toHaveTextContent('Ожидают подбора: 10')
    expect(screen.queryByTestId('total-forecast')).not.toBeInTheDocument()
    expect(screen.getByTestId('invoice-card')).toHaveTextContent('Счёт ещё не сформирован')
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Счёт не выставлен')
    expect(screen.getAllByTestId('item-pending')).toHaveLength(10)
    expect(screen.queryByTestId('item-matched')).not.toBeInTheDocument()
    expect(downloadLinks()).toHaveLength(0)
    expect(screen.queryByTestId('mobile-action-bar')).not.toBeInTheDocument()
  })
})

describe('Действия покупателя в прототипе', () => {
  it('«Оплатить счёт» открывает диалог и показывает состояние после оплаты', async () => {
    const user = userEvent.setup()
    openAt('?scenario=offer_ready')

    await user.click(screen.getByTestId('primary-action'))
    const payDialog = screen.getByTestId('pay-dialog')
    expect(payDialog).toHaveAttribute('open')
    expect(within(payDialog).getByRole('heading', { name: 'Оплата в прототипе не подключена' })).toBeInTheDocument()

    await user.click(within(payDialog).getByTestId('confirm-demo-payment'))

    expect(payDialog).not.toHaveAttribute('open')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Собираем заказ')
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Оплачен')
    expect(screen.getByTestId('toast')).toHaveTextContent('Реальный платёж не проводился')
    expect(downloadLinks()[0]?.getAttribute('href')).toContain('invoices/invoice-demo-853933-paid.pdf')
    expect(window.location.search).toBe('?scenario=paid')
  })

  it('в «Нужно уточнение» подтверждение покупателя приводит к готовому предложению', async () => {
    const user = userEvent.setup()
    openAt('?scenario=clarification')

    expect(screen.getByTestId('status-title')).toHaveTextContent('Нужно ваше уточнение')
    expect(screen.getByTestId('primary-action')).toHaveTextContent('Подтвердить вариант')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('131 786 ₽')

    // Сводка и формула итога объясняют, что вариант ещё не в сумме
    expect(screen.getByTestId('order-fact-proposed')).toHaveTextContent('Ждут подтверждения: 1')
    expect(screen.getByTestId('order-fact-action')).toHaveTextContent('Нужно ваше действие')
    expect(plain(screen.getByTestId('total-forecast').textContent)).toContain(
      'После подтверждения варианта 131 786 ₽ + 4 980 ₽ = 136 766 ₽',
    )
    expect(plain(screen.getByTestId('potential-total').textContent)).toBe('136 766 ₽')
    // В уточнении у позиции 10 уже есть цена — подпись не должна говорить «без цены»
    expect(screen.getByTestId('pending-breakdown')).toHaveTextContent(
      '1 позиция ждёт подтверждения — не входит в итог',
    )
    expect(screen.getByTestId('pending-breakdown')).not.toHaveTextContent('без цены')

    // В карточке позиции покупатель видит вариант, который ему предлагают подтвердить
    const proposed = screen.getAllByTestId('item-proposed')
    expect(proposed).toHaveLength(1)
    const proposedCard = proposed[0]!
    expect(proposedCard).toHaveTextContent('Вариант на подтверждении')
    expect(proposedCard).toHaveTextContent('Арт. DEMO-010')
    expect(proposedCard).toHaveTextContent('Тройник ПВХ для наружной канализации DN160/110, 45°')
    expect(plain(proposedCard.textContent)).toContain('1 245 ₽')
    expect(plain(proposedCard.textContent)).toContain('4 980 ₽')
    expect(proposedCard).toHaveTextContent('не входит в итог')
    expect(screen.queryByTestId('item-pending')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('primary-action'))

    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('136 766 ₽')
    expect(screen.getByTestId('payment-status')).toHaveTextContent('Ожидает оплаты')
    expect(screen.getByTestId('toast')).toHaveTextContent('ответ покупателя принят')
    expect(plain(screen.getByTestId('toast').textContent)).toContain('131 786 ₽ → 136 766 ₽')
    expect(screen.queryByTestId('total-forecast')).not.toBeInTheDocument()
    expect(screen.getByTestId('order-fact-all-done')).toHaveTextContent('Все оценены')
    expect(screen.getByTestId('invoice-scope')).toHaveTextContent(
      'В счёт включены все 10 позиций',
    )
    expect(window.location.search).toBe('?scenario=offer_ready')
  })

  it('закреплённая мобильная панель предлагает главное действие текущего состояния', async () => {
    const user = userEvent.setup()
    openAt('?scenario=clarification')

    const bar = screen.getByTestId('mobile-action-bar')
    const barAction = within(bar).getByTestId('bar-primary-action')
    expect(barAction).toHaveTextContent('Подтвердить вариант')
    expect(bar.querySelector('[data-download-invoice]')).toBeInTheDocument()

    await user.click(barAction)
    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(within(screen.getByTestId('mobile-action-bar')).getByTestId('bar-primary-action')).toHaveTextContent('Оплатить счёт')
  })

  it('«Задать вопрос менеджеру» открывает информационный диалог', async () => {
    const user = userEvent.setup()
    openAt('?scenario=clarification')

    await user.click(screen.getByTestId('secondary-action'))
    const dialog = screen.getByTestId('manager-dialog')
    expect(dialog).toHaveAttribute('open')

    await user.click(within(dialog).getByTestId('close-manager-dialog'))
    expect(dialog).not.toHaveAttribute('open')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Нужно ваше уточнение')
  })
})


/* -------------------------------------------------------------------------- */
/*  Режим стенда: живая заявка из REST API                                    */
/* -------------------------------------------------------------------------- */

function liveFixture(): ApiOrderResponse {
  return {
    order: {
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
    },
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

function setLiveApi(enabled: boolean) {
  const target = window as Window & { __ORDER_API_BASE__?: string }
  if (enabled) target.__ORDER_API_BASE__ = 'api'
  else delete target.__ORDER_API_BASE__
}

function jsonResponse(response: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => response,
  } as unknown as Response
}

function mockApi(response: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(response))
}

describe('Режим стенда: заявка из API', () => {
  beforeEach(() => setLiveApi(true))
  afterEach(() => setLiveApi(false))

  it('без ?scenario= загружает живую заявку из API и показывает данные из CRM', async () => {
    const live = liveFixture()
    // В CRM подобрали 10-ю позицию по цене 2 000 ₽ (200000 коп.) и перевели заявку к решению
    const tenth = live.order.items.find((item) => item.id === 10)!
    tenth.status = 'matched'
    tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 200000
    tenth.lineTotalKopecks = 800000
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    live.order.stage = 'awaiting_decision'
    live.order.paymentState = 'awaiting_payment'
    live.order.payer.name = 'ООО «Ромашка»'
    live.status = {
      stage: 'awaiting_decision',
      stageLabel: 'Ждём вашего решения',
      paymentState: 'awaiting_payment',
      paymentLabel: 'Ожидает оплаты',
      effectiveScenario: 'offer_ready',
    }
    live.invoice = {
      ...live.invoice,
      kind: 'final',
      title: 'Счёт на оплату',
      fileUrl: 'invoices/invoice-demo-853933-unpaid.pdf',
      fileName: 'invoice-demo-853933-unpaid.pdf',
      paymentState: 'awaiting_payment',
      paymentLabel: 'Ожидает оплаты',
    }
    live.summary = {
      itemsCount: 10,
      matchedCount: 10,
      pendingCount: 0,
      proposedCount: 0,
      totalKopecks: 13978600,
      totalFinal: true,
    }
    const fetchSpy = mockApi(live)

    openAt()

    await waitFor(() => {
      expect(plain(screen.getByTestId('order-total').textContent)).toBe('139 786 ₽')
    })
    expect(fetchSpy).toHaveBeenCalledWith('api/orders/853933', expect.anything())
    expect(document.getElementById('top')).toHaveAttribute('data-live', 'true')
    expect(document.getElementById('top')).toHaveAttribute('data-scenario', 'offer_ready')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(screen.getByTestId('payer-name')).toHaveTextContent('ООО «Ромашка»')
    expect(screen.getAllByTestId('item-matched')).toHaveLength(10)
    expect(plain(screen.getByTestId('action-banner').textContent)).toContain('139 786 ₽')
    expect(downloadLinks()[0]?.getAttribute('href')).toContain('invoices/invoice-demo-853933-unpaid.pdf')

    // На стенде видны признаки живых данных и ссылки на инструменты
    expect(screen.getByTestId('live-badge')).toHaveTextContent('Live API')
    expect(screen.getByTestId('live-updated')).toHaveTextContent('обновлено')
    expect(screen.getByTestId('footer-api-link')).toHaveAttribute('href', 'api/orders/853933')
    expect(screen.getByTestId('footer-crm-link')).toHaveAttribute('href', './admin/')
    expect(screen.getByTestId('footer-docs-link')).toHaveAttribute('href', './docs')
    expect(screen.queryByTestId('footer-stand-link')).not.toBeInTheDocument()
  })

  it('если API стенда недоступен, показывает предупреждение и позволяет повторить запрос', async () => {
    const user = userEvent.setup()
    const live = liveFixture()
    live.order.payer.name = 'ООО «Ромашка»'
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('API down'))

    openAt()
    await waitFor(() => expect(screen.getByTestId('api-notice')).toBeInTheDocument())
    expect(screen.getByTestId('api-notice')).toHaveTextContent(
      'Не удалось загрузить заявку из API — показаны встроенные демо-данные.',
    )
    expect(document.getElementById('top')).toHaveAttribute('data-live', 'false')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('131 786 ₽')

    fetchSpy.mockResolvedValueOnce(jsonResponse(live))
    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    await waitFor(() => expect(document.getElementById('top')).toHaveAttribute('data-live', 'true'))
    expect(screen.queryByTestId('api-notice')).not.toBeInTheDocument()
    expect(screen.getByTestId('payer-name')).toHaveTextContent('ООО «Ромашка»')
  })

  it('в live-режиме периодически обновляет заявку, пока вкладка открыта', async () => {
    vi.useFakeTimers()
    try {
      const live = liveFixture()
      const fetchSpy = mockApi(live)
      openAt()
      await act(async () => {
        await Promise.resolve()
      })
      expect(fetchSpy).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('показывает уведомление, когда заявка обновилась из API во время опроса', async () => {
    vi.useFakeTimers()
    try {
      const live = liveFixture()
      const fetchSpy = mockApi(live)
      openAt()
      await act(async () => {
        await Promise.resolve()
      })

      const updated = structuredClone(live)
      updated.meta.version = 2
      updated.meta.updatedAt = '2026-12-23T10:05:00.000Z'
      updated.summary.totalKopecks = 13978600
      fetchSpy.mockResolvedValue(jsonResponse(updated))

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      await act(async () => {
        await Promise.resolve()
      })

      const toast = screen.getByTestId('toast')
      expect(toast).toHaveTextContent('Заявка обновлена из CRM · версия 2')
      expect(plain(toast.textContent)).toContain('итог 131 786 ₽ → 139 786 ₽')

      // Заявка без подобранных позиций: в тосте не должно быть «итог → 0 ₽»
      const pendingOnly = structuredClone(updated)
      pendingOnly.meta.version = 3
      pendingOnly.meta.updatedAt = '2026-12-23T10:10:00.000Z'
      pendingOnly.order.items = pendingOnly.order.items.map((item) => ({
        ...item,
        status: 'pending' as const,
        supplierName: null,
        supplierSku: null,
        unitPriceKopecks: null,
        lineTotalKopecks: null,
        shippingEta: null,
      }))
      pendingOnly.summary = {
        ...pendingOnly.summary,
        matchedCount: 0,
        pendingCount: 10,
        totalKopecks: 0,
        totalFinal: false,
      }
      fetchSpy.mockResolvedValue(jsonResponse(pendingOnly))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      await act(async () => {
        await Promise.resolve()
      })
      const nextToast = screen.getByTestId('toast')
      expect(nextToast).toHaveTextContent('Заявка обновлена из CRM · версия 3')
      expect(plain(nextToast.textContent)).toContain('итог 139 786 ₽ → не рассчитан')
    } finally {
      vi.useRealTimers()
    }
  })

  it('в live-режиме диалог оплаты не уводит в демо-сценарий, а подсказывает API', async () => {
    const user = userEvent.setup()
    const live = liveFixture()
    const tenth = live.order.items.find((item) => item.id === 10)!
    tenth.status = 'matched'
    tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 124500
    tenth.lineTotalKopecks = 498000
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    live.order.stage = 'awaiting_decision'
    live.order.paymentState = 'awaiting_payment'
    live.status = { ...live.status, stage: 'awaiting_decision', paymentState: 'awaiting_payment', effectiveScenario: 'offer_ready' }
    live.invoice = { ...live.invoice, kind: 'final', fileUrl: 'invoices/invoice-demo-853933-unpaid.pdf', fileName: 'invoice-demo-853933-unpaid.pdf' }
    mockApi(live)

    openAt()
    await waitFor(() => expect(document.getElementById('top')).toHaveAttribute('data-live', 'true'))
    await waitFor(() => expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения'))

    await user.click(screen.getByTestId('primary-action'))
    const dialog = screen.getByTestId('pay-dialog')
    expect(dialog).toHaveAttribute('open')
    expect(dialog).toHaveTextContent('PATCH /api/orders/853933')
    expect(within(dialog).queryByTestId('confirm-demo-payment')).not.toBeInTheDocument()

    await user.click(within(dialog).getByTestId('close-live-pay-dialog'))
    expect(dialog).not.toHaveAttribute('open')
    // Остаёмся в live-режиме на той же заявке, без демо-параметра в адресе
    expect(window.location.search).toBe('')
    expect(document.getElementById('top')).toHaveAttribute('data-live', 'true')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
  })

  it('в live-режиме «Подтвердить вариант» показывает подсказку про CRM/API и не меняет данные на демо', async () => {
    const user = userEvent.setup()
    const live = liveFixture()
    const tenth = live.order.items.find((item) => item.id === 10)!
    tenth.status = 'proposed'
    tenth.supplierName = 'Тройник ПВХ для наружной канализации DN160/110, 45°'
    tenth.supplierSku = 'DEMO-010'
    tenth.unitPriceKopecks = 124500
    tenth.lineTotalKopecks = 498000
    tenth.shippingEta = '5-7 рабочих дней после оплаты'
    live.status = { ...live.status, effectiveScenario: 'clarification' }
    live.summary = { ...live.summary, pendingCount: 0, proposedCount: 1 }
    mockApi(live)

    openAt()
    await waitFor(() => expect(document.getElementById('top')).toHaveAttribute('data-live', 'true'))
    await waitFor(() => expect(screen.getByTestId('status-title')).toHaveTextContent('Нужно ваше уточнение'))
    expect(screen.getAllByTestId('item-proposed')).toHaveLength(1)
    expect(document.getElementById('top')).toHaveAttribute('data-scenario', 'clarification')

    await user.click(screen.getByTestId('primary-action'))

    expect(screen.getByTestId('toast')).toHaveTextContent('CRM или через API')
    expect(window.location.search).toBe('')
    expect(document.getElementById('top')).toHaveAttribute('data-live', 'true')
    expect(screen.getByTestId('status-title')).toHaveTextContent('Нужно ваше уточнение')
  })

  it('явный ?scenario= игнорирует API и показывает демо-сценарий; логотип ведёт на базовый адрес', async () => {
    const live = liveFixture()
    live.order.stage = 'received'
    live.order.paymentState = 'not_billed'
    live.status = { ...live.status, stage: 'received', paymentState: 'not_billed', effectiveScenario: 'received' }
    const fetchSpy = mockApi(live)

    openAt('?scenario=offer_ready')

    expect(screen.getByTestId('status-title')).toHaveTextContent('Ждём вашего решения')
    expect(plain(screen.getByTestId('order-total').textContent)).toBe('136 766 ₽')
    expect(document.getElementById('top')).toHaveAttribute('data-live', 'false')
    expect(fetchSpy).not.toHaveBeenCalled()

    const home = screen.getByRole('link', { name: /Снабком.*к заявке/ })
    expect(home).toHaveAttribute('href', './')
  })
})
