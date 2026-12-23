import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  ApiError,
  buildOrderResponse,
  computeSummary,
  diffDocuments,
  effectiveScenario,
  mergePatch,
  validateAndNormalizeDocument,
  PAYMENT_LABELS,
  STAGE_LABELS,
  type OrderDocument,
  type OrderItem,
  type OrderMeta,
  type OrderResponse,
  type ValidationIssue,
} from './domain'

export type ChangeSource = 'seed' | 'form' | 'json' | 'api' | 'reset' | 'item'

export interface HistoryEntry {
  version: number
  at: string
  source: ChangeSource
  action: string
  changed: string[]
}

export interface OrderListItem {
  number: string
  stage: string
  stageLabel: string
  paymentState: string
  paymentLabel: string
  effectiveScenario: string
  itemsCount: number
  matchedCount: number
  pendingCount: number
  proposedCount: number
  totalKopecks: number
  totalFinal: boolean
  updatedAt: string
  version: number
}

interface PersistedOrder {
  order: OrderDocument
  meta: OrderMeta
}

export interface OrderStoreOptions {
  dataDir: string
  /** Начальный документ (из src/data/order.json); используется при первом запуске и при сбросе. */
  seedFactory: () => OrderDocument
  maxHistory?: number
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(tmpPath, filePath)
}

interface ReadJsonResult<T> {
  exists: boolean
  value: T | null
  error: string | null
}

async function readJsonFile<T>(filePath: string): Promise<ReadJsonResult<T>> {
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { exists: false, value: null, error: null }
    }
    return { exists: true, value: null, error: error instanceof Error ? error.message : String(error) }
  }
  try {
    return { exists: true, value: JSON.parse(raw) as T, error: null }
  } catch (error) {
    return { exists: true, value: null, error: error instanceof Error ? error.message : String(error) }
  }
}

/** Битый файл не удаляем: переносим рядом с резервным именем, чтобы данные можно было спасти. */
async function quarantineFile(filePath: string, reason: string): Promise<void> {
  const backupPath = `${filePath}.corrupt-${Date.now()}`
  try {
    await rename(filePath, backupPath)
    process.emitWarning(`${reason} Резервная копия: ${backupPath}`)
  } catch {
    process.emitWarning(`${reason} Резервную копию создать не удалось.`)
  }
}

/**
 * JSON-хранилище заявок для стенда: один документ в памяти процесса + атомарная
 * запись в DATA_DIR/order.json и журнал изменений в DATA_DIR/history.json.
 * Мутации сериализованы очередью, чтение отдаёт текущее состояние.
 */
export class OrderStore {
  private readonly dataDir: string
  private readonly seedFactory: () => OrderDocument
  private readonly maxHistory: number
  private state: PersistedOrder
  private history: HistoryEntry[]
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    dataDir: string,
    seedFactory: () => OrderDocument,
    maxHistory: number,
    state: PersistedOrder,
    history: HistoryEntry[],
  ) {
    this.dataDir = dataDir
    this.seedFactory = seedFactory
    this.maxHistory = maxHistory
    this.state = state
    this.history = history
  }

  private get orderFile(): string {
    return join(this.dataDir, 'order.json')
  }

  private get historyFile(): string {
    return join(this.dataDir, 'history.json')
  }

  static async open(options: OrderStoreOptions): Promise<OrderStore> {
    const { dataDir, seedFactory, maxHistory = 200 } = options
    await mkdir(dataDir, { recursive: true })

    const orderFile = join(dataDir, 'order.json')
    const historyFile = join(dataDir, 'history.json')

    const orderRead = await readJsonFile<PersistedOrder>(orderFile)
    const historyRead = await readJsonFile<HistoryEntry[]>(historyFile)
    const now = new Date().toISOString()

    let persisted: PersistedOrder | null = null
    if (orderRead.value !== null) {
      try {
        const raw = orderRead.value as Partial<PersistedOrder>
        const order = validateAndNormalizeDocument(raw.order)
        const rawMeta = raw.meta
        const validMeta = rawMeta !== undefined && rawMeta !== null
        persisted = {
          order,
          meta: {
            version:
              validMeta && Number.isInteger(rawMeta.version) && rawMeta.version > 0
                ? rawMeta.version
                : 1,
            createdAt:
              validMeta && typeof rawMeta.createdAt === 'string' && rawMeta.createdAt
                ? rawMeta.createdAt
                : now,
            updatedAt:
              validMeta && typeof rawMeta.updatedAt === 'string' && rawMeta.updatedAt
                ? rawMeta.updatedAt
                : now,
          },
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        await quarantineFile(
          orderFile,
          `order.json не прошёл проверку (${message}). Заявка пересоздана из демо-данных.`,
        )
      }
    } else if (orderRead.exists) {
      await quarantineFile(
        orderFile,
        `Не удалось прочитать order.json (${orderRead.error ?? 'неизвестная ошибка'}). Заявка пересоздана из демо-данных.`,
      )
    }

    if (persisted) {
      // Валидная заявка важнее журнала: при отсутствии или порче history.json
      // сохраняем order.json и восстанавливаем историю, а не откатываемся к seed.
      let history: HistoryEntry[] | null =
        historyRead.value !== null && Array.isArray(historyRead.value) ? historyRead.value : null

      if (history === null && historyRead.exists) {
        await quarantineFile(
          historyFile,
          `history.json повреждён (${historyRead.error ?? 'ожидался массив'}). Журнал восстановлен.`,
        )
      }

      if (history === null) {
        history = [
          {
            version: persisted.meta.version,
            at: persisted.meta.updatedAt,
            source: 'seed',
            action: historyRead.exists
              ? 'Журнал изменений восстановлен при запуске'
              : 'Журнал изменений создан по сохранённой заявке',
            changed: [],
          },
        ]
        await writeJsonAtomic(historyFile, history)
      }

      return new OrderStore(dataDir, seedFactory, maxHistory, persisted, history)
    }

    if (historyRead.exists) {
      await quarantineFile(
        historyFile,
        historyRead.value === null
          ? `history.json повреждён (${historyRead.error ?? 'неизвестная ошибка'}). Журнал пересоздан.`
          : 'order.json пересоздан из демо-данных — прежний журнал сохранён отдельной резервной копией.',
      )
    }

    const order = seedFactory()
    const initialState: PersistedOrder = {
      order,
      meta: { version: 1, createdAt: now, updatedAt: now },
    }
    const initialHistory: HistoryEntry[] = [
      {
        version: 1,
        at: now,
        source: 'seed',
        action: 'Заявка создана из демо-данных order.json',
        changed: [],
      },
    ]

    const store = new OrderStore(dataDir, seedFactory, maxHistory, initialState, initialHistory)
    await writeJsonAtomic(historyFile, initialHistory)
    await writeJsonAtomic(orderFile, initialState)
    return store
  }

  private notFound(number: string): ApiError {
    return new ApiError(404, 'ORDER_NOT_FOUND', `Заявка №${number} не найдена`)
  }

  private assertVersion(expectedVersion: number | undefined): void {
    if (expectedVersion === undefined) return
    if (expectedVersion !== this.state.meta.version) {
      throw new ApiError(
        409,
        'VERSION_CONFLICT',
        `Заявка уже изменена другим запросом: версия на сервере ${this.state.meta.version}, ожидалась ${expectedVersion}. Загрузите актуальные данные и повторите.`,
        [{ path: 'If-Match', message: `Актуальная версия: ${this.state.meta.version}` }],
      )
    }
  }

  private assertNumber(number: string): void {
    if (this.state.order.number !== number) {
      throw this.notFound(number)
    }
  }

  private response(): OrderResponse {
    return buildOrderResponse(this.state.order, this.state.meta)
  }

  getOrderResponse(number: string): OrderResponse {
    this.assertNumber(number)
    return this.response()
  }

  listOrders(): { items: OrderListItem[] } {
    const { order, meta } = this.state
    const summary = computeSummary(order.items)
    return {
      items: [
        {
          number: order.number,
          stage: order.stage,
          stageLabel: STAGE_LABELS[order.stage],
          paymentState: order.paymentState,
          paymentLabel: PAYMENT_LABELS[order.paymentState],
          effectiveScenario: effectiveScenario(order.stage, order.items),
          itemsCount: summary.itemsCount,
          matchedCount: summary.matchedCount,
          pendingCount: summary.pendingCount,
          proposedCount: summary.proposedCount,
          totalKopecks: summary.totalKopecks,
          totalFinal: summary.totalFinal,
          updatedAt: meta.updatedAt,
          version: meta.version,
        },
      ],
    }
  }

  getHistory(number: string): { items: HistoryEntry[] } {
    this.assertNumber(number)
    // В памяти история хранится от новых записей к старым.
    return { items: [...this.history] }
  }

  /* ------------------------- мутации (последовательные) ------------------------- */

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  private async commit(candidate: OrderDocument, source: ChangeSource, action: string): Promise<OrderResponse> {
    const normalized = validateAndNormalizeDocument(candidate)
    const changed = diffDocuments(this.state.order, normalized)

    if (changed.length === 0) {
      // Документ не изменился — не плодим версии и записи в истории.
      return this.response()
    }

    const now = new Date().toISOString()
    const nextMeta: OrderMeta = {
      version: this.state.meta.version + 1,
      createdAt: this.state.meta.createdAt,
      updatedAt: now,
    }

    await writeJsonAtomic(this.orderFile, { order: normalized, meta: nextMeta })

    const entry: HistoryEntry = { version: nextMeta.version, at: now, source, action, changed }
    const nextHistory = [entry, ...this.history].slice(0, this.maxHistory)
    await writeJsonAtomic(this.historyFile, nextHistory)

    this.state = { order: normalized, meta: nextMeta }
    this.history = nextHistory
    return this.response()
  }

  /**
   * Операции над позициями могут завершить подбор: если на этапе «Подбираем товары»
   * не осталось pending/proposed позиций, заявка автоматически переходит в
   * «Ждём вашего решения» (оплата — «Ожидает оплаты»), чтобы не требовать двух шагов.
   */
  private withAutoAdvance(candidate: OrderDocument): OrderDocument {
    if (candidate.stage !== 'matching') return candidate
    const summary = computeSummary(candidate.items)
    if (summary.itemsCount > 0 && summary.pendingCount + summary.proposedCount === 0) {
      return { ...candidate, stage: 'awaiting_decision', paymentState: 'awaiting_payment' }
    }
    return candidate
  }

  private ensureDocumentNumber(candidate: OrderDocument, number: string): OrderDocument {
    if (candidate.number !== number) {
      const issues: ValidationIssue[] = [
        { path: 'number', message: `Номер заявки в документе (${candidate.number}) должен совпадать с номером в URL (${number})` },
      ]
      throw new ApiError(422, 'VALIDATION_ERROR', 'Документ заявки не прошёл проверку.', issues)
    }
    return candidate
  }

  replaceOrder(
    number: string,
    input: unknown,
    source: ChangeSource,
    action: string,
    expectedVersion?: number,
  ): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      const candidate = validateAndNormalizeDocument(input)
      this.ensureDocumentNumber(candidate, number)
      return this.commit(candidate, source, action)
    })
  }

  patchOrder(
    number: string,
    patch: unknown,
    source: ChangeSource,
    action: string,
    expectedVersion?: number,
  ): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      const candidateInput = mergePatch(this.state.order, patch)
      const candidate = validateAndNormalizeDocument(candidateInput)
      return this.commit(candidate, source, action)
    })
  }

  resetOrder(number: string): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      const seed = validateAndNormalizeDocument(this.seedFactory())
      return this.commit(seed, 'reset', 'Сброс к демо-данным из order.json')
    })
  }

  addItem(number: string, itemInput: Omit<OrderItem, 'id'>, expectedVersion?: number): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      const nextId = this.state.order.items.reduce((max, item) => Math.max(max, item.id), 0) + 1
      const candidate = this.withAutoAdvance({
        ...this.state.order,
        items: [...this.state.order.items, { ...itemInput, id: nextId, lineTotalKopecks: null }],
      })
      return this.commit(candidate, 'item', `Добавлена позиция №${nextId}`)
    })
  }

  private assertItemIdMatches(itemId: number, input: unknown): void {
    if (typeof input !== 'object' || input === null) return
    const providedId = (input as { id?: unknown }).id
    if (providedId !== undefined && providedId !== itemId) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Позиция не прошла проверку.', [
        {
          path: 'id',
          message: `id позиции в теле (${String(providedId)}) должен совпадать с id в URL (${itemId})`,
        },
      ])
    }
  }

  replaceItem(
    number: string,
    itemId: number,
    itemInput: Omit<OrderItem, 'id'>,
    expectedVersion?: number,
  ): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      this.assertItemIdMatches(itemId, itemInput)
      const index = this.state.order.items.findIndex((item) => item.id === itemId)
      if (index === -1) {
        throw new ApiError(404, 'ITEM_NOT_FOUND', `Позиция №${itemId} не найдена в заявке №${number}`)
      }
      const items = [...this.state.order.items]
      items[index] = { ...itemInput, id: itemId, lineTotalKopecks: null }
      return this.commit(this.withAutoAdvance({ ...this.state.order, items }), 'item', `Изменена позиция №${itemId}`)
    })
  }

  patchItem(
    number: string,
    itemId: number,
    patch: Record<string, unknown>,
    expectedVersion?: number,
  ): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      this.assertItemIdMatches(itemId, patch)
      const index = this.state.order.items.findIndex((item) => item.id === itemId)
      if (index === -1) {
        throw new ApiError(404, 'ITEM_NOT_FOUND', `Позиция №${itemId} не найдена в заявке №${number}`)
      }
      const current = this.state.order.items[index]!
      const { id: _ignoredId, ...safePatch } = patch
      const items = [...this.state.order.items]
      items[index] = { ...current, ...safePatch, id: itemId, lineTotalKopecks: null } as OrderItem
      return this.commit(this.withAutoAdvance({ ...this.state.order, items }), 'item', `Изменена позиция №${itemId}`)
    })
  }

  deleteItem(number: string, itemId: number, expectedVersion?: number): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      this.assertVersion(expectedVersion)
      if (!this.state.order.items.some((item) => item.id === itemId)) {
        throw new ApiError(404, 'ITEM_NOT_FOUND', `Позиция №${itemId} не найдена в заявке №${number}`)
      }
      const candidate = this.withAutoAdvance({
        ...this.state.order,
        items: this.state.order.items.filter((item) => item.id !== itemId),
      })
      return this.commit(candidate, 'item', `Удалена позиция №${itemId}`)
    })
  }

  /** Для тестов и отладки: снимок состояния без возможности менять его извне. */
  snapshot(): PersistedOrder {
    return clone(this.state)
  }
}
