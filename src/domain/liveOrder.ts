/**
 * Режим «стенд»: кабинет получает заявку из REST API (GET /api/orders/853933)
 * вместо встроенных демо-сценариев. View-модель собирается из данных API,
 * а тексты статусов/действий подставляются динамически — они не должны
 * ссылаться на зашитые номера позиций и суммы, если данные изменили в CRM.
 */
import { formatEta, formatRub, pluralRu } from './money'
import {
  PAYMENT_VIEWS,
  buildItemsSummary,
  buildProgress,
  tidyName,
  type InvoiceView,
  type OrderItemView,
  type OrderView,
  type ProposedOfferView,
  type StepView,
} from './orderView'
import {
  PROCESSING_STEPS,
  SCENARIOS,
  type InvoiceKind,
  type PaymentState,
  type ScenarioAction,
  type ScenarioId,
  type StageId,
} from './scenarios'
import type { BaseOrder, Payer } from './types'

/* -------------------------------------------------------------------------- */
/*  Контракт ответа API стенда                                                */
/* -------------------------------------------------------------------------- */

export type ApiItemStatus = 'matched' | 'pending' | 'proposed'

export interface ApiOrderItem {
  id: number
  clientName: string
  supplierName: string | null
  supplierSku: string | null
  quantity: number
  unit: string
  unitPriceKopecks: number | null
  lineTotalKopecks: number | null
  shippingEta: string | null
  status: ApiItemStatus
}

export interface ApiOrderDocument {
  number: string
  stage: StageId
  paymentState: PaymentState
  payer: {
    name: string
    inn: string
    kpp: string
    address: string
    email: string
  }
  items: ApiOrderItem[]
}

export interface ApiOrderResponse {
  order: ApiOrderDocument
  summary: {
    itemsCount: number
    matchedCount: number
    pendingCount: number
    proposedCount: number
    totalKopecks: number
    totalFinal: boolean
  }
  status: {
    stage: StageId
    stageLabel: string
    paymentState: PaymentState
    paymentLabel: string
    effectiveScenario: string
  }
  invoice: {
    kind: InvoiceKind
    number: string | null
    title: string
    fileUrl: string | null
    fileName: string | null
    paymentState: PaymentState
    paymentLabel: string
    staticFile: boolean
    note: string
  }
  meta: {
    version: number
    createdAt: string
    updatedAt: string
  }
}

/* -------------------------------------------------------------------------- */
/*  Маппинг позиций и шагов                                                   */
/* -------------------------------------------------------------------------- */

const NBSP = '\u00A0'

function positions(count: number): string {
  return `${count}${NBSP}${pluralRu(count, ['позиция', 'позиции', 'позиций'])}`
}

function toItemView(item: ApiOrderItem): OrderItemView {
  const clientName = tidyName(item.clientName)
  const eta = formatEta(item.shippingEta)

  if (item.status === 'matched') {
    const unitPrice = item.unitPriceKopecks ?? 0
    return {
      id: item.id,
      clientName,
      quantity: item.quantity,
      unit: item.unit,
      status: 'matched',
      supplierName: item.supplierName === null ? null : tidyName(item.supplierName),
      supplierSku: item.supplierSku,
      unitPriceKopecks: unitPrice,
      lineTotalKopecks: unitPrice * item.quantity,
      shippingEta: eta,
      proposedOffer: null,
    }
  }

  const pending: OrderItemView = {
    id: item.id,
    clientName,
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

  if (item.status === 'proposed' && item.supplierName && item.unitPriceKopecks !== null) {
    const proposedOffer: ProposedOfferView = {
      supplierName: tidyName(item.supplierName),
      supplierSku: item.supplierSku ?? '—',
      unitPriceKopecks: item.unitPriceKopecks,
      lineTotalKopecks: item.unitPriceKopecks * item.quantity,
      shippingEta: eta ?? '',
    }
    return { ...pending, proposedOffer }
  }

  return pending
}

function buildSteps(stage: StageId): { steps: StepView[]; stageIndex: number } {
  const rawIndex = PROCESSING_STEPS.findIndex((step) => step.id === stage)
  const stageIndex = rawIndex === -1 ? 0 : rawIndex
  const steps: StepView[] = PROCESSING_STEPS.map((step, index) => ({
    id: step.id,
    shortLabel: step.shortLabel,
    title: step.title,
    state: index < stageIndex ? 'done' : index === stageIndex ? 'current' : 'upcoming',
  }))
  return { steps, stageIndex }
}

/* -------------------------------------------------------------------------- */
/*  Динамические тексты для живых данных                                      */
/* -------------------------------------------------------------------------- */

interface CopyContext {
  totalCount: number
  matchedCount: number
  pendingItems: OrderItemView[]
  proposedItems: OrderItemView[]
  totalKopecks: number
  proposedKopecks: number
  futureTotalKopecks: number
  pendingUnproposedCount: number
  invoiceNumber: string | null
}

function joinNames(items: OrderItemView[]): string {
  return items.map((item) => `«${item.clientName}»`).join(', ')
}

function proposedItemsText(items: OrderItemView[]): string {
  return items
    .map((item) => {
      const offer = item.proposedOffer!
      return `по позиции ${item.id} «${item.clientName}» найден аналог: «${offer.supplierName}», ${formatRub(offer.unitPriceKopecks)} × ${item.quantity}${NBSP}${item.unit} = ${formatRub(offer.lineTotalKopecks)}, отгрузка ${offer.shippingEta}`
    })
    .join('; ')
}

function buildAction(scenarioId: ScenarioId, ctx: CopyContext): ScenarioAction {
  const base = SCENARIOS[scenarioId].content.action

  if (scenarioId === 'clarification' && ctx.proposedItems.length > 0) {
    const tail =
      ctx.pendingUnproposedCount > 0
        ? `Ещё ${ctx.pendingUnproposedCount} ${pluralRu(ctx.pendingUnproposedCount, ['позиция ждёт', 'позиции ждут', 'позиций ждут'])} подбора — итог может измениться.`
        : ''
    const raw =
      ctx.proposedItems.length === 1
        ? `По позиции ${ctx.proposedItems[0]!.id} ${proposedItemsText(ctx.proposedItems)}. Подтвердите вариант — и он войдёт в счёт: итог${tail ? ' по подтверждённым позициям' : ''} составит ${formatRub(ctx.futureTotalKopecks)}.${tail ? ` ${tail}` : ''}`
        : `По позициям ${ctx.proposedItems.map((item) => item.id).join(', ')} найден вариант на ${formatRub(ctx.proposedKopecks)}: ${proposedItemsText(ctx.proposedItems)}. Подтвердите варианты — и они войдут в счёт: итог${tail ? ' по подтверждённым позициям' : ''} составит ${formatRub(ctx.futureTotalKopecks)}.${tail ? ` ${tail}` : ''}`
    return { ...base, text: raw.charAt(0).toUpperCase() + raw.slice(1) }
  }

  if (scenarioId === 'offer_ready') {
    return {
      ...base,
      text: `Проверьте предложение и оплатите счёт № ${ctx.invoiceNumber ?? 'DEMO-853933'} на ${formatRub(ctx.totalKopecks)}. После оплаты заявка перейдёт в статус «Собираем заказ».`,
    }
  }

  return base
}

function buildTotalNote(scenarioId: ScenarioId, ctx: CopyContext): string {
  switch (scenarioId) {
    case 'received':
      return SCENARIOS.received.content.totalNote

    case 'matching': {
      if (ctx.pendingItems.length === 0) return SCENARIOS.matching.content.totalNote
      const one = ctx.pendingItems.length === 1
      return `В расчёт вошли ${ctx.matchedCount} из ${ctx.totalCount} ${pluralRu(ctx.totalCount, ['позиции', 'позиций', 'позиций'])}. ${one ? 'Позиция' : 'Позиции'} ${joinNames(ctx.pendingItems)} пока ${one ? 'не оценена и не входит' : 'не оценены и не входят'} в сумму. После ${one ? 'её подбора' : 'их подбора'} итог может измениться — мы покажем обновлённую сумму и новый счёт.`
    }

    case 'clarification': {
      if (ctx.proposedItems.length === 0) return SCENARIOS.clarification.content.totalNote
      const prefix =
        ctx.matchedCount > 0
          ? `В расчёт вошли ${ctx.matchedCount} из ${ctx.totalCount} ${pluralRu(ctx.totalCount, ['позиции', 'позиций', 'позиций'])}.`
          : 'Пока ни одна позиция не входит в итог.'
      const where =
        ctx.proposedItems.length === 1
          ? `По позиции ${ctx.proposedItems[0]!.id}`
          : `По позициям ${ctx.proposedItems.map((item) => item.id).join(', ')}`
      const ending =
        ctx.pendingUnproposedCount > 0
          ? `После подтверждения итог по подтверждённым позициям составит ${formatRub(ctx.futureTotalKopecks)}, а ещё ${ctx.pendingUnproposedCount} ${pluralRu(ctx.pendingUnproposedCount, ['позиция ждёт', 'позиции ждут', 'позиций ждут'])} подбора.`
          : `После подтверждения итог составит ${formatRub(ctx.futureTotalKopecks)}, а счёт станет окончательным.`
      return `${prefix} ${where} найдено предложение на ${formatRub(ctx.proposedKopecks)}, но оно войдёт в итог только после вашего подтверждения. ${ending}`
    }

    default:
      return `Все ${positions(ctx.totalCount)} подобраны и оценены. Сумма окончательная и совпадает со счётом № ${ctx.invoiceNumber ?? 'DEMO-853933'}.`
  }
}

function buildStatusLead(scenarioId: ScenarioId, ctx: CopyContext): string {
  if (scenarioId === 'clarification') {
    const matchedPart =
      ctx.matchedCount > 0 ? `Остальные ${positions(ctx.matchedCount)} уже подобраны, а ` : ''
    const proposedPart =
      ctx.proposedItems.length === 1
        ? `по позиции ${ctx.proposedItems[0]!.id} уже есть найденный вариант — он показан в списке ниже.`
        : `по позициям ${ctx.proposedItems.map((item) => item.id).join(', ')} уже есть найденные варианты — они показаны в списке ниже.`
    const proposedSentence = matchedPart
      ? proposedPart
      : proposedPart.charAt(0).toUpperCase() + proposedPart.slice(1)
    const need =
      ctx.proposedItems.length === 1 ? 'по одной позиции' : 'по нескольким позициям'
    return `Подбор почти завершён, но ${need} менеджеру нужен ваш ответ. ${matchedPart}${proposedSentence}`
  }

  if (scenarioId === 'offer_ready') {
    return `Все ${positions(ctx.totalCount)} подобраны, предложение и счёт готовы. Проверьте состав, сроки и сумму — и оплатите счёт, чтобы мы начали собирать заказ.`
  }

  return SCENARIOS[scenarioId].content.statusLead
}

function buildWhatNext(scenarioId: ScenarioId, ctx: CopyContext): string {
  if (scenarioId === 'matching' && ctx.pendingItems.length > 1) {
    return 'Когда подберём оставшиеся позиции, итог и счёт обновятся, и вам останется проверить предложение и оплатить его.'
  }
  return SCENARIOS[scenarioId].content.whatNext
}

function buildInvoice(response: ApiOrderResponse): InvoiceView {
  const payment = PAYMENT_VIEWS[response.order.paymentState]
  const invoice = response.invoice
  const available = invoice.kind !== 'none' && Boolean(invoice.fileUrl)

  return {
    kind: invoice.kind,
    available,
    title: invoice.title,
    description: available ? null : invoice.note,
    number: invoice.number,
    meta: available ? 'PDF · 1 страница' : null,
    url: invoice.fileUrl,
    fileName: invoice.fileName,
    payment,
  }
}

/* -------------------------------------------------------------------------- */
/*  Сборка view-модели из ответа API                                          */
/* -------------------------------------------------------------------------- */

/**
 * Строит OrderView по ответу стенда. Если API вернул незнакомое состояние,
 * используется ближайший сценарий по этапу обработки.
 */
export function buildOrderViewFromApi(baseOrder: BaseOrder, response: ApiOrderResponse): OrderView {
  const { order } = response
  const scenarioId: ScenarioId = SCENARIOS[response.status.effectiveScenario as ScenarioId]
    ? (response.status.effectiveScenario as ScenarioId)
    : order.stage === 'received'
      ? 'received'
      : order.stage === 'matching'
        ? 'matching'
        : order.stage === 'awaiting_decision'
          ? 'offer_ready'
          : order.stage === 'assembling'
            ? 'paid'
            : order.stage === 'shipped'
              ? 'shipped'
              : 'delivered'

  const definition = SCENARIOS[scenarioId]
  const items = order.items.map(toItemView)
  const matchedItems = items.filter((item) => item.status === 'matched')
  const pendingItems = items.filter((item) => item.status !== 'matched')
  const proposedItems = pendingItems.filter((item) => item.proposedOffer !== null)
  const matchedCount = matchedItems.length
  const pendingCount = pendingItems.length
  const totalCount = items.length
  const totalKopecks = matchedItems.reduce((sum, item) => sum + (item.lineTotalKopecks ?? 0), 0)
  const proposedKopecks = proposedItems.reduce(
    (sum, item) => sum + (item.proposedOffer?.lineTotalKopecks ?? 0),
    0,
  )
  const totalFinal = matchedCount > 0 && pendingCount === 0

  const copyContext: CopyContext = {
    totalCount,
    matchedCount,
    pendingItems,
    proposedItems,
    totalKopecks,
    proposedKopecks,
    futureTotalKopecks: totalKopecks + proposedKopecks,
    pendingUnproposedCount: pendingItems.length - proposedItems.length,
    invoiceNumber: response.invoice.number,
  }

  const { steps, stageIndex } = buildSteps(order.stage)
  const progress =
    order.stage === 'matching' && pendingCount > 0
      ? buildProgress(matchedCount, pendingItems)
      : { showProgress: false, progressLabel: null, progressValue: null, progressRemaining: null }

  const payer: Payer = {
    name: order.payer.name,
    inn: order.payer.inn,
    kpp: order.payer.kpp,
    address: order.payer.address,
    email: order.payer.email,
    isFictional: true,
    note: '',
  }

  return {
    scenarioId,
    orderNumber: order.number || baseOrder.number,
    payer,
    items,
    matchedItems,
    pendingItems,
    totalCount,
    matchedCount,
    pendingCount,
    totalKopecks: matchedCount > 0 ? totalKopecks : null,
    proposedExtraKopecks: proposedKopecks,
    potentialTotalKopecks:
      proposedKopecks > 0
        ? totalKopecks + proposedKopecks
        : matchedCount > 0
          ? totalKopecks
          : null,
    totalFinal,
    totalTitle: definition.content.totalTitle,
    totalBadge: definition.content.totalBadge,
    totalBadgeTone: totalFinal ? (order.paymentState === 'paid' ? 'green' : 'forest') : 'amber',
    totalNote: buildTotalNote(scenarioId, copyContext),
    itemsSummary: buildItemsSummary(totalCount, matchedCount, pendingItems),
    stage: order.stage,
    stageIndex,
    steps,
    statusTitle: definition.content.statusTitle,
    statusLead: buildStatusLead(scenarioId, copyContext),
    whatNext: buildWhatNext(scenarioId, copyContext),
    action: buildAction(scenarioId, copyContext),
    ...progress,
    invoice: buildInvoice(response),
  }
}
