import { createHash, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import fastifyStatic from '@fastify/static'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import { TypeBoxValidatorCompiler, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { ApiError, seedDocumentFromBaseOrder, type OrderItem } from './domain'
import {
  ChangeSourceQuerySchema,
  HealthResponseSchema,
  HistoryResponseSchema,
  InvoiceInfoSchema,
  ItemParamsSchema,
  NumberParamSchema,
  OrderDocumentInputSchema,
  OrderItemInputSchema,
  OrderItemPatchSchema,
  OrderListResponseSchema,
  OrderPatchSchema,
  OrderResponseSchema,
  errorResponses,
} from './schemas'
import { OrderStore, type ChangeSource } from './store'

export const API_VERSION = '1.0.0'

// Инлайн-скрипт с адресом API стенда: его хэш разрешён в CSP страницы кабинета.
const API_BASE_SCRIPT = "window.__ORDER_API_BASE__='api';"
const API_BASE_SCRIPT_HASH = createHash('sha256').update(API_BASE_SCRIPT).digest('base64')
const BUYER_CSP = [
  "default-src 'self'",
  `script-src 'self' 'sha256-${API_BASE_SCRIPT_HASH}'`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
].join('; ')
export const DEFAULT_ADMIN_USER = 'admin'
export const DEFAULT_ADMIN_PASSWORD = 'demo-crm-853933'

export interface AppOptions {
  dataDir: string
  distDir: string
  adminDir: string
  seedPath: string
  adminUser?: string
  adminPassword?: string
  logger?: boolean | Record<string, unknown>
}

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

const API_TAGS = [
  { name: 'Система', description: 'Служебные маршруты: живость сервиса и спецификация OpenAPI' },
  { name: 'Заявки', description: 'Чтение и редактирование заявки целиком: JSON-документ, частичные изменения, сброс' },
  { name: 'Позиции', description: 'Операции над отдельными позициями заявки' },
  { name: 'Документы', description: 'Счёт и история изменений заявки' },
]

const API_DESCRIPTION = `
REST API учебного стенда «Кабинет покупателя» (заявка № 853933).

### Как устроено редактирование
Одна заявка хранится как JSON-документ (\`OrderDocument\`): номер, этап обработки \`stage\`, состояние оплаты \`paymentState\`, реквизиты \`payer\` и массив позиций \`items\`.
* **JSON-редактор CRM** отправляет весь документ через \`PUT /api/orders/{number}\`.
* **Форма CRM** и точечные интеграции используют \`PATCH /api/orders/{number}\` и маршруты \`/items\`.
* Сервер сам пересчитывает \`lineTotalKopecks\` у позиций и \`summary.totalKopecks\`, проверяет согласованность этапа, оплаты и статусов позиций и возвращает \`422\` со списком путей при нарушениях.

### Доступ
* Страницы стенда: кабинет покупателя — \`/\`, CRM — \`/admin/\` (HTTP Basic), Swagger UI — \`/docs\`, спецификация — \`/api/openapi.json\`.
* \`GET\`-маршруты публичны — их использует кабинет покупателя.
* Изменяющие маршруты (\`PUT\`, \`PATCH\`, \`POST\`, \`DELETE\`) и админка \`/admin\` защищены **HTTP Basic**: логин и пароль задаются переменными \`ADMIN_USER\` и \`ADMIN_PASSWORD\` (на демо-стенде по умолчанию \`admin\` / \`demo-crm-853933\`).
* В Swagger UI нажмите **Authorize** и введите логин/пароль, чтобы выполнять изменяющие запросы.
* Данные и документы учебные; PDF-счета статические и не перегенерируются при изменении состава заявки.

### Контроль версий
Изменяющие запросы принимают необязательный заголовок \`If-Match\` с версией заявки (например, \`If-Match: "3"\`). Если версия на сервере уже изменилась, возвращается \`409 VERSION_CONFLICT\` с актуальной версией в \`error.details\`. CRM отправляет этот заголовок автоматически.

### Формат ошибок
Все ошибки возвращаются в едином виде: \`{ "error": { "code", "message", "details?": [{ "path", "message" }] } }\`.
`.trim()

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8')
  const right = Buffer.from(b, 'utf8')
  return left.length === right.length && timingSafeEqual(left, right)
}

function parseIfMatch(header: string | string[] | undefined): number | undefined {
  if (header === undefined) return undefined
  const raw = Array.isArray(header) ? header[0] : header
  if (!raw || raw.trim() === '') return undefined
  const value = raw.trim().replace(/^W\//, '').replace(/^"|"$/g, '')
  if (!/^\d+$/.test(value)) {
    throw new ApiError(
      400,
      'BAD_REQUEST',
      'Заголовок If-Match должен содержать версию заявки — целое число, например If-Match: "3"',
    )
  }
  return Number(value)
}

function parseBasicAuth(header: string | undefined): { user: string; password: string } | null {
  if (!header || !header.startsWith('Basic ')) return null
  try {
    const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8')
    const separator = decoded.indexOf(':')
    if (separator < 0) return null
    return { user: decoded.slice(0, separator), password: decoded.slice(separator + 1) }
  } catch {
    return null
  }
}

const unauthorizedHtml = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Вход в CRM — заявка № 853933</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#071a14;color:#e8f3ee;font-family:system-ui,sans-serif}main{max-width:430px;padding:32px;text-align:center}h1{font-size:22px;margin:0 0 10px}p{margin:8px 0;color:#a9c2b7;line-height:1.5}code{background:#0f2c23;padding:2px 6px;border-radius:6px;color:#9bf0c4}</style></head>
<body><main><h1>Нужен вход в CRM</h1><p>Раздел <code>/admin</code> защищён HTTP Basic-аутентификацией.</p><p>Введите логин и пароль администратора (на демо-стенде: <code>admin</code> / <code>demo-crm-853933</code>).</p></main></body></html>`

/**
 * Собирает Fastify-приложение стенда: REST API, Swagger UI (/docs), админка (/admin)
 * и статика собранного кабинета покупателя (dist).
 */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const adminUser = options.adminUser ?? DEFAULT_ADMIN_USER
  const adminPassword = options.adminPassword ?? DEFAULT_ADMIN_PASSWORD

  const app = Fastify({ logger: options.logger ?? false }).withTypeProvider<TypeBoxTypeProvider>()
  app.setValidatorCompiler(TypeBoxValidatorCompiler)

  const seedSource = JSON.parse(await readFile(options.seedPath, 'utf8')) as SeedSource
  const store = await OrderStore.open({
    dataDir: options.dataDir,
    seedFactory: () => seedDocumentFromBaseOrder(seedSource),
  })

  /* ------------------------------ безопасность ------------------------------ */

  const isAdmin = (request: FastifyRequest): boolean => {
    const credentials = parseBasicAuth(request.headers.authorization)
    if (!credentials) return false
    // Сравниваем обе части всегда, чтобы не подсказывать, какая из них неверна.
    const userOk = safeEqual(credentials.user, adminUser)
    const passwordOk = safeEqual(credentials.password, adminPassword)
    return userOk && passwordOk
  }

  const requireAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    if (isAdmin(request)) return
    reply.header('WWW-Authenticate', 'Basic realm="Order Cabinet Admin", charset="UTF-8"')
    return reply.code(401).send({
      error: {
        code: 'UNAUTHORIZED',
        message:
          'Требуется HTTP Basic-аутентификация администратора (логин и пароль задаются переменными ADMIN_USER и ADMIN_PASSWORD)',
      },
    })
  }

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    reply.header('X-Frame-Options', 'SAMEORIGIN')
    // Хэшированные ассеты Vite можно кэшировать навсегда, index.html и API — нет.
    const path = request.url.split('?')[0] ?? ''
    if (path.startsWith('/assets/')) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable')
    }
    // Прямой заход на /index.html отдаёт статику в обход инъекции API-флага;
    // закрываем его теми же заголовками, что и корневую страницу кабинета.
    if (path === '/index.html') {
      reply.header('Cache-Control', 'no-store')
      reply.header('Content-Security-Policy', BUYER_CSP)
    }
    return payload
  })

  /* ------------------------------- Swagger UI ------------------------------- */

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Order Cabinet API — заявка № 853933',
        version: API_VERSION,
        description: API_DESCRIPTION,
      },
      servers: [{ url: '/', description: 'Текущий стенд (тот же origin)' }],
      tags: API_TAGS,
      components: {
        securitySchemes: {
          basicAuth: {
            type: 'http',
            scheme: 'basic',
            description:
              'HTTP Basic для изменяющих запросов и /admin. Логин/пароль: ADMIN_USER / ADMIN_PASSWORD (демо: admin / demo-crm-853933)',
          },
        },
      },
    },
  })

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
      defaultModelsExpandDepth: 2,
      tryItOutEnabled: true,
      persistAuthorization: true,
      displayRequestDuration: true,
    },
    staticCSP: false,
    theme: { title: 'Order Cabinet API — Swagger UI' },
  })

  /* --------------------------------- API ------------------------------------ */

  const auth = [{ basicAuth: [] }]

  app.get(
    '/api/openapi.json',
    { schema: { hide: true } },
    async () => app.swagger(),
  )

  app.get(
    '/api/health',
    {
      schema: {
        tags: ['Система'],
        summary: 'Проверка живости API',
        description: 'Публичный служебный маршрут: возвращает статус сервиса, версию, время и аптайм.',
        response: {
          200: { ...HealthResponseSchema, description: 'Сервис доступен' },
        },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'order-cabinet-api',
      version: API_VERSION,
      time: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime() * 10) / 10,
    }),
  )

  app.get(
    '/api/orders',
    {
      schema: {
        tags: ['Заявки'],
        summary: 'Список заявок',
        description:
          'Краткие карточки всех заявок стенда (сейчас одна — № 853933): этап, оплата, эффективное состояние кабинета, количество позиций и итог в копейках.',
        response: {
          200: { ...OrderListResponseSchema, description: 'Список заявок' },
        },
      },
    },
    async () => store.listOrders(),
  )

  app.get(
    '/api/orders/:number',
    {
      schema: {
        tags: ['Заявки'],
        summary: 'Получить заявку целиком',
        description:
          'Возвращает документ заявки (`order`) и производные блоки: `summary` (итог и счётчики), `status` (этап, оплата, эффективное состояние кабинета), `invoice` (счёт), `meta` (версия и даты), `links`. Используется кабинетом покупателя на стенде и админкой.',
        params: NumberParamSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Заявка с производными блоками' },
          404: errorResponses[404],
        },
      },
    },
    async (request) => store.getOrderResponse(request.params.number),
  )

  app.put(
    '/api/orders/:number',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Заявки'],
        summary: 'Полностью заменить документ заявки (JSON-редактор)',
        description:
          'Принимает полный редактируемый документ заявки — тот же объект `order`, который возвращает `GET`. Используется JSON-редактором CRM. Сервер пересчитывает `lineTotalKopecks` и итог, проверяет бизнес-правила (пары «этап → оплата», статусы позиций, полноту подбора). Если документ не изменился, версия не увеличивается. Поддерживает заголовок `If-Match` для защиты от перезаписи чужой версии. **Требует Basic-аутентификацию.**',
        security: auth,
        params: NumberParamSchema,
        querystring: ChangeSourceQuerySchema,
        body: OrderDocumentInputSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request) => {
      const source: ChangeSource = request.query.source === 'form' ? 'form' : 'json'
      const action = source === 'form' ? 'Сохранение из формы CRM' : 'Сохранение из JSON-редактора'
      return store.replaceOrder(
        request.params.number,
        request.body,
        source,
        action,
        parseIfMatch(request.headers['if-match']),
      )
    },
  )

  app.patch(
    '/api/orders/:number',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Заявки'],
        summary: 'Частично обновить заявку',
        description:
          'Меняет только переданные поля верхнего уровня: `stage`, `paymentState`, `payer` (частичное слияние) и/или `items` (полная замена массива). Удобно для смены статуса или реквизитов без отправки всего документа. Результат проходит те же проверки, что и `PUT`. Поддерживает `If-Match`. **Требует Basic-аутентификацию.**',
        security: auth,
        params: NumberParamSchema,
        body: OrderPatchSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request) =>
      store.patchOrder(
        request.params.number,
        request.body,
        'api' as ChangeSource,
        'Частичное обновление через API',
        parseIfMatch(request.headers['if-match']),
      ),
  )

  app.post(
    '/api/orders/:number/reset',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Заявки'],
        summary: 'Сбросить заявку к демо-данным',
        description:
          'Возвращает заявку к исходному состоянию из `src/data/order.json`: этап «Подбираем товары», предварительный счёт, 9 подобранных позиций и 1 ожидающая. Если документ уже совпадает с демо-данными, версия не меняется и запись в истории не добавляется. **Требует Basic-аутентификацию.**',
        security: auth,
        params: NumberParamSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Заявка сброшена к демо-данным' },
          401: errorResponses[401],
          404: errorResponses[404],
        },
      },
    },
    async (request) => store.resetOrder(request.params.number),
  )

  app.get(
    '/api/orders/:number/invoice',
    {
      schema: {
        tags: ['Документы'],
        summary: 'Счёт заявки',
        description:
          'Метаданные счёта, привязанного к текущему состоянию оплаты: тип (`none` / `preliminary` / `final`), номер, заголовок, относительная ссылка на PDF и пояснение. PDF-файлы на стенде статические (учебные).',
        params: NumberParamSchema,
        response: {
          200: { ...InvoiceInfoSchema, description: 'Информация о счёте' },
          404: errorResponses[404],
        },
      },
    },
    async (request) => store.getOrderResponse(request.params.number).invoice,
  )

  app.get(
    '/api/orders/:number/history',
    {
      schema: {
        tags: ['Документы'],
        summary: 'История изменений заявки',
        description:
          'Журнал версий: кто/что изменил (источник `form`, `json`, `api`, `item`, `reset`, `seed`), когда и какие поля документа были затронуты. Записи идут от новых к старым (до 200 последних).',
        params: NumberParamSchema,
        response: {
          200: { ...HistoryResponseSchema, description: 'История изменений' },
          404: errorResponses[404],
        },
      },
    },
    async (request) => store.getHistory(request.params.number),
  )

  /* ------------------------------- Позиции --------------------------------- */

  app.post(
    '/api/orders/:number/items',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Позиции'],
        summary: 'Добавить позицию в заявку',
        description:
          'Создаёт новую позицию с `id = max(id) + 1`. Для статуса `matched`/`proposed` обязательны товар поставщика, артикул, цена и срок; для `pending` эти поля должны быть `null`. Сумма по позиции считается сервером. Если после операции на этапе «Подбираем товары» не осталось позиций в `pending`/`proposed`, заявка автоматически переходит в «Ждём вашего решения» (`awaiting_decision` / `awaiting_payment`). **Требует Basic-аутентификацию.**',
        security: auth,
        params: NumberParamSchema,
        body: OrderItemInputSchema,
        response: {
          201: { ...OrderResponseSchema, description: 'Позиция добавлена, возвращена обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request, reply) => {
      const result = await store.addItem(
        request.params.number,
        request.body as Omit<OrderItem, 'id'>,
        parseIfMatch(request.headers['if-match']),
      )
      return reply.code(201).send(result)
    },
  )

  app.put(
    '/api/orders/:number/items/:itemId',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Позиции'],
        summary: 'Полностью заменить позицию',
        description:
          'Заменяет данные позиции с указанным `itemId` (`id` берётся из URL; в теле его можно не передавать или передать совпадающим с URL). Удобно для «подбора» позиции: перевести `pending` в `matched` и заполнить товар поставщика, цену и срок. **Требует Basic-аутентификацию.**',
        security: auth,
        params: ItemParamsSchema,
        body: OrderItemInputSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Позиция заменена, возвращена обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request) =>
      store.replaceItem(
        request.params.number,
        Number(request.params.itemId),
        request.body as Omit<OrderItem, 'id'>,
        parseIfMatch(request.headers['if-match']),
      ),
  )

  app.patch(
    '/api/orders/:number/items/:itemId',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Позиции'],
        summary: 'Частично изменить позицию',
        description:
          'Меняет только переданные поля позиции. Например, чтобы подтвердить найденный вариант: `{ "status": "matched" }` — если это была последняя неподобранная позиция, заявка автоматически перейдёт в `awaiting_decision` / `awaiting_payment`. **Требует Basic-аутентификацию.**',
        security: auth,
        params: ItemParamsSchema,
        body: OrderItemPatchSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Позиция изменена, возвращена обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request) =>
      store.patchItem(
        request.params.number,
        Number(request.params.itemId),
        request.body as Record<string, unknown>,
        parseIfMatch(request.headers['if-match']),
      ),
  )

  app.delete(
    '/api/orders/:number/items/:itemId',
    {
      preHandler: requireAdmin,
      schema: {
        tags: ['Позиции'],
        summary: 'Удалить позицию',
        description:
          'Удаляет позицию из заявки и возвращает обновлённый документ. Нельзя удалить последнюю позицию или получить несогласованный этап (например, оставить `awaiting_decision` с неподобранными позициями). Если после удаления на этапе «Подбираем товары» не осталось `pending`/`proposed`, заявка автоматически переходит в `awaiting_decision` / `awaiting_payment`. **Требует Basic-аутентификацию.**',
        security: auth,
        params: ItemParamsSchema,
        response: {
          200: { ...OrderResponseSchema, description: 'Позиция удалена, возвращена обновлённая заявка' },
          ...errorResponses,
        },
      },
    },
    async (request) =>
      store.deleteItem(
        request.params.number,
        Number(request.params.itemId),
        parseIfMatch(request.headers['if-match']),
      ),
  )

  /* -------------------------- Обработка ошибок ----------------------------- */

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details && error.details.length > 0 ? { details: error.details } : {}),
        },
      })
    }

    const fastifyError = error as {
      statusCode?: number
      code?: string
      message?: string
      validation?: Array<{ instancePath?: string; params?: { missingProperty?: string }; message?: string }>
    }

    if (fastifyError.validation) {
      const toPath = (instancePath: string | undefined): string =>
        (instancePath ?? '')
          .split('/')
          .filter(Boolean)
          .reduce((acc, part) => {
            if (/^\d+$/.test(part)) return `${acc}[${part}]`
            return acc ? `${acc}.${part}` : part
          }, '')
      const mapped = fastifyError.validation.flatMap((issue) => {
        const params = issue.params as
          | {
              missingProperty?: string
              additionalProperty?: string
              additionalProperties?: string[]
              requiredProperties?: string[]
            }
          | undefined
        const basePath = toPath(issue.instancePath)
        const keys = [
          ...(params?.additionalProperties ?? []),
          ...(params?.additionalProperty ? [params.additionalProperty] : []),
          ...(params?.requiredProperties ?? []),
          ...(params?.missingProperty ? [params.missingProperty] : []),
        ]
        const message = issue.message ?? 'Некорректное значение'
        if (keys.length > 0) {
          return keys.map((key) => ({ path: basePath ? `${basePath}.${key}` : key, message }))
        }
        return [{ path: basePath, message }]
      })
      const extraPaths = mapped
        .filter((issue) => issue.message === 'schema is false' && issue.path)
        .map((issue) => issue.path)
      const details = mapped
        .filter((issue) => issue.message !== 'schema is false')
        .map((issue) =>
          !issue.path && issue.message.includes('additional propert') && extraPaths.length > 0
            ? { ...issue, path: extraPaths[0]! }
            : issue,
        )
        .filter(
          (issue, index, all) =>
            all.findIndex((candidate) => candidate.path === issue.path && candidate.message === issue.message) === index,
        )
      return reply.code(400).send({
        error: { code: 'BAD_REQUEST', message: 'Запрос не прошёл проверку схемы', details },
      })
    }

    const statusCode = fastifyError.statusCode
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      return reply.code(statusCode).send({
        error: {
          code: fastifyError.code ?? 'BAD_REQUEST',
          message: fastifyError.message ?? 'Некорректный запрос',
        },
      })
    }

    request.log.error(error)
    return reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Внутренняя ошибка сервера' },
    })
  })

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: `Маршрут ${request.method} ${request.url} не найден` },
      })
    }
    return reply.code(404).type('text/plain; charset=utf-8').send('404 — страница не найдена')
  })

  /* ------------------------ Админка (Basic Auth) --------------------------- */

  await app.register(async (adminScope) => {
    // Все маршруты админки (включая статику) закрыты HTTP Basic-аутентификацией.
    // Для API-клиентов без заголовка Accept: text/html отвечаем JSON-ошибкой.
    adminScope.addHook('onRequest', async (request, reply) => {
      if (isAdmin(request)) return

      reply.header('WWW-Authenticate', 'Basic realm="Order Cabinet CRM", charset="UTF-8"')
      reply.header('Cache-Control', 'no-store')

      const accept = request.headers.accept ?? ''
      if (accept.includes('text/html')) {
        return reply.code(401).type('text/html; charset=utf-8').send(unauthorizedHtml)
      }
      return reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: 'Требуется Basic-аутентификация администратора' },
      })
    })

    adminScope.get('/admin', { schema: { hide: true } }, async (_request, reply) => {
      reply.header('Location', '/admin/')
      return reply.code(302).send()
    })

    await adminScope.register(fastifyStatic, {
      root: resolve(options.adminDir),
      prefix: '/admin/',
      decorateReply: false,
      index: ['index.html'],
      cacheControl: false,
    })
  })

  /* ----------------------- Статика кабинета (dist) -------------------------- */

  // index.html отдаём с флагом живого API: кабинет поймёт, что работает на стенде,
  // и загрузит заявку из /api вместо встроенных демо-данных. На GitHub Pages флага нет.
  const indexSource = await readFile(resolve(options.distDir, 'index.html'), 'utf8').catch(() => null)
  if (indexSource !== null) {
    const injected = indexSource.replace(
      '</head>',
      `<script>${API_BASE_SCRIPT}</script></head>`,
    )
    app.get('/', { schema: { hide: true } }, async (_request, reply) => {
      reply.header('Cache-Control', 'no-store')
      reply.header('Content-Security-Policy', BUYER_CSP)
      return reply.type('text/html; charset=utf-8').send(injected)
    })
  }

  await app.register(fastifyStatic, {
    root: resolve(options.distDir),
    prefix: '/',
    index: ['index.html'],
    cacheControl: false,
  })

  return app
}
