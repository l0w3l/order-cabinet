import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'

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
    expect(screen.getByTestId('primary-action')).toHaveTextContent('Оплатить счёт')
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
    expect(window.location.search).toBe('?scenario=offer_ready')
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
