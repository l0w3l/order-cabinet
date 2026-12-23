/**
 * Доменные правила стенда: статусы, оплата, счёт, валидация и нормализация
 * редактируемого JSON-документа заявки, производные поля для API.
 */

export const STAGES = [
  'received',
  'matching',
  'awaiting_decision',
  'assembling',
  'shipped',
  'delivered',
] as const
export type Stage = (typeof STAGES)[number]

export const PAYMENT_STATES = [
  'not_billed',
  'preliminary_unpaid',
  'awaiting_payment',
  'paid',
] as const
export type PaymentState = (typeof PAYMENT_STATES)[number]

export const ITEM_STATUSES = ['matched', 'pending', 'proposed'] as const
export type ItemStatus = (typeof ITEM_STATUSES)[number]

/** Этап обработки однозначно определяет состояние оплаты (и наоборот). */
export const STAGE_PAYMENT_PAIR: Record<Stage, PaymentState> = {
  received: 'not_billed',
  matching: 'preliminary_unpaid',
  awaiting_decision: 'awaiting_payment',
  assembling: 'paid',
  shipped: 'paid',
  delivered: 'paid',
}

export const STAGE_LABELS: Record<Stage, string> = {
  received: 'Заявка получена',
  matching: 'Подбираем товары',
  awaiting_decision: 'Ждём вашего решения',
  assembling: 'Собираем заказ',
  shipped: 'Заказ в пути',
  delivered: 'Заказ доставлен',
}

export const PAYMENT_LABELS: Record<PaymentState, string> = {
  not_billed: 'Счёт не выставлен',
  preliminary_unpaid: 'Не оплачен',
  awaiting_payment: 'Ожидает оплаты',
  paid: 'Оплачен',
}

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  matched: 'Подобрано',
  pending: 'Ожидает подбора',
  proposed: 'Ждёт подтверждения',
}

export type EffectiveScenario =
  | 'received'
  | 'matching'
  | 'clarification'
  | 'offer_ready'
  | 'paid'
  | 'shipped'
  | 'delivered'

export interface PayerDocument {
  name: string
  inn: string
  kpp: string
  address: string
  email: string
}

export interface OrderItem {
  id: number
  clientName: string
  supplierName: string | null
  supplierSku: string | null
  quantity: number
  unit: string
  unitPriceKopecks: number | null
  lineTotalKopecks: number | null
  shippingEta: string | null
  status: ItemStatus
}

/** Редактируемый документ заявки — то, что хранится в JSON и правится в CRM. */
export interface OrderDocument {
  number: string
  stage: Stage
  paymentState: PaymentState
  payer: PayerDocument
  items: OrderItem[]
}

export interface OrderSummary {
  itemsCount: number
  matchedCount: number
  pendingCount: number
  proposedCount: number
  totalKopecks: number
  totalFinal: boolean
}

export interface OrderStatusInfo {
  stage: Stage
  stageLabel: string
  paymentState: PaymentState
  paymentLabel: string
  effectiveScenario: EffectiveScenario
}

export interface InvoiceInfo {
  kind: 'none' | 'preliminary' | 'final'
  number: string | null
  title: string
  fileUrl: string | null
  fileName: string | null
  paymentState: PaymentState
  paymentLabel: string
  /** PDF-файлы на стенде статические (учебные), а не генерируются из документа. */
  staticFile: boolean
  note: string
}

export interface OrderMeta {
  version: number
  createdAt: string
  updatedAt: string
}

export interface OrderResponse {
  order: OrderDocument
  summary: OrderSummary
  status: OrderStatusInfo
  invoice: InvoiceInfo
  meta: OrderMeta
  links: {
    self: string
    invoice: string
    history: string
    openApi: string
  }
}

export interface ValidationIssue {
  path: string
  message: string
}

/** Ошибка с HTTP-статусом и машиночитаемым кодом — единый формат для API. */
export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: ValidationIssue[]

  constructor(statusCode: number, code: string, message: string, details?: ValidationIssue[]) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

function validationError(issues: ValidationIssue[]): ApiError {
  return new ApiError(
    422,
    'VALIDATION_ERROR',
    'Документ заявки не прошёл проверку. Исправьте ошибки в полях и повторите запрос.',
    issues,
  )
}

/* -------------------------------------------------------------------------- */
/*  Производные данные                                                        */
/* -------------------------------------------------------------------------- */

export function computeSummary(items: OrderItem[]): OrderSummary {
  const matched = items.filter((item) => item.status === 'matched')
  const pending = items.filter((item) => item.status === 'pending')
  const proposed = items.filter((item) => item.status === 'proposed')

  const totalKopecks = matched.reduce((sum, item) => sum + (item.lineTotalKopecks ?? 0), 0)

  return {
    itemsCount: items.length,
    matchedCount: matched.length,
    pendingCount: pending.length,
    proposedCount: proposed.length,
    totalKopecks,
    totalFinal: matched.length > 0 && pending.length === 0 && proposed.length === 0,
  }
}

export function effectiveScenario(stage: Stage, items: OrderItem[]): EffectiveScenario {
  switch (stage) {
    case 'received':
      return 'received'
    case 'matching':
      return items.some((item) => item.status === 'proposed') ? 'clarification' : 'matching'
    case 'awaiting_decision':
      return 'offer_ready'
    case 'assembling':
      return 'paid'
    case 'shipped':
      return 'shipped'
    case 'delivered':
      return 'delivered'
  }
}

export function buildInvoiceInfo(paymentState: PaymentState): InvoiceInfo {
  const paymentLabel = PAYMENT_LABELS[paymentState]

  switch (paymentState) {
    case 'not_billed':
      return {
        kind: 'none',
        number: null,
        title: 'Счёт ещё не сформирован',
        fileUrl: null,
        fileName: null,
        paymentState,
        paymentLabel,
        staticFile: true,
        note: 'Счёт появится после того, как менеджер подберёт товары и подготовит предложение.',
      }
    case 'preliminary_unpaid':
      return {
        kind: 'preliminary',
        number: 'DEMO-853933',
        title: 'Предварительный счёт',
        fileUrl: 'invoices/invoice-demo.pdf',
        fileName: 'invoice-demo.pdf',
        paymentState,
        paymentLabel,
        staticFile: true,
        note: 'Учебный PDF из материалов: 9 позиций и 131 786,00 ₽. При изменении состава в CRM файл не перегенерируется.',
      }
    case 'awaiting_payment':
      return {
        kind: 'final',
        number: 'DEMO-853933',
        title: 'Счёт на оплату',
        fileUrl: 'invoices/invoice-demo-853933-unpaid.pdf',
        fileName: 'invoice-demo-853933-unpaid.pdf',
        paymentState,
        paymentLabel,
        staticFile: true,
        note: 'Учебный PDF на 10 позиций и 136 766,00 ₽ (не оплачен). При изменении состава в CRM файл не перегенерируется.',
      }
    case 'paid':
      return {
        kind: 'final',
        number: 'DEMO-853933',
        title: 'Счёт на оплату',
        fileUrl: 'invoices/invoice-demo-853933-paid.pdf',
        fileName: 'invoice-demo-853933-paid.pdf',
        paymentState,
        paymentLabel,
        staticFile: true,
        note: 'Учебный PDF на 10 позиций и 136 766,00 ₽ (оплачен). При изменении состава в CRM файл не перегенерируется.',
      }
  }
}

export function buildOrderResponse(order: OrderDocument, meta: OrderMeta): OrderResponse {
  const summary = computeSummary(order.items)
  const scenario = effectiveScenario(order.stage, order.items)
  const base = `/api/orders/${order.number}`

  return {
    order,
    summary,
    status: {
      stage: order.stage,
      stageLabel: STAGE_LABELS[order.stage],
      paymentState: order.paymentState,
      paymentLabel: PAYMENT_LABELS[order.paymentState],
      effectiveScenario: scenario,
    },
    invoice: buildInvoiceInfo(order.paymentState),
    meta,
    links: {
      self: base,
      invoice: `${base}/invoice`,
      history: `${base}/history`,
      openApi: '/api/openapi.json',
    },
  }
}

/* -------------------------------------------------------------------------- */
/*  Валидация и нормализация                                                  */
/* -------------------------------------------------------------------------- */

const NUMBER_PATTERN = /^\d{4,12}$/
const INN_PATTERN = /^\d{10}(\d{2})?$/
const KPP_PATTERN = /^\d{9}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() : null
}

/**
 * Проверяет произвольный JSON как документ заявки и возвращает нормализованную копию:
 *  • lineTotalKopecks пересчитывается сервером (unitPriceKopecks × quantity);
 *  • у pending-позиций обнуляются поля предложения;
 *  • строки обрезаются по краям.
 * Все нарушения собираются в один список (422).
 */
export function validateAndNormalizeDocument(input: unknown): OrderDocument {
  const issues: ValidationIssue[] = []

  if (!isRecord(input)) {
    throw validationError([{ path: '', message: 'Ожидается JSON-объект заявки' }])
  }

  const number = typeof input.number === 'string' ? input.number.trim() : ''
  if (!NUMBER_PATTERN.test(number)) {
    issues.push({ path: 'number', message: 'Номер заявки — от 4 до 12 цифр, например «853933»' })
  }

  const stage = input.stage
  if (typeof stage !== 'string' || !(STAGES as readonly string[]).includes(stage)) {
    issues.push({
      path: 'stage',
      message: `Этап обработки должен быть одним из: ${STAGES.join(', ')}`,
    })
  }

  const paymentState = input.paymentState
  if (typeof paymentState !== 'string' || !(PAYMENT_STATES as readonly string[]).includes(paymentState)) {
    issues.push({
      path: 'paymentState',
      message: `Состояние оплаты должно быть одним из: ${PAYMENT_STATES.join(', ')}`,
    })
  }

  const stageValid = typeof stage === 'string' && (STAGES as readonly string[]).includes(stage)
  const paymentValid =
    typeof paymentState === 'string' && (PAYMENT_STATES as readonly string[]).includes(paymentState)

  if (stageValid && paymentValid && STAGE_PAYMENT_PAIR[stage as Stage] !== paymentState) {
    issues.push({
      path: 'paymentState',
      message: `Для этапа «${STAGE_LABELS[stage as Stage]}» допустимо состояние оплаты «${PAYMENT_LABELS[STAGE_PAYMENT_PAIR[stage as Stage]]}»`,
    })
  }

  // Плательщик
  const payerInput = input.payer
  const payer: PayerDocument = { name: '', inn: '', kpp: '', address: '', email: '' }
  if (!isRecord(payerInput)) {
    issues.push({ path: 'payer', message: 'Блок реквизитов плательщика обязателен' })
  } else {
    payer.name = typeof payerInput.name === 'string' ? payerInput.name.trim() : ''
    payer.inn = typeof payerInput.inn === 'string' ? payerInput.inn.trim() : ''
    payer.kpp = typeof payerInput.kpp === 'string' ? payerInput.kpp.trim() : ''
    payer.address = typeof payerInput.address === 'string' ? payerInput.address.trim() : ''
    payer.email = typeof payerInput.email === 'string' ? payerInput.email.trim() : ''

    if (!isNonEmptyString(payer.name, 300)) {
      issues.push({ path: 'payer.name', message: 'Укажите наименование покупателя (до 300 символов)' })
    }
    if (!INN_PATTERN.test(payer.inn)) {
      issues.push({ path: 'payer.inn', message: 'ИНН — 10 или 12 цифр' })
    }
    if (!KPP_PATTERN.test(payer.kpp)) {
      issues.push({ path: 'payer.kpp', message: 'КПП — 9 цифр' })
    }
    if (!isNonEmptyString(payer.address, 300)) {
      issues.push({ path: 'payer.address', message: 'Укажите адрес (до 300 символов)' })
    }
    if (!EMAIL_PATTERN.test(payer.email)) {
      issues.push({ path: 'payer.email', message: 'Укажите корректный email' })
    }
  }

  // Позиции
  const rawItems = input.items
  const items: OrderItem[] = []

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    issues.push({ path: 'items', message: 'В заявке должна быть хотя бы одна позиция' })
  } else if (rawItems.length > 500) {
    issues.push({ path: 'items', message: 'Слишком много позиций: максимум 500' })
  } else {
    const seenIds = new Set<number>()

    rawItems.forEach((rawItem, index) => {
      const path = `items[${index}]`

      if (!isRecord(rawItem)) {
        issues.push({ path, message: 'Позиция должна быть объектом' })
        return
      }

      const id = rawItem.id
      const idValid = typeof id === 'number' && Number.isInteger(id) && id >= 1
      if (!idValid) {
        issues.push({ path: `${path}.id`, message: 'id позиции — целое число больше 0' })
      } else if (seenIds.has(id as number)) {
        issues.push({ path: `${path}.id`, message: `id ${id} уже используется другой позицией` })
      } else {
        seenIds.add(id as number)
      }

      const clientName = typeof rawItem.clientName === 'string' ? rawItem.clientName.trim() : ''
      if (!isNonEmptyString(clientName, 500)) {
        issues.push({ path: `${path}.clientName`, message: 'Укажите наименование позиции покупателя' })
      }

      const quantity = rawItem.quantity
      if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
        issues.push({ path: `${path}.quantity`, message: 'Количество — целое число от 1 до 1 000 000' })
      }

      const unit = typeof rawItem.unit === 'string' ? rawItem.unit.trim() : ''
      if (!isNonEmptyString(unit, 20)) {
        issues.push({ path: `${path}.unit`, message: 'Укажите единицу измерения (например, «шт.»)' })
      }

      const status = rawItem.status
      if (typeof status !== 'string' || !(ITEM_STATUSES as readonly string[]).includes(status)) {
        issues.push({
          path: `${path}.status`,
          message: `Статус позиции должен быть одним из: ${ITEM_STATUSES.join(', ')}`,
        })
        return
      }

      if (status === 'pending') {
        const dirtyFields: string[] = []
        if (rawItem.supplierName !== null && rawItem.supplierName !== undefined) dirtyFields.push('supplierName')
        if (rawItem.supplierSku !== null && rawItem.supplierSku !== undefined) dirtyFields.push('supplierSku')
        if (rawItem.unitPriceKopecks !== null && rawItem.unitPriceKopecks !== undefined) dirtyFields.push('unitPriceKopecks')
        if (rawItem.shippingEta !== null && rawItem.shippingEta !== undefined) dirtyFields.push('shippingEta')

        if (dirtyFields.length > 0) {
          issues.push({
            path,
            message: `У позиции в статусе «Ожидает подбора» поля ${dirtyFields.join(', ')} должны быть null — очистите их или смените статус`,
          })
        }

        items.push({
          id: (id as number) ?? 0,
          clientName,
          supplierName: null,
          supplierSku: null,
          quantity: typeof quantity === 'number' ? quantity : 0,
          unit,
          unitPriceKopecks: null,
          lineTotalKopecks: null,
          shippingEta: null,
          status: 'pending',
        })
        return
      }

      // matched / proposed — предложение поставщика обязательно
      const supplierName = asNullableString(rawItem.supplierName) ?? ''
      const supplierSku = asNullableString(rawItem.supplierSku) ?? ''
      const unitPriceKopecks = rawItem.unitPriceKopecks
      const shippingEta = asNullableString(rawItem.shippingEta) ?? ''

      if (!isNonEmptyString(supplierName, 500)) {
        issues.push({
          path: `${path}.supplierName`,
          message: `Для статуса «${ITEM_STATUS_LABELS[status as ItemStatus]}» укажите товар поставщика`,
        })
      }
      if (!isNonEmptyString(supplierSku, 64)) {
        issues.push({
          path: `${path}.supplierSku`,
          message: `Для статуса «${ITEM_STATUS_LABELS[status as ItemStatus]}» укажите артикул поставщика`,
        })
      }
      if (
        typeof unitPriceKopecks !== 'number' ||
        !Number.isInteger(unitPriceKopecks) ||
        unitPriceKopecks < 0 ||
        unitPriceKopecks > 100_000_000_000
      ) {
        issues.push({
          path: `${path}.unitPriceKopecks`,
          message: 'Цена за единицу — целое число копеек (от 0)',
        })
      }
      if (!isNonEmptyString(shippingEta, 200)) {
        issues.push({
          path: `${path}.shippingEta`,
          message: `Для статуса «${ITEM_STATUS_LABELS[status as ItemStatus]}» укажите срок отгрузки`,
        })
      }

      const priceValid = typeof unitPriceKopecks === 'number' && Number.isInteger(unitPriceKopecks) && unitPriceKopecks >= 0
      const quantityValid = typeof quantity === 'number' && Number.isInteger(quantity) && quantity >= 1
      const lineTotalKopecks = priceValid && quantityValid ? unitPriceKopecks * quantity : null

      items.push({
        id: (id as number) ?? 0,
        clientName,
        supplierName: isNonEmptyString(supplierName, 500) ? supplierName : null,
        supplierSku: isNonEmptyString(supplierSku, 64) ? supplierSku : null,
        quantity: typeof quantity === 'number' ? quantity : 0,
        unit,
        unitPriceKopecks: priceValid ? unitPriceKopecks : null,
        lineTotalKopecks,
        shippingEta: isNonEmptyString(shippingEta, 200) ? shippingEta : null,
        status: status as 'matched' | 'proposed',
      })
    })
  }

  // Согласованность этапа и состава позиций (проверяем, только если базовые поля валидны)
  if (stageValid && issues.length === 0) {
    const validStage = stage as Stage
    const pendingCount = items.filter((item) => item.status === 'pending').length
    const proposedCount = items.filter((item) => item.status === 'proposed').length
    const unresolved = pendingCount + proposedCount

    if (validStage === 'received' && (proposedCount > 0 || pendingCount !== items.length)) {
      issues.push({
        path: 'stage',
        message: 'На этапе «Заявка получена» все позиции должны ожидать подбора (status: "pending")',
      })
    }

    if (validStage === 'matching' && unresolved === 0) {
      issues.push({
        path: 'stage',
        message:
          'На этапе «Подбираем товары» должна оставаться хотя бы одна неподобранная позиция. Если все позиции подобраны, переведите заявку в «Ждём вашего решения» (paymentState: "awaiting_payment")',
      })
    }

    if (
      (validStage === 'awaiting_decision' ||
        validStage === 'assembling' ||
        validStage === 'shipped' ||
        validStage === 'delivered') &&
      unresolved > 0
    ) {
      issues.push({
        path: 'stage',
        message: `Перевести заявку в «${STAGE_LABELS[validStage]}» можно только когда все позиции подобраны: сначала завершите подбор оставшихся позиций (pending/proposed: ${unresolved})`,
      })
    }
  }

  if (issues.length > 0) {
    throw validationError(issues)
  }

  return {
    number,
    stage: stage as Stage,
    paymentState: paymentState as PaymentState,
    payer,
    items,
  }
}

/** Частичное изменение документа для PATCH: возвращает новый кандидат для валидации. */
export function mergePatch(current: OrderDocument, patch: unknown): unknown {
  if (!isRecord(patch)) {
    throw new ApiError(400, 'BAD_REQUEST', 'Тело PATCH-запроса должно быть JSON-объектом')
  }
  const allowedKeys = new Set(['stage', 'paymentState', 'payer', 'items'])
  const unknownKeys = Object.keys(patch).filter((key) => !allowedKeys.has(key))
  if (unknownKeys.length > 0) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      `Неизвестные поля в PATCH: ${unknownKeys.join(', ')}. Допустимы: stage, paymentState, payer, items`,
    )
  }

  const candidate: Record<string, unknown> = { ...current }
  if ('stage' in patch) candidate.stage = patch.stage
  if ('paymentState' in patch) candidate.paymentState = patch.paymentState
  if ('items' in patch) candidate.items = patch.items
  if ('payer' in patch) {
    if (!isRecord(patch.payer)) {
      throw new ApiError(400, 'BAD_REQUEST', 'Поле payer должно быть объектом')
    }
    candidate.payer = { ...current.payer, ...patch.payer }
  }
  return candidate
}

/** Список изменённых путей между двумя валидными документами (для истории и аудита). */
export function diffDocuments(before: OrderDocument, after: OrderDocument): string[] {
  const changed: string[] = []

  if (before.stage !== after.stage) changed.push('stage')
  if (before.paymentState !== after.paymentState) changed.push('paymentState')

  for (const key of ['name', 'inn', 'kpp', 'address', 'email'] as const) {
    if (before.payer[key] !== after.payer[key]) changed.push(`payer.${key}`)
  }

  const beforeById = new Map(before.items.map((item) => [item.id, item]))
  const afterById = new Map(after.items.map((item) => [item.id, item]))
  const itemFields = [
    'clientName',
    'supplierName',
    'supplierSku',
    'quantity',
    'unit',
    'unitPriceKopecks',
    'shippingEta',
    'status',
  ] as const

  for (const item of after.items) {
    const previous = beforeById.get(item.id)
    if (!previous) {
      changed.push(`items[id=${item.id}]: добавлена`)
      continue
    }
    const fields = itemFields.filter((field) => previous[field] !== item[field])
    if (fields.length > 0) changed.push(`items[id=${item.id}]: ${fields.join(', ')}`)
  }

  for (const item of before.items) {
    if (!afterById.has(item.id)) changed.push(`items[id=${item.id}]: удалена`)
  }

  if (changed.length === 0 && JSON.stringify(before) !== JSON.stringify(after)) {
    changed.push('items: изменён порядок или состав')
  }

  return changed
}

/* -------------------------------------------------------------------------- */
/*  Seed из материалов                                                        */
/* -------------------------------------------------------------------------- */

interface SeedSource {
  number: string
  payer: { name: string; inn: string; kpp: string; address: string; email: string }
  items: Array<{
    id: number
    clientName: string
    supplierName: string | null
    supplierSku: string | null
    quantity: number
    unit: string
    unitPriceKopecks: number | null
    shippingEta: string | null
    status: 'matched' | 'pending'
  }>
}

/** Начальный документ заявки из src/data/order.json (базовые учебные данные). */
export function seedDocumentFromBaseOrder(base: SeedSource): OrderDocument {
  const doc: OrderDocument = {
    number: base.number,
    stage: 'matching',
    paymentState: 'preliminary_unpaid',
    payer: {
      name: base.payer.name,
      inn: base.payer.inn,
      kpp: base.payer.kpp,
      address: base.payer.address,
      email: base.payer.email,
    },
    items: base.items.map((item) => {
      if (item.status === 'pending') {
        return {
          id: item.id,
          clientName: item.clientName,
          supplierName: null,
          supplierSku: null,
          quantity: item.quantity,
          unit: item.unit,
          unitPriceKopecks: null,
          lineTotalKopecks: null,
          shippingEta: null,
          status: 'pending',
        }
      }
      const unitPriceKopecks = item.unitPriceKopecks ?? 0
      return {
        id: item.id,
        clientName: item.clientName,
        supplierName: item.supplierName,
        supplierSku: item.supplierSku,
        quantity: item.quantity,
        unit: item.unit,
        unitPriceKopecks,
        lineTotalKopecks: unitPriceKopecks * item.quantity,
        shippingEta: item.shippingEta,
        status: 'matched',
      }
    }),
  }

  // Страховка: seed обязан проходить те же правила, что и данные из CRM.
  return validateAndNormalizeDocument(doc)
}
