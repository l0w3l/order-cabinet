/**
 * JSON-схемы (TypeBox) для валидации запросов Fastify и генерации OpenAPI/Swagger.
 * Это же — документация контракта: описания и примеры полей попадают в Swagger UI.
 */
import { Type, type SchemaOptions } from '@sinclair/typebox'
import { ITEM_STATUSES, PAYMENT_STATES, STAGES } from './domain'

function stringEnum<T extends string>(values: readonly T[], options: SchemaOptions = {}) {
  return Type.Unsafe<T>({ type: 'string', enum: [...values], ...options })
}

/* ------------------------------- Примитивы -------------------------------- */

export const OrderNumberSchema = Type.String({
  pattern: '^\\d{4,12}$',
  description: 'Номер заявки — от 4 до 12 цифр',
  examples: ['853933'],
})

export const NumberParamSchema = Type.Object({
  number: OrderNumberSchema,
})

export const ChangeSourceQuerySchema = Type.Object({
  source: Type.Optional(
    stringEnum(['form', 'json'] as const, {
      description:
        'Источник изменения для журнала: form — сохранение из формы CRM, json — из JSON-редактора. По умолчанию json',
      examples: ['form'],
    }),
  ),
})

export const ItemParamsSchema = Type.Object({
  number: OrderNumberSchema,
  itemId: Type.String({
    pattern: '^[1-9][0-9]{0,8}$',
    description: 'id позиции в заявке (целое положительное число)',
    examples: ['10'],
  }),
})

export const StageSchema = stringEnum(STAGES, {
  description:
    'Этап обработки заявки: received — получена, matching — подбираем товары, awaiting_decision — ждём решения покупателя, assembling — собираем заказ, shipped — в пути, delivered — доставлен',
  examples: ['matching'],
})

export const PaymentStateSchema = stringEnum(PAYMENT_STATES, {
  description:
    'Состояние оплаты: not_billed — счёт не выставлен, preliminary_unpaid — предварительный счёт не оплачен, awaiting_payment — окончательный счёт ожидает оплаты, paid — оплачен. Допустимые пары «этап → оплата»: received → not_billed; matching → preliminary_unpaid; awaiting_decision → awaiting_payment; assembling / shipped / delivered → paid',
  examples: ['preliminary_unpaid'],
})

export const ItemStatusSchema = stringEnum(ITEM_STATUSES, {
  description:
    'Статус позиции: matched — подобрана и входит в итог; pending — ожидает подбора (цена и поставщик не заданы); proposed — найден вариант, ждёт подтверждения покупателя (в итог пока не входит)',
  examples: ['matched'],
})

export const PayerSchema = Type.Object(
  {
    name: Type.String({
      minLength: 1,
      maxLength: 300,
      description: 'Наименование покупателя / плательщика',
      examples: ['ООО Учебный покупатель'],
    }),
    inn: Type.String({ pattern: '^\\d{10}(\\d{2})?$', description: 'ИНН: 10 или 12 цифр', examples: ['0000000000'] }),
    kpp: Type.String({ pattern: '^\\d{9}$', description: 'КПП: 9 цифр', examples: ['000000000'] }),
    address: Type.String({ minLength: 1, maxLength: 300, description: 'Адрес', examples: ['Учебный адрес, дом 0'] }),
    email: Type.String({
      pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$',
      maxLength: 254,
      description: 'Email для связи',
      examples: ['buyer@example.com'],
    }),
  },
  { description: 'Реквизиты покупателя и плательщика', additionalProperties: false },
)

const nullableString = (description: string, maxLength = 500) =>
  Type.Union([Type.String({ minLength: 1, maxLength }), Type.Null()], { description })

const nullableKopecks = (description: string) =>
  Type.Union([Type.Integer({ minimum: 0, maximum: 100_000_000_000 }), Type.Null()], { description })

/* -------------------------------- Позиции --------------------------------- */

const itemFields = {
  clientName: Type.String({
    minLength: 1,
    maxLength: 500,
    description: 'Исходное наименование позиции из заявки покупателя',
    examples: ['Труба НПВХ для наружной канализации SN4 Ду110, 3 м'],
  }),
  status: ItemStatusSchema,
  supplierName: nullableString(
    'Наименование товара поставщика. Обязательно (не null) для статусов matched и proposed; для pending должно быть null',
  ),
  supplierSku: nullableString(
    'Артикул товара поставщика. Обязателен для matched и proposed; для pending — null',
    64,
  ),
  quantity: Type.Integer({ minimum: 1, maximum: 1_000_000, description: 'Количество', examples: [8] }),
  unit: Type.String({ minLength: 1, maxLength: 20, description: 'Единица измерения', examples: ['шт.'] }),
  unitPriceKopecks: nullableKopecks(
    'Цена за единицу в копейках (целое число). Обязательна для matched и proposed; для pending — null. Пример: 203800 = 2 038,00 ₽',
  ),
  shippingEta: nullableString(
    'Срок отгрузки, например «2-3 рабочих дня после оплаты». Обязателен для matched и proposed; для pending — null',
    200,
  ),
}

const lineTotalResponse = nullableKopecks(
  'Сумма по позиции в копейках. Вычисляется сервером: unitPriceKopecks × quantity для matched и proposed; null для pending',
)

const lineTotalInput = Type.Optional(
  nullableKopecks(
    'Необязательное поле: сервер всегда пересчитывает сумму как unitPriceKopecks × quantity (для matched/proposed) или null (для pending). Переданное значение игнорируется',
  ),
)

export const OrderItemSchema = Type.Object(
  {
    id: Type.Integer({ minimum: 1, description: 'Номер позиции в заявке (уникальный)', examples: [1] }),
    ...itemFields,
    lineTotalKopecks: lineTotalResponse,
  },
  { description: 'Позиция заявки (полное представление из API)' },
)

export const OrderItemInputSchema = Type.Object(
  {
    id: Type.Optional(
      Type.Integer({
        minimum: 1,
        description: 'Необязательный id позиции: в PUT/PATCH берётся из URL, в POST назначается сервером',
      }),
    ),
    ...itemFields,
    lineTotalKopecks: lineTotalInput,
  },
  {
    description:
      'Данные позиции для создания/замены. id назначается сервером (POST) или берётся из URL (PUT/PATCH); если id передан в теле, он должен совпадать с URL. Для pending поля supplierName, supplierSku, unitPriceKopecks и shippingEta должны быть null',
    additionalProperties: false,
  },
)

export const OrderItemWithIdInputSchema = Type.Object(
  {
    id: Type.Integer({ minimum: 1, description: 'Номер позиции (уникальный в заявке)', examples: [1] }),
    ...itemFields,
    lineTotalKopecks: lineTotalInput,
  },
  { description: 'Позиция в составе полного документа заявки', additionalProperties: false },
)

export const OrderItemPatchSchema = Type.Partial(OrderItemInputSchema, {
  description:
    'Частичное изменение позиции: передаются только изменяемые поля. Для смены статуса на matched/proposed нужно передать supplierName, supplierSku, unitPriceKopecks и shippingEta; при переводе в pending — обнулить их (null)',
  additionalProperties: false,
})

/* -------------------------------- Заявка ---------------------------------- */

export const OrderDocumentSchema = Type.Object(
  {
    number: OrderNumberSchema,
    stage: StageSchema,
    paymentState: PaymentStateSchema,
    payer: PayerSchema,
    items: Type.Array(OrderItemSchema, { minItems: 1, maxItems: 500, description: 'Позиции заявки' }),
  },
  { description: 'Документ заявки в том виде, в котором он хранится и возвращается API' },
)

export const OrderDocumentInputSchema = Type.Object(
  {
    number: Type.String({
      pattern: '^\\d{4,12}$',
      description: 'Номер заявки; должен совпадать с номером в URL',
      examples: ['853933'],
    }),
    stage: StageSchema,
    paymentState: PaymentStateSchema,
    payer: PayerSchema,
    items: Type.Array(OrderItemWithIdInputSchema, { minItems: 1, maxItems: 500, description: 'Позиции заявки' }),
  },
  {
    description:
      'Полный редактируемый документ заявки (режим JSON-редактора). Сервер проверяет бизнес-правила и пересчитывает lineTotalKopecks; при ошибках возвращает 422 со списком путей',
    additionalProperties: false,
  },
)

export const OrderPatchSchema = Type.Object(
  {
    stage: Type.Optional(StageSchema),
    paymentState: Type.Optional(PaymentStateSchema),
    payer: Type.Optional(
      Type.Partial(PayerSchema, {
        description: 'Частичное обновление реквизитов (переданные поля заменяются)',
        additionalProperties: false,
      }),
    ),
    items: Type.Optional(
      Type.Array(OrderItemWithIdInputSchema, {
        minItems: 1,
        maxItems: 500,
        description: 'Полная замена списка позиций (если поле передано)',
      }),
    ),
  },
  {
    description:
      'Частичное обновление заявки: любые из полей stage, paymentState, payer, items. Этап и состояние оплаты должны оставаться согласованной парой',
    additionalProperties: false,
  },
)

/* --------------------------- Производные блоки ----------------------------- */

export const SummarySchema = Type.Object(
  {
    itemsCount: Type.Integer({ description: 'Всего позиций', examples: [10] }),
    matchedCount: Type.Integer({ description: 'Подобрано позиций (входит в итог)', examples: [9] }),
    pendingCount: Type.Integer({ description: 'Ожидают подбора', examples: [1] }),
    proposedCount: Type.Integer({ description: 'Ждут подтверждения покупателя', examples: [0] }),
    totalKopecks: Type.Integer({
      description: 'Итог по подобранным позициям в копейках (13178600 = 131 786,00 ₽)',
      examples: [13_178_600],
    }),
    totalFinal: Type.Boolean({ description: 'true, когда все позиции подобраны и итог окончательный', examples: [false] }),
  },
  { description: 'Расчётные показатели заявки (вычисляются сервером)' },
)

export const StatusInfoSchema = Type.Object(
  {
    stage: StageSchema,
    stageLabel: Type.String({ description: 'Название этапа глазами покупателя', examples: ['Подбираем товары'] }),
    paymentState: PaymentStateSchema,
    paymentLabel: Type.String({ description: 'Название состояния оплаты', examples: ['Не оплачен'] }),
    effectiveScenario: stringEnum(
      ['received', 'matching', 'clarification', 'offer_ready', 'paid', 'shipped', 'delivered'] as const,
      {
        description:
          'Эффективное состояние кабинета: matching + позиция в статусе proposed даёт clarification; awaiting_decision → offer_ready; assembling → paid',
        examples: ['matching'],
      },
    ),
  },
  { description: 'Статус обработки и оплаты' },
)

export const InvoiceInfoSchema = Type.Object(
  {
    kind: stringEnum(['none', 'preliminary', 'final'] as const, {
      description: 'Тип счёта: none — ещё не сформирован, preliminary — предварительный, final — окончательный',
    }),
    number: Type.Union([Type.String(), Type.Null()], { description: 'Номер счёта', examples: ['DEMO-853933'] }),
    title: Type.String({ description: 'Заголовок счёта', examples: ['Предварительный счёт'] }),
    fileUrl: Type.Union([Type.String(), Type.Null()], {
      description: 'Относительный URL PDF-файла (от корня стенда)',
      examples: ['invoices/invoice-demo.pdf'],
    }),
    fileName: Type.Union([Type.String(), Type.Null()], { description: 'Имя файла для скачивания', examples: ['invoice-demo.pdf'] }),
    paymentState: PaymentStateSchema,
    paymentLabel: Type.String({ examples: ['Не оплачен'] }),
    staticFile: Type.Boolean({
      description: 'true: PDF-файл статический (учебный) и не перегенерируется при изменении состава заявки',
      examples: [true],
    }),
    note: Type.String({ description: 'Пояснение о документе' }),
  },
  { description: 'Счёт, привязанный к состоянию оплаты' },
)

export const MetaSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 1, description: 'Версия документа; увеличивается при каждом изменении', examples: [3] }),
    createdAt: Type.String({ format: 'date-time', description: 'Когда заявка создана (ISO 8601)' }),
    updatedAt: Type.String({ format: 'date-time', description: 'Когда заявка последний раз изменялась (ISO 8601)' }),
  },
  { description: 'Служебные метаданные' },
)

export const LinksSchema = Type.Object(
  {
    self: Type.String({ examples: ['/api/orders/853933'] }),
    invoice: Type.String({ examples: ['/api/orders/853933/invoice'] }),
    history: Type.String({ examples: ['/api/orders/853933/history'] }),
    openApi: Type.String({ examples: ['/api/openapi.json'] }),
  },
  { description: 'Связанные ресурсы заявки' },
)

export const OrderResponseSchema = Type.Object(
  {
    order: OrderDocumentSchema,
    summary: SummarySchema,
    status: StatusInfoSchema,
    invoice: InvoiceInfoSchema,
    meta: MetaSchema,
    links: LinksSchema,
  },
  { description: 'Заявка с производными блоками' },
)

export const OrderListItemSchema = Type.Object({
  number: OrderNumberSchema,
  stage: StageSchema,
  stageLabel: Type.String({ examples: ['Подбираем товары'] }),
  paymentState: PaymentStateSchema,
  paymentLabel: Type.String({ examples: ['Не оплачен'] }),
  effectiveScenario: Type.String({ examples: ['matching'] }),
  itemsCount: Type.Integer({ examples: [10] }),
  matchedCount: Type.Integer({ examples: [9] }),
  pendingCount: Type.Integer({ examples: [1] }),
  proposedCount: Type.Integer({ examples: [0] }),
  totalKopecks: Type.Integer({ examples: [13_178_600] }),
  totalFinal: Type.Boolean({ examples: [false] }),
  updatedAt: Type.String({ format: 'date-time' }),
  version: Type.Integer({ examples: [1] }),
})

export const OrderListResponseSchema = Type.Object(
  { items: Type.Array(OrderListItemSchema) },
  { description: 'Список заявок' },
)

export const HistoryEntrySchema = Type.Object({
  version: Type.Integer({ description: 'Версия, появившаяся в результате изменения', examples: [2] }),
  at: Type.String({ format: 'date-time' }),
  source: stringEnum(['seed', 'form', 'json', 'api', 'reset', 'item'] as const, {
    description: 'Источник изменения: форма CRM, JSON-редактор, API, сброс, операция с позицией',
  }),
  action: Type.String({ examples: ['Сохранение из формы CRM'] }),
  changed: Type.Array(Type.String(), {
    description: 'Изменённые поля документа',
    examples: [['items[id=10]: status, supplierName, unitPriceKopecks', 'stage']],
  }),
})

export const HistoryResponseSchema = Type.Object(
  { items: Type.Array(HistoryEntrySchema, { description: 'Записи от новых к старым' }) },
  { description: 'История изменений заявки' },
)

export const HealthResponseSchema = Type.Object({
  status: Type.Literal('ok'),
  service: Type.String({ examples: ['order-cabinet-api'] }),
  version: Type.String({ examples: ['1.0.0'] }),
  time: Type.String({ format: 'date-time' }),
  uptimeSeconds: Type.Number({ examples: [42.5] }),
})

export const ErrorIssueSchema = Type.Object({
  path: Type.String({ description: 'Путь к полю в документе', examples: ['items[9].unitPriceKopecks'] }),
  message: Type.String({ examples: ['Цена за единицу — целое число копеек (от 0)'] }),
})

export const ErrorResponseSchema = Type.Object(
  {
    error: Type.Object({
      code: Type.String({
        description: 'Машиночитаемый код ошибки',
        examples: ['VALIDATION_ERROR'],
      }),
      message: Type.String({ description: 'Человекочитаемое описание' }),
      details: Type.Optional(Type.Array(ErrorIssueSchema, { description: 'Детали по полям (для ошибок валидации)' })),
    }),
  },
  { description: 'Единый формат ошибки API' },
)

export const errorResponses = {
  400: { description: 'Некорректный JSON или параметры запроса', content: { 'application/json': { schema: ErrorResponseSchema } } },
  409: { description: 'Конфликт версий: заявка уже изменена (If-Match не совпал с текущей версией)', content: { 'application/json': { schema: ErrorResponseSchema } } },
  401: { description: 'Требуется Basic-аутентификация администратора', content: { 'application/json': { schema: ErrorResponseSchema } } },
  404: { description: 'Заявка или позиция не найдены', content: { 'application/json': { schema: ErrorResponseSchema } } },
  422: { description: 'Нарушены бизнес-правила документа (подробности в error.details)', content: { 'application/json': { schema: ErrorResponseSchema } } },
} as const
