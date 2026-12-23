import { DEMO_OFFER, DEMO_OFFER_ITEM_ID } from '../data/demoOffer'
import { formatEta, pluralRu } from './money'
import {
  PROCESSING_STEPS,
  SCENARIOS,
  type InvoiceKind,
  type ItemsMode,
  type PaymentState,
  type ScenarioAction,
  type ScenarioId,
  type StageId,
} from './scenarios'
import type { BaseItemStatus, BaseOrder, BaseOrderItem, Payer } from './types'

/* -------------------------------------------------------------------------- */
/*  Файлы счетов (лежат в public/invoices и копируются в сборку как есть)     */
/* -------------------------------------------------------------------------- */

export const INVOICE_FILES = {
  /** Приложенный учебный счёт из материалов: 9 позиций, 131 786,00 ₽. */
  preliminary: {
    url: 'invoices/invoice-demo.pdf',
    fileName: 'invoice-demo.pdf',
  },
  /** Сгенерированный учебный счёт для сценариев с 10 подобранными позициями. */
  finalUnpaid: {
    url: 'invoices/invoice-demo-853933-unpaid.pdf',
    fileName: 'invoice-demo-853933-unpaid.pdf',
  },
  finalPaid: {
    url: 'invoices/invoice-demo-853933-paid.pdf',
    fileName: 'invoice-demo-853933-paid.pdf',
  },
} as const

/* -------------------------------------------------------------------------- */
/*  View-модель                                                               */
/* -------------------------------------------------------------------------- */

/** Предложение поставщика, которое менеджер нашёл, но покупатель ещё не подтвердил. */
export interface ProposedOfferView {
  supplierName: string
  supplierSku: string
  unitPriceKopecks: number
  lineTotalKopecks: number
  shippingEta: string
}

export interface OrderItemView {
  id: number
  clientName: string
  quantity: number
  unit: string
  status: BaseItemStatus
  supplierName: string | null
  supplierSku: string | null
  unitPriceKopecks: number | null
  lineTotalKopecks: number | null
  /** Срок отгрузки, приведённый к типографскому виду («2–3 рабочих дня после оплаты»). */
  shippingEta: string | null
  /**
   * Вариант, который ждёт подтверждения покупателя (сценарий «Нужно уточнение»).
   * Показывается в карточке позиции, но не входит в итог и счёт до подтверждения.
   */
  proposedOffer: ProposedOfferView | null
}

export type Tone = 'neutral' | 'amber' | 'green'

export interface PaymentView {
  state: PaymentState
  label: string
  tone: Tone
  note: string
}

export interface InvoiceView {
  kind: InvoiceKind
  /** Есть ли готовый PDF, который можно скачать. */
  available: boolean
  title: string
  /** Пояснение для состояния, когда счёта ещё нет. */
  description: string | null
  number: string | null
  meta: string | null
  url: string | null
  fileName: string | null
  payment: PaymentView
}

export interface StepView {
  id: StageId
  shortLabel: string
  title: string
  state: 'done' | 'current' | 'upcoming'
}

export interface OrderView {
  scenarioId: ScenarioId
  orderNumber: string
  payer: Payer
  items: OrderItemView[]
  matchedItems: OrderItemView[]
  pendingItems: OrderItemView[]
  totalCount: number
  matchedCount: number
  pendingCount: number
  /** Итог по оценённым позициям; null, если ещё ничего не оценено. */
  totalKopecks: number | null
  /** Сумма вариантов, которые ждут подтверждения и пока не входят в итог. */
  proposedExtraKopecks: number
  /** Итог, каким он станет после подтверждения всех найденных вариантов. */
  potentialTotalKopecks: number | null
  /** true, когда все позиции оценены и итог окончательный. */
  totalFinal: boolean
  totalTitle: string
  totalBadge: string | null
  totalBadgeTone: Tone | 'forest'
  totalNote: string
  itemsSummary: string
  stage: StageId
  stageIndex: number
  steps: StepView[]
  statusTitle: string
  statusLead: string
  whatNext: string
  action: ScenarioAction
  showProgress: boolean
  progressLabel: string | null
  progressValue: number | null
  progressRemaining: string | null
  invoice: InvoiceView
}

/* -------------------------------------------------------------------------- */
/*  Копирайт для оплаты и счетов                                              */
/* -------------------------------------------------------------------------- */

export const PAYMENT_VIEWS: Record<PaymentState, PaymentView> = {
  not_billed: {
    state: 'not_billed',
    label: 'Счёт не выставлен',
    tone: 'neutral',
    note: 'Оплата не требуется: счёт ещё не выставлен.',
  },
  preliminary_unpaid: {
    state: 'preliminary_unpaid',
    label: 'Не оплачен',
    tone: 'neutral',
    note: 'Счёт предварительный: оплата откроется, когда все позиции будут подобраны.',
  },
  awaiting_payment: {
    state: 'awaiting_payment',
    label: 'Ожидает оплаты',
    tone: 'amber',
    note: 'Оплатите счёт, чтобы мы начали собирать заказ.',
  },
  paid: {
    state: 'paid',
    label: 'Оплачен',
    tone: 'green',
    note: 'Оплата получена. Спасибо!',
  },
}

/* -------------------------------------------------------------------------- */
/*  Сборка представления                                                      */
/* -------------------------------------------------------------------------- */

const NBSP = '\u00A0'

/**
 * Типографская правка названий: единица измерения не отрывается от числа
 * при переносе строки («3000 мм», «3 м»). Исходные данные при этом не меняются.
 */
export function tidyName(value: string): string {
  return value.replace(/(\d)\s+(мм|м|шт\.)(?=$|[\s,.)])/g, `$1${NBSP}$2`)
}

function toItemView(item: BaseOrderItem): OrderItemView {
  return {
    id: item.id,
    clientName: tidyName(item.clientName),
    quantity: item.quantity,
    unit: item.unit,
    status: item.status,
    supplierName: item.supplierName === null ? null : tidyName(item.supplierName),
    supplierSku: item.supplierSku,
    unitPriceKopecks: item.unitPriceKopecks,
    lineTotalKopecks: item.lineTotalKopecks,
    shippingEta: formatEta(item.shippingEta),
    proposedOffer: null,
  }
}

function toPendingItemView(item: BaseOrderItem): OrderItemView {
  return {
    id: item.id,
    clientName: tidyName(item.clientName),
    quantity: item.quantity,
    unit: item.unit,
    status: 'pending',
    supplierName: null,
    supplierSku: null,
    unitPriceKopecks: null,
    lineTotalKopecks: null,
    shippingEta: null,
    proposedOffer: null,
  }
}

function withDemoOffer(item: BaseOrderItem): OrderItemView {
  return {
    id: item.id,
    clientName: tidyName(item.clientName),
    quantity: item.quantity,
    unit: item.unit,
    status: 'matched',
    supplierName: tidyName(DEMO_OFFER.supplierName),
    supplierSku: DEMO_OFFER.supplierSku,
    unitPriceKopecks: DEMO_OFFER.unitPriceKopecks,
    lineTotalKopecks: DEMO_OFFER.unitPriceKopecks * item.quantity,
    shippingEta: formatEta(DEMO_OFFER.shippingEta),
    proposedOffer: null,
  }
}

/** Позиция ещё не в счёте, но найденный вариант уже показан покупателю на подтверждение. */
function withProposedOffer(item: BaseOrderItem): OrderItemView {
  return {
    ...toPendingItemView(item),
    proposedOffer: {
      supplierName: tidyName(DEMO_OFFER.supplierName),
      supplierSku: DEMO_OFFER.supplierSku,
      unitPriceKopecks: DEMO_OFFER.unitPriceKopecks,
      lineTotalKopecks: DEMO_OFFER.unitPriceKopecks * item.quantity,
      shippingEta: formatEta(DEMO_OFFER.shippingEta) ?? DEMO_OFFER.shippingEta,
    },
  }
}

function buildItems(order: BaseOrder, mode: ItemsMode): OrderItemView[] {
  if (mode === 'all_pending') {
    return order.items.map(toPendingItemView)
  }
  if (mode === 'all_matched') {
    return order.items.map((item) =>
      item.status === 'pending' && item.id === DEMO_OFFER_ITEM_ID
        ? withDemoOffer(item)
        : toItemView(item),
    )
  }
  if (mode === 'base_with_proposal') {
    return order.items.map((item) =>
      item.status === 'pending' && item.id === DEMO_OFFER_ITEM_ID
        ? withProposedOffer(item)
        : toItemView(item),
    )
  }
  return order.items.map(toItemView)
}

function sumLineTotals(items: OrderItemView[]): number {
  return items.reduce((sum, item) => sum + (item.lineTotalKopecks ?? 0), 0)
}

export function buildItemsSummary(
  totalCount: number,
  matchedCount: number,
  pendingItems: OrderItemView[],
): string {
  const positions = `${totalCount} ${pluralRu(totalCount, ['позиция', 'позиции', 'позиций'])}`

  if (matchedCount === 0) {
    return `${positions} ожидают подбора`
  }
  if (pendingItems.length === 0) {
    return `${positions} · все подобраны`
  }

  const proposedCount = pendingItems.filter((item) => item.proposedOffer !== null).length
  const awaitingMatchCount = pendingItems.length - proposedCount

  const parts = [
    positions,
    `${matchedCount} ${pluralRu(matchedCount, ['подобрана', 'подобраны', 'подобрано'])}`,
  ]
  if (awaitingMatchCount > 0) {
    parts.push(
      `${awaitingMatchCount} ${pluralRu(awaitingMatchCount, ['ожидает', 'ожидают', 'ожидают'])} подбора`,
    )
  }
  if (proposedCount > 0) {
    parts.push(`${proposedCount} ${pluralRu(proposedCount, ['ждёт', 'ждут', 'ждут'])} подтверждения`)
  }

  return parts.join(' · ')
}

export function buildProgress(matchedCount: number, pendingItems: OrderItemView[]) {
  const total = matchedCount + pendingItems.length
  const names = pendingItems.map((item) => `«${item.clientName}»`).join(', ')

  let remaining: string
  if (pendingItems.length === 1) {
    remaining = `Осталась 1 позиция — ${names}`
  } else {
    remaining = `Осталось ${pendingItems.length} ${pluralRu(pendingItems.length, ['позиция', 'позиции', 'позиций'])}: ${names}`
  }

  return {
    showProgress: true,
    progressLabel: `Подобрано ${matchedCount} из ${total} ${pluralRu(total, ['позиции', 'позиций', 'позиций'])}`,
    progressValue: total === 0 ? 0 : matchedCount / total,
    progressRemaining: remaining,
  }
}

function buildInvoice(order: BaseOrder, kind: InvoiceKind, payment: PaymentState): InvoiceView {
  const paymentView = PAYMENT_VIEWS[payment]

  if (kind === 'none') {
    return {
      kind,
      available: false,
      title: 'Счёт ещё не сформирован',
      description:
        'Счёт появится после того, как менеджер подберёт товары и подготовит предложение.',
      number: null,
      meta: null,
      url: null,
      fileName: null,
      payment: paymentView,
    }
  }

  const file =
    kind === 'preliminary'
      ? INVOICE_FILES.preliminary
      : payment === 'paid'
        ? INVOICE_FILES.finalPaid
        : INVOICE_FILES.finalUnpaid

  return {
    kind,
    available: true,
    title: kind === 'preliminary' ? 'Предварительный счёт' : 'Счёт на оплату',
    description: null,
    number: order.invoice.number,
    meta: 'PDF · 1 страница',
    url: file.url,
    fileName: file.fileName,
    payment: paymentView,
  }
}

function buildSteps(stage: StageId): { steps: StepView[]; stageIndex: number } {
  const stageIndex = PROCESSING_STEPS.findIndex((step) => step.id === stage)
  const currentIndex = stageIndex === -1 ? 0 : stageIndex

  const steps = PROCESSING_STEPS.map((step, index) => ({
    id: step.id,
    shortLabel: step.shortLabel,
    title: step.title,
    state: index < currentIndex ? ('done' as const) : index === currentIndex ? ('current' as const) : ('upcoming' as const),
  }))

  return { steps, stageIndex: currentIndex }
}

/** Собирает полную view-модель страницы для выбранного сценария. */
export function buildOrderView(order: BaseOrder, scenarioId: ScenarioId): OrderView {
  const definition = SCENARIOS[scenarioId]
  const items = buildItems(order, definition.items)
  const matchedItems = items.filter((item) => item.status === 'matched')
  const pendingItems = items.filter((item) => item.status === 'pending')

  const matchedCount = matchedItems.length
  const pendingCount = pendingItems.length
  const totalCount = items.length
  const totalKopecks = matchedCount > 0 ? sumLineTotals(matchedItems) : null
  const proposedExtraKopecks = pendingItems.reduce(
    (sum, item) => sum + (item.proposedOffer?.lineTotalKopecks ?? 0),
    0,
  )
  const potentialTotalKopecks =
    totalKopecks === null
      ? proposedExtraKopecks > 0
        ? proposedExtraKopecks
        : null
      : totalKopecks + proposedExtraKopecks
  const totalFinal = matchedCount > 0 && pendingCount === 0

  const { steps, stageIndex } = buildSteps(definition.stage)
  const progress =
    definition.stage === 'matching' && pendingCount > 0
      ? buildProgress(matchedCount, pendingItems)
      : { showProgress: false, progressLabel: null, progressValue: null, progressRemaining: null }

  const content = definition.content

  return {
    scenarioId,
    orderNumber: order.number,
    payer: order.payer,
    items,
    matchedItems,
    pendingItems,
    totalCount,
    matchedCount,
    pendingCount,
    totalKopecks,
    proposedExtraKopecks,
    potentialTotalKopecks,
    totalFinal,
    totalTitle: content.totalTitle,
    totalBadge: content.totalBadge,
    totalBadgeTone: totalFinal ? (definition.payment === 'paid' ? 'green' : 'forest') : 'amber',
    totalNote: content.totalNote,
    itemsSummary: buildItemsSummary(totalCount, matchedCount, pendingItems),
    stage: definition.stage,
    stageIndex,
    steps,
    statusTitle: content.statusTitle,
    statusLead: content.statusLead,
    whatNext: content.whatNext,
    action: content.action,
    ...progress,
    invoice: buildInvoice(order, definition.invoiceKind, definition.payment),
  }
}
