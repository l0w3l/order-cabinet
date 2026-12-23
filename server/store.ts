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

async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, 'utf8')
    return JSON.parse(raw) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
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

    const persisted = await readJsonIfExists<PersistedOrder>(orderFile)
    const history = await readJsonIfExists<HistoryEntry[]>(historyFile)

    if (persisted && history && Array.isArray(history)) {
      // Данные на диске тоже проходят проверку: битый файл не должен ронять API молча.
      try {
        persisted.order = validateAndNormalizeDocument(persisted.order)
        return new OrderStore(dataDir, seedFactory, maxHistory, persisted, history)
      } catch {
        // Повреждённый файл заменяем seed-документом ниже.
      }
    }

    const now = new Date().toISOString()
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

  replaceOrder(number: string, input: unknown, source: ChangeSource, action: string): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      const candidate = validateAndNormalizeDocument(input)
      this.ensureDocumentNumber(candidate, number)
      return this.commit(candidate, source, action)
    })
  }

  patchOrder(number: string, patch: unknown, source: ChangeSource, action: string): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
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

  addItem(number: string, itemInput: Omit<OrderItem, 'id'>): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      const nextId = this.state.order.items.reduce((max, item) => Math.max(max, item.id), 0) + 1
      const candidate = this.withAutoAdvance({
        ...this.state.order,
        items: [...this.state.order.items, { ...itemInput, id: nextId, lineTotalKopecks: null }],
      })
      return this.commit(candidate, 'item', `Добавлена позиция №${nextId}`)
    })
  }

  replaceItem(number: string, itemId: number, itemInput: Omit<OrderItem, 'id'>): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
      const index = this.state.order.items.findIndex((item) => item.id === itemId)
      if (index === -1) {
        throw new ApiError(404, 'ITEM_NOT_FOUND', `Позиция №${itemId} не найдена в заявке №${number}`)
      }
      const items = [...this.state.order.items]
      items[index] = { ...itemInput, id: itemId, lineTotalKopecks: null }
      return this.commit(this.withAutoAdvance({ ...this.state.order, items }), 'item', `Изменена позиция №${itemId}`)
    })
  }

  patchItem(number: string, itemId: number, patch: Record<string, unknown>): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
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

  deleteItem(number: string, itemId: number): Promise<OrderResponse> {
    return this.enqueue(async () => {
      this.assertNumber(number)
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
