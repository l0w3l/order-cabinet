/**
 * Базовая CRM стенда: редактирование заявки № 853933 двумя способами —
 * через форму (структурированные поля) и через сырой JSON.
 * Оба режима работают с одним REST API (PUT /api/orders/{number}?source=form|json).
 */

const ORDER_NUMBER = '853933'
const API_PREFIX = '/api'
const HISTORY_LIMIT = 8

const STAGES = [
  {
    value: 'received',
    label: 'Заявка получена',
    payment: 'not_billed',
    hint: 'Подбор ещё не начат: все позиции ожидают подбора, счёт не выставлен',
  },
  {
    value: 'matching',
    label: 'Подбираем товары',
    payment: 'preliminary_unpaid',
    hint: 'Идёт подбор: счёт предварительный, оплата ещё не требуется',
  },
  {
    value: 'awaiting_decision',
    label: 'Ждём вашего решения',
    payment: 'awaiting_payment',
    hint: 'Все позиции подобраны, счёт окончательный и ожидает оплаты',
  },
  {
    value: 'assembling',
    label: 'Собираем заказ',
    payment: 'paid',
    hint: 'Оплата получена, заказ собирается у поставщиков',
  },
  {
    value: 'shipped',
    label: 'Заказ в пути',
    payment: 'paid',
    hint: 'Заказ передан в доставку',
  },
  {
    value: 'delivered',
    label: 'Заказ доставлен',
    payment: 'paid',
    hint: 'Заявка закрыта',
  },
]

const PAYMENT_LABELS = {
  not_billed: 'Счёт не выставлен',
  preliminary_unpaid: 'Не оплачен',
  awaiting_payment: 'Ожидает оплаты',
  paid: 'Оплачен',
}

const PAYMENT_HINTS = {
  not_billed: 'счёт появится после начала подбора',
  preliminary_unpaid: 'предварительный счёт, оплата откроется после завершения подбора',
  awaiting_payment: 'окончательный счёт выставлен, ждём оплату',
  paid: 'оплата получена',
}

const ITEM_STATUSES = [
  { value: 'matched', label: 'Подобрано' },
  { value: 'pending', label: 'Ожидает подбора' },
  { value: 'proposed', label: 'Ждёт подтверждения' },
]

const SOURCE_LABELS = {
  seed: 'Демо-данные',
  form: 'Форма CRM',
  json: 'JSON-редактор',
  api: 'API',
  reset: 'Сброс к демо',
  item: 'Операция с позицией',
}

const state = {
  server: null,
  draft: null,
  history: [],
  tab: 'form',
  jsonText: '',
  jsonDirty: false,
  busy: false,
  errors: [],
  conflict: false,
}

/* ------------------------------- Утилиты --------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector))
const clone = (value) => JSON.parse(JSON.stringify(value))

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const rubles = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const formatRub = (kopecks) => `${rubles.format(kopecks / 100)} ₽`
const kopecksToInput = (kopecks) =>
  kopecks === null || kopecks === undefined || Number.isNaN(kopecks) ? '' : (kopecks / 100).toFixed(2)

function parseRubles(value) {
  const normalized = String(value).replace(/[\s\u00A0\u202F]/g, '').replace(',', '.')
  if (normalized === '') return null
  const num = Number(normalized)
  if (!Number.isFinite(num)) return Number.NaN
  return Math.round(num * 100)
}

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

function formatDate(iso) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? String(iso) : dateFormat.format(date)
}

const stageInfo = (stage) => STAGES.find((item) => item.value === stage) ?? STAGES[0]
const statusLabel = (status) => ITEM_STATUSES.find((item) => item.value === status)?.label ?? status

function computeLineTotal(item) {
  if (item.status === 'pending') return null
  if (
    typeof item.unitPriceKopecks !== 'number' ||
    !Number.isFinite(item.unitPriceKopecks) ||
    typeof item.quantity !== 'number' ||
    !Number.isFinite(item.quantity)
  ) {
    return null
  }
  return item.unitPriceKopecks * item.quantity
}

function summarizeDraft() {
  const items = state.draft?.items ?? []
  const matched = items.filter((item) => item.status === 'matched')
  const pending = items.filter((item) => item.status === 'pending')
  const proposed = items.filter((item) => item.status === 'proposed')
  const totalKopecks = matched.reduce((sum, item) => sum + (computeLineTotal(item) ?? 0), 0)
  return {
    itemsCount: items.length,
    matchedCount: matched.length,
    pendingCount: pending.length,
    proposedCount: proposed.length,
    totalKopecks,
    totalFinal: items.length > 0 && matched.length === items.length,
  }
}

function pretty(value) {
  return `${JSON.stringify(value, null, 2)}\n`
}

/**
 * Готовит черновик к отправке: обрезает строки, очищает поля pending-позиций
 * и пересчитывает lineTotalKopecks (сервер всё равно пересчитает сам).
 */
function normalizedDraft() {
  const doc = clone(state.draft)
  doc.items = doc.items.map((item) => {
    const isPending = item.status === 'pending'
    const clean = {
      id: item.id,
      clientName: String(item.clientName ?? '').trim(),
      status: item.status,
      supplierName: isPending ? null : String(item.supplierName ?? '').trim() || null,
      supplierSku: isPending ? null : String(item.supplierSku ?? '').trim() || null,
      quantity: Number(item.quantity),
      unit: String(item.unit ?? '').trim(),
      unitPriceKopecks: isPending
        ? null
        : typeof item.unitPriceKopecks === 'number' && Number.isFinite(item.unitPriceKopecks)
          ? item.unitPriceKopecks
          : null,
      lineTotalKopecks: null,
      shippingEta: isPending ? null : String(item.shippingEta ?? '').trim() || null,
    }
    clean.lineTotalKopecks = isPending ? null : computeLineTotal(clean)
    return clean
  })
  return doc
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function isDraftDirty() {
  if (!state.server || !state.draft) return false
  return stableStringify(normalizedDraft()) !== stableStringify(state.server.order)
}

/* --------------------------------- API ----------------------------------- */

async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${API_PREFIX}${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    const error = new Error(data?.error?.message || `Ошибка запроса (${response.status})`)
    error.status = response.status
    error.code = data?.error?.code
    error.details = Array.isArray(data?.error?.details) ? data.error.details : []
    throw error
  }

  return data
}

async function refreshHistory() {
  try {
    const data = await api(`/orders/${ORDER_NUMBER}/history`)
    state.history = Array.isArray(data?.items) ? data.items : []
  } catch {
    // История — вспомогательный блок, её недоступность не должна ломать редактор.
  }
}

/* ------------------------------- Загрузка -------------------------------- */

async function loadInitial() {
  hideLoadError()
  try {
    const [order, history] = await Promise.all([
      api(`/orders/${ORDER_NUMBER}`),
      api(`/orders/${ORDER_NUMBER}/history`).catch(() => ({ items: [] })),
    ])
    state.server = order
    state.draft = clone(order.order)
    state.history = Array.isArray(history?.items) ? history.items : []
    state.jsonText = pretty(order.order)
    state.jsonDirty = false
    state.errors = []
    renderAll()
  } catch (error) {
    showLoadError(error)
  }
}

function showLoadError(error) {
  const box = $('#load-error')
  box.hidden = false
  box.innerHTML = `
    <strong>Не удалось загрузить заявку из API</strong>
    <div style="margin-top:4px">${esc(error.message)}. Проверьте, что сервер стенда запущен, и обновите страницу.</div>
    <div style="margin-top:10px"><button class="btn btn-ghost btn-tiny" type="button" id="retry-load">Повторить</button></div>
  `
}

function hideLoadError() {
  const box = $('#load-error')
  box.hidden = true
  box.innerHTML = ''
}

/* ------------------------------- Рендер ---------------------------------- */

function renderAll() {
  renderTopbar()
  renderForm()
  syncTabs()
  if (!state.jsonDirty) {
    const editor = $('#json-editor')
    editor.value = state.jsonText
  }
  renderJsonMeta()
  renderSummary()
  renderErrors()
  updateDirty()
}

function captureTopbarFocus() {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !$('#topbar')?.contains(active)) return null
  return active.id || null
}

function focusTopbarHeading() {
  const heading = $('#topbar h1')
  if (!(heading instanceof HTMLElement)) return
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
  heading.focus({ preventScroll: true })
}

function restoreTopbarFocus(id) {
  if (!id) return
  const element = document.getElementById(id)
  if (element instanceof HTMLButtonElement && !element.disabled) {
    element.focus({ preventScroll: true })
    return
  }
  if (id === 'save-btn' || id === 'discard-btn') focusTopbarHeading()
}

function renderTopbar() {
  if (!state.draft || !state.server) return
  const focusId = captureTopbarFocus()
  const order = state.draft
  const info = stageInfo(order.stage)
  const payTone =
    order.paymentState === 'paid' ? 'matched' : order.paymentState === 'not_billed' ? 'neutral' : 'proposed'

  $('#nav-order-number').textContent = `№ ${order.number}`
  $('#nav-order-stage').textContent = info.label

  $('#topbar').innerHTML = `
    <div>
      <p class="eyebrow">Заявка · карточка менеджера</p>
      <h1 tabindex="-1">
        <span class="topbar-title-text">Заявка № ${esc(order.number)}</span>
        <span class="pill pill-stage" data-testid="topbar-stage">${esc(info.label)}</span>
        <span class="pill pill-${payTone}" data-testid="topbar-payment">${esc(PAYMENT_LABELS[order.paymentState] ?? order.paymentState)}</span>
      </h1>
      <p class="topbar-meta">
        <span>Версия ${state.server.meta.version}</span>
        <span>Обновлено: ${esc(formatDate(state.server.meta.updatedAt))}</span>
        <span>API: <code>GET /api/orders/${esc(order.number)}</code></span>
      </p>
    </div>
    <div class="topbar-actions">
      <a class="btn btn-ghost" href="/" target="_blank" rel="noopener" data-testid="open-buyer">Открыть кабинет ↗</a>
      <button class="btn btn-ghost" type="button" id="discard-btn" data-testid="discard-button" ${state.busy || !currentDirty() ? 'disabled' : ''}>Отменить правки</button>
      <button class="btn btn-ghost btn-danger-ghost" type="button" id="reset-btn" data-testid="reset-button" ${state.busy ? 'disabled' : ''}>Сбросить к демо</button>
      <button class="btn btn-primary" type="button" id="save-btn" data-testid="save-button" ${state.busy || !currentDirty() ? 'disabled' : ''}>${state.busy ? 'Сохраняю…' : 'Сохранить изменения'}</button>
    </div>
  `
  restoreTopbarFocus(focusId)
}

function currentDirty() {
  return state.tab === 'json' ? state.jsonDirty || isDraftDirty() : isDraftDirty()
}

function updateDirty() {
  const dirty = Boolean(state.server && state.draft && currentDirty())
  const flag = $('#dirty-flag')
  flag.hidden = !dirty
  const saveBtn = $('#save-btn')
  if (saveBtn) saveBtn.disabled = state.busy || !dirty
  const discardBtn = $('#discard-btn')
  if (discardBtn) discardBtn.disabled = state.busy || !dirty
}

/* -------------------------------- Форма ---------------------------------- */

function itemCardHtml(item, index) {
  const pending = item.status === 'pending'
  const total = computeLineTotal(item)
  const cardClass = pending ? 'is-pending' : item.status === 'proposed' ? 'is-proposed' : ''
  const statusOptions = ITEM_STATUSES.map(
    (option) => `<option value="${option.value}" ${option.value === item.status ? 'selected' : ''}>${esc(option.label)}</option>`,
  ).join('')
  const offerFields = pending
    ? `
      <p class="pending-note span-full">Позиция ожидает подбора: товар поставщика, цена и срок не заданы и не входят в итог. Смените статус на «Подобрано» или «Ждёт подтверждения», чтобы заполнить предложение.</p>
      <label class="field">
        <span>Статус позиции</span>
        <select data-item-index="${index}" data-field="status" data-path="items[${index}].status">${statusOptions}</select>
      </label>
      <label class="field">
        <span>Количество</span>
        <input type="number" min="1" step="1" inputmode="numeric" data-item-index="${index}" data-field="quantity" data-path="items[${index}].quantity" value="${esc(item.quantity)}" />
      </label>
      <label class="field">
        <span>Ед. изм.</span>
        <input data-item-index="${index}" data-field="unit" data-path="items[${index}].unit" value="${esc(item.unit)}" />
      </label>
    `
    : `
      <label class="field">
        <span>Статус позиции</span>
        <select data-item-index="${index}" data-field="status" data-path="items[${index}].status">${statusOptions}</select>
      </label>
      <label class="field">
        <span>Количество</span>
        <input type="number" min="1" step="1" inputmode="numeric" data-item-index="${index}" data-field="quantity" data-path="items[${index}].quantity" value="${esc(item.quantity)}" />
      </label>
      <label class="field">
        <span>Ед. изм.</span>
        <input data-item-index="${index}" data-field="unit" data-path="items[${index}].unit" value="${esc(item.unit)}" />
      </label>
      <label class="field span-2">
        <span>Товар поставщика</span>
        <input data-item-index="${index}" data-field="supplierName" data-path="items[${index}].supplierName" value="${esc(item.supplierName ?? '')}" />
      </label>
      <label class="field">
        <span>Артикул</span>
        <input data-item-index="${index}" data-field="supplierSku" data-path="items[${index}].supplierSku" value="${esc(item.supplierSku ?? '')}" />
      </label>
      <label class="field">
        <span>Цена за ед., ₽</span>
        <input inputmode="decimal" data-item-index="${index}" data-field="unitPrice" data-path="items[${index}].unitPriceKopecks" value="${esc(kopecksToInput(item.unitPriceKopecks))}" />
      </label>
      <label class="field span-3">
        <span>Срок отгрузки</span>
        <input data-item-index="${index}" data-field="shippingEta" data-path="items[${index}].shippingEta" value="${esc(item.shippingEta ?? '')}" />
      </label>
    `

  const totalText = pending
    ? 'Не входит в итог'
    : item.status === 'proposed'
      ? `${formatRub(total ?? 0)} · не входит в итог до подтверждения`
      : formatRub(total ?? 0)

  return `
    <article class="item-card ${cardClass}" data-item-index="${index}" data-item-id="${item.id}" data-testid="item-card">
      <header class="item-head">
        <div class="item-id">
          <span class="pos">№ ${item.id}</span>
          <span class="pill pill-${item.status}" data-item-pill="${index}">${esc(statusLabel(item.status))}</span>
        </div>
        <div class="item-head-right">
          <span class="item-total ${pending ? 'is-empty' : ''}" data-item-total="${index}">${esc(totalText)}</span>
          <button class="btn btn-tiny btn-danger-ghost" type="button" data-action="delete-item" data-index="${index}" data-testid="delete-item">Удалить</button>
        </div>
      </header>
      <div class="item-grid">
        <label class="field ${pending ? 'span-full' : 'span-2'}">
          <span>Позиция покупателя</span>
          <input data-item-index="${index}" data-field="clientName" data-path="items[${index}].clientName" value="${esc(item.clientName)}" />
        </label>
        ${offerFields}
      </div>
    </article>
  `
}

function captureFormFocus() {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return null
  if (!$('#order-form')?.contains(active)) return null
  const { path, role, field, itemIndex } = active.dataset
  if (!path && !role && !field) return null
  const isText =
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement
  return {
    path,
    role,
    field,
    itemIndex,
    selectionStart: isText ? active.selectionStart : null,
    selectionEnd: isText ? active.selectionEnd : null,
  }
}

function restoreFormFocus(snapshot) {
  if (!snapshot) return
  let element = null
  if (snapshot.path) {
    element = document.querySelector(`[data-path="${CSS.escape(snapshot.path)}"]`)
  }
  if (!element && snapshot.role) {
    element = document.querySelector(`[data-role="${CSS.escape(snapshot.role)}"]`)
  }
  if (!element && snapshot.field && snapshot.itemIndex !== undefined) {
    element = document.querySelector(
      `[data-field="${CSS.escape(snapshot.field)}"][data-item-index="${CSS.escape(snapshot.itemIndex)}"]`,
    )
  }
  if (!(element instanceof HTMLElement)) return
  element.focus({ preventScroll: true })
  if (
    snapshot.selectionStart !== null &&
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
  ) {
    try {
      element.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd ?? snapshot.selectionStart)
    } catch {
      // Некоторые типы input (number, email) не поддерживают setSelectionRange.
    }
  }
}

function renderForm() {
  if (!state.draft || !state.server) return
  const focusSnapshot = captureFormFocus()
  const draft = state.draft
  const info = stageInfo(draft.stage)
  const stageOptions = STAGES.map(
    (stage) => `<option value="${stage.value}" ${stage.value === draft.stage ? 'selected' : ''}>${esc(stage.label)}</option>`,
  ).join('')

  const itemsHtml = draft.items.length
    ? draft.items.map((item, index) => itemCardHtml(item, index)).join('')
    : '<p class="history-empty">В заявке нет позиций. Добавьте хотя бы одну, иначе сохранение вернёт ошибку.</p>'

  $('#order-form').innerHTML = `
    <div class="tab-panel">
      <section class="card">
        <div class="card-head">
          <div>
            <p class="eyebrow">01 · Статус</p>
            <h2>Этап обработки и оплата</h2>
          </div>
          <p class="card-hint">Этап определяет состояние оплаты и то, что видит покупатель. Этап и оплата всегда согласованы парой.</p>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>Этап обработки</span>
            <select data-role="stage" data-path="stage" data-testid="stage-select">${stageOptions}</select>
          </label>
          <div class="field">
            <span>Оплата (определяется этапом)</span>
            <div class="stage-box">
              <strong data-testid="payment-derived">${esc(PAYMENT_LABELS[draft.paymentState] ?? draft.paymentState)}</strong>
              <small>${esc(PAYMENT_HINTS[draft.paymentState] ?? '')}</small>
            </div>
          </div>
        </div>
        <p class="stage-hint" data-testid="stage-hint"><strong>${esc(info.label)}.</strong> ${esc(info.hint)}.</p>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <p class="eyebrow">02 · Плательщик</p>
            <h2>Покупатель и реквизиты</h2>
          </div>
          <p class="card-hint">Реквизиты показываются в кабинете покупателя и используются в счёте.</p>
        </div>
        <div class="form-grid">
          <label class="field span-2">
            <span>Наименование</span>
            <input data-payer-field="name" data-path="payer.name" data-testid="payer-name" value="${esc(draft.payer.name)}" />
          </label>
          <label class="field">
            <span>ИНН</span>
            <input data-payer-field="inn" data-path="payer.inn" data-testid="payer-inn" inputmode="numeric" value="${esc(draft.payer.inn)}" />
          </label>
          <label class="field">
            <span>КПП</span>
            <input data-payer-field="kpp" data-path="payer.kpp" data-testid="payer-kpp" inputmode="numeric" value="${esc(draft.payer.kpp)}" />
          </label>
          <label class="field">
            <span>Адрес</span>
            <input data-payer-field="address" data-path="payer.address" data-testid="payer-address" value="${esc(draft.payer.address)}" />
          </label>
          <label class="field">
            <span>Email</span>
            <input data-payer-field="email" data-path="payer.email" data-testid="payer-email" inputmode="email" value="${esc(draft.payer.email)}" />
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <p class="eyebrow">03 · Состав заявки</p>
            <h2>Позиции <span class="items-count" data-testid="items-count">${draft.items.length}</span></h2>
          </div>
          <p class="card-hint">Сумма по позиции считается как цена × количество. Позиции «Ожидает подбора» и «Ждёт подтверждения» не входят в итог.</p>
        </div>
        <div class="items-list" id="items-list" data-testid="items-list">${itemsHtml}</div>
        <div class="items-toolbar" style="margin-top: 14px">
          <button class="btn btn-dark" type="button" data-action="add-item" data-testid="add-item">+ Добавить позицию</button>
          <span class="items-count">Новая позиция получит следующий свободный номер</span>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <p class="eyebrow">Журнал</p>
            <h2>История изменений</h2>
          </div>
          <p class="card-hint">Кто и когда менял заявку: форма, JSON-редактор, API или сброс. Последние ${HISTORY_LIMIT} записей.</p>
        </div>
        ${historyHtml()}
      </section>
    </div>
  `

  applyInvalidMarks()
  restoreFormFocus(focusSnapshot)
}

/* ------------------------------- Черновик -------------------------------- */

function itemFor(index) {
  return state.draft?.items?.[index]
}

function updateItemTotal(index) {
  const item = itemFor(index)
  const output = document.querySelector(`[data-item-total="${index}"]`)
  if (!item || !output) return
  output.classList.toggle('is-empty', item.status === 'pending')
  output.textContent =
    item.status === 'pending'
      ? 'Не входит в итог'
      : item.status === 'proposed'
        ? `${formatRub(computeLineTotal(item) ?? 0)} · не входит в итог до подтверждения`
        : formatRub(computeLineTotal(item) ?? 0)
}

function renderSummary() {
  if (!state.draft) return
  const summary = summarizeDraft()
  const bar = $('#summary-bar')
  bar.innerHTML = `
    <span class="stat">Позиций <strong data-testid="summary-items">${summary.itemsCount}</strong></span>
    <span class="stat">Подобрано <strong data-testid="summary-matched">${summary.matchedCount}</strong></span>
    <span class="stat ${summary.pendingCount > 0 ? 'is-warn' : ''}">Ожидает подбора <strong>${summary.pendingCount}</strong></span>
    <span class="stat ${summary.proposedCount > 0 ? 'is-warn' : ''}">Ждёт подтверждения <strong>${summary.proposedCount}</strong></span>
    <span class="stat is-total">Итог по подобранным <strong data-testid="draft-total">${formatRub(summary.totalKopecks)}</strong></span>
    <span class="stat">${summary.totalFinal ? 'Итог окончательный' : 'Итог предварительный'}</span>
    <span class="summary-note">Черновик формы · версия на сервере: ${state.server?.meta?.version ?? '—'} · <code>GET /api/orders/${ORDER_NUMBER}</code></span>
  `
}

function historyHtml() {
  if (!state.history.length) {
    return '<p class="history-empty">Пока нет записей об изменениях.</p>'
  }
  const rows = state.history.slice(0, HISTORY_LIMIT).map((entry) => {
    const changed = Array.isArray(entry.changed) && entry.changed.length
      ? `<div class="history-changed">${entry.changed.map((path) => `<span class="chip">${esc(path)}</span>`).join('')}</div>`
      : ''
    return `
      <li class="history-item">
        <div class="history-version">v${esc(entry.version)}</div>
        <div class="history-body">
          <div class="history-title">${esc(entry.action)}</div>
          <div class="history-meta">${esc(SOURCE_LABELS[entry.source] ?? entry.source)} · ${esc(formatDate(entry.at))}</div>
          ${changed}
        </div>
      </li>
    `
  }).join('')
  return `<ol class="history-list" data-testid="history-list">${rows}</ol>`
}

function renderJsonMeta() {
  const meta = $('#json-meta')
  if (!meta) return
  const lines = state.jsonText ? state.jsonText.split('\n').length : 0
  const status = state.jsonDirty
    ? 'есть неприменённые правки — нажмите «Применить JSON»'
    : 'синхронизировано с сервером'
  meta.textContent = `${lines} строк · ${state.jsonText.length} символов · ${status}`
}

/* ------------------------------- Ошибки ---------------------------------- */

function renderErrors() {
  const panel = $('#error-panel')
  if (!state.errors.length) {
    panel.hidden = true
    panel.innerHTML = ''
  } else {
    panel.hidden = false
    panel.innerHTML = `
      <strong>Не удалось сохранить изменения</strong>
      <ul class="error-list">
        ${state.errors
          .map(
            (issue) =>
              `<li>${issue.path ? `<code>${esc(issue.path)}</code> — ` : ''}${esc(issue.message)}</li>`,
          )
          .join('')}
      </ul>
      ${
        state.conflict
          ? '<div style="margin-top:8px"><button class="btn btn-tiny btn-ghost" type="button" id="reload-server" data-testid="reload-server">Загрузить актуальную версию</button></div>'
          : ''
      }
    `
  }
  applyInvalidMarks()
}

function applyInvalidMarks() {
  $$('.is-invalid').forEach((element) => element.classList.remove('is-invalid'))
  if (!state.errors.length) return
  for (const issue of state.errors) {
    if (!issue.path) continue
    const field = document.querySelector(`[data-path="${CSS.escape(issue.path)}"]`)
    if (field) field.classList.add('is-invalid')
    const itemMatch = /^items\[(\d+)\]/.exec(issue.path)
    if (itemMatch) {
      const card = document.querySelector(`.item-card[data-item-index="${itemMatch[1]}"]`)
      if (card) card.classList.add('is-invalid')
    }
  }
}

/* ------------------------------- Действия -------------------------------- */

function showToast(message, isError = false) {
  const toast = $('#toast')
  toast.textContent = message
  toast.classList.toggle('is-error', isError)
  toast.hidden = false
  window.clearTimeout(showToast.timer)
  showToast.timer = window.setTimeout(() => {
    toast.hidden = true
  }, 3800)
}

function applyServerState(response) {
  state.server = response
  state.draft = clone(response.order)
  state.jsonText = pretty(response.order)
  state.jsonDirty = false
  state.errors = []
  state.conflict = false
  const editor = $('#json-editor')
  if (editor) editor.value = state.jsonText
}

function handleSaveError(error) {
  state.conflict = error.code === 'VERSION_CONFLICT'
  const details = Array.isArray(error.details) && error.details.length ? error.details : null
  if (state.conflict) {
    state.errors = [{ path: '', message: error.message }, ...(details ?? [])]
  } else {
    state.errors = details ?? [
      {
        path: '',
        message: `${error.message}${error.status === 401 ? '. Проверьте логин и пароль администратора.' : ''}`,
      },
    ]
  }
  renderErrors()
  const panel = $('#error-panel')
  panel.focus({ preventScroll: true })
  panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  showToast(error.message, true)
}

async function runSave(request, successMessage) {
  if (state.busy) return
  state.busy = true
  state.errors = []
  state.conflict = false
  let succeeded = false
  renderErrors()
  renderTopbar()
  try {
    const response = await request()
    applyServerState(response)
    await refreshHistory()
    renderAll()
    showToast(`${successMessage} · версия ${response.meta.version}`)
    succeeded = true
  } catch (error) {
    handleSaveError(error)
  } finally {
    state.busy = false
    renderTopbar()
    updateDirty()
    if (succeeded) focusTopbarHeading()
  }
}

function versionHeaders() {
  const version = state.server?.meta?.version
  return version ? { 'If-Match': `"${version}"` } : {}
}

function saveFromForm() {
  if (state.tab === 'json') {
    applyJson()
    return
  }
  return runSave(
    () =>
      api(`/orders/${ORDER_NUMBER}?source=form`, {
        method: 'PUT',
        headers: versionHeaders(),
        body: normalizedDraft(),
      }),
    'Сохранено из формы',
  )
}

function discardDraft() {
  if (state.busy || !state.server || !currentDirty()) return
  state.draft = clone(state.server.order)
  state.jsonText = pretty(state.server.order)
  state.jsonDirty = false
  state.errors = []
  state.conflict = false
  const editor = $('#json-editor')
  if (editor) editor.value = state.jsonText
  renderAll()
  showToast('Несохранённые изменения отменены')
  focusTopbarHeading()
}

async function reloadServerState() {
  if (state.busy) return
  try {
    const order = await api(`/orders/${ORDER_NUMBER}`)
    applyServerState(order)
    await refreshHistory()
    renderAll()
    showToast(`Загружена актуальная версия заявки · версия ${order.meta.version}`)
    focusTopbarHeading()
  } catch (error) {
    handleSaveError(error)
  }
}

function applyJson() {
  let parsed
  try {
    parsed = JSON.parse(state.jsonText)
  } catch (error) {
    state.errors = [{ path: 'JSON', message: `Синтаксическая ошибка: ${error.message}` }]
    renderErrors()
    showToast('Ошибка в JSON', true)
    return
  }
  return runSave(
    () =>
      api(`/orders/${ORDER_NUMBER}?source=json`, {
        method: 'PUT',
        headers: versionHeaders(),
        body: parsed,
      }),
    'JSON применён',
  )
}

function formatJson() {
  try {
    const parsed = JSON.parse(state.jsonText)
    state.jsonText = pretty(parsed)
    state.jsonDirty = true
    $('#json-editor').value = state.jsonText
    renderJsonMeta()
    updateDirty()
    state.errors = []
    renderErrors()
  } catch (error) {
    state.errors = [{ path: 'JSON', message: `Синтаксическая ошибка: ${error.message}` }]
    renderErrors()
    showToast('Ошибка в JSON', true)
  }
}

function reloadJsonFromDraft() {
  state.jsonText = pretty(state.draft)
  state.jsonDirty = false
  state.errors = []
  $('#json-editor').value = state.jsonText
  renderJsonMeta()
  renderErrors()
  updateDirty()
  showToast('Текст JSON обновлён из черновика формы')
}

async function resetOrder() {
  if (state.busy) return
  const confirmed = window.confirm(
    'Сбросить заявку к демо-данным из order.json? Все сохранённые изменения будут заменены.',
  )
  if (!confirmed) return
  state.busy = true
  state.errors = []
  let succeeded = false
  renderErrors()
  renderTopbar()
  try {
    const response = await api(`/orders/${ORDER_NUMBER}/reset`, { method: 'POST' })
    applyServerState(response)
    await refreshHistory()
    renderAll()
    showToast(`Заявка сброшена к демо-данным · версия ${response.meta.version}`)
    succeeded = true
  } catch (error) {
    handleSaveError(error)
  } finally {
    state.busy = false
    renderTopbar()
    updateDirty()
    if (succeeded) focusTopbarHeading()
  }
}

function switchTab(tab) {
  if (tab === state.tab) return
  if (state.tab === 'json' && tab === 'form' && state.jsonDirty) {
    const confirmed = window.confirm('Изменения в JSON не применены и будут потеряны. Перейти в форму?')
    if (!confirmed) return
  }
  state.tab = tab
  state.jsonDirty = false
  state.errors = []
  if (tab === 'json') {
    state.jsonText = pretty(state.draft)
    $('#json-editor').value = state.jsonText
  }
  syncTabs()
  renderJsonMeta()
  renderErrors()
  renderTopbar()
  updateDirty()
}

function syncTabs() {
  $$('.tab').forEach((button) => {
    const active = button.dataset.tab === state.tab
    button.classList.toggle('is-active', active)
    button.setAttribute('aria-selected', active ? 'true' : 'false')
    button.tabIndex = active ? 0 : -1
  })
  $('#tab-form').hidden = state.tab !== 'form'
  $('#tab-json').hidden = state.tab !== 'json'
}

function addItem() {
  if (state.tab !== 'form') return
  const nextId = state.draft.items.reduce((max, item) => Math.max(max, item.id), 0) + 1
  state.draft.items.push({
    id: nextId,
    clientName: '',
    supplierName: null,
    supplierSku: null,
    quantity: 1,
    unit: 'шт.',
    unitPriceKopecks: null,
    lineTotalKopecks: null,
    shippingEta: null,
    status: 'pending',
  })
  state.errors = []
  renderErrors()
  renderForm()
  renderSummary()
  updateDirty()
  const cards = $$('.item-card')
  const last = cards[cards.length - 1]
  last?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  last?.querySelector('[data-field="clientName"]')?.focus({ preventScroll: true })
}

function deleteItem(index) {
  const item = state.draft?.items?.[index]
  if (!item) return
  const label = item.clientName ? `№ ${item.id} «${item.clientName}»` : `№ ${item.id}`
  const confirmed = window.confirm(
    `Удалить позицию ${label} из черновика? Изменение применится только после нажатия «Сохранить изменения».`,
  )
  if (!confirmed) return
  state.draft.items.splice(index, 1)
  state.errors = []
  renderErrors()
  renderForm()
  renderSummary()
  updateDirty()
  const deleteButtons = $$('[data-testid="delete-item"]')
  const nextFocus =
    deleteButtons[Math.min(index, deleteButtons.length - 1)] ?? $('[data-testid="add-item"]')
  nextFocus?.focus({ preventScroll: true })
}

/* ---------------------------- Обработчики -------------------------------- */

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null
  if (!target) return

  const tabButton = target.closest('[data-tab]')
  if (tabButton) {
    switchTab(tabButton.dataset.tab)
    return
  }

  const actionButton = target.closest('[data-action]')
  if (actionButton) {
    const action = actionButton.dataset.action
    if (action === 'add-item') addItem()
    if (action === 'delete-item') deleteItem(Number(actionButton.dataset.index))
    return
  }

  if (target.closest('#save-btn')) {
    saveFromForm()
    return
  }
  if (target.closest('#discard-btn')) {
    discardDraft()
    return
  }
  if (target.closest('#reload-server')) {
    reloadServerState()
    return
  }
  if (target.closest('#reset-btn')) {
    resetOrder()
    return
  }
  if (target.closest('#json-apply')) {
    applyJson()
    return
  }
  if (target.closest('#json-format')) {
    formatJson()
    return
  }
  if (target.closest('#json-reload')) {
    reloadJsonFromDraft()
    return
  }
  if (target.closest('#retry-load')) {
    loadInitial()
  }
})

const form = $('#order-form')

form.addEventListener('input', (event) => {
  const target = event.target
  if (!(target instanceof HTMLInputElement) || !state.draft) return

  if (target.dataset.payerField) {
    state.draft.payer[target.dataset.payerField] = target.value
    renderSummary()
    updateDirty()
    return
  }

  const index = Number(target.dataset.itemIndex)
  const field = target.dataset.field
  const item = itemFor(index)
  if (!item || !field) return

  if (field === 'quantity') {
    const parsed = Number.parseInt(target.value, 10)
    item.quantity = Number.isFinite(parsed) ? parsed : 0
  } else if (field === 'unitPrice') {
    const parsed = parseRubles(target.value)
    item.unitPriceKopecks = Number.isNaN(parsed) ? null : parsed
    target.classList.toggle('is-invalid', Number.isNaN(parsed))
    item.lineTotalKopecks = computeLineTotal(item)
  } else {
    item[field] = target.value
  }

  updateItemTotal(index)
  renderSummary()
  updateDirty()
})

form.addEventListener('focusout', (event) => {
  const target = event.target
  if (!(target instanceof HTMLInputElement) || target.dataset.field !== 'unitPrice') return
  const index = Number(target.dataset.itemIndex)
  const item = itemFor(index)
  if (!item) return
  if (typeof item.unitPriceKopecks === 'number' && Number.isFinite(item.unitPriceKopecks)) {
    target.value = kopecksToInput(item.unitPriceKopecks)
    target.classList.remove('is-invalid')
  }
})

form.addEventListener('change', (event) => {
  const target = event.target
  if (!(target instanceof HTMLSelectElement) || !state.draft) return

  if (target.dataset.role === 'stage') {
    state.draft.stage = target.value
    state.draft.paymentState = stageInfo(target.value).payment
    state.errors = []
    renderErrors()
    renderForm()
    renderTopbar()
    renderSummary()
    updateDirty()
    return
  }

  if (target.dataset.field === 'status') {
    const index = Number(target.dataset.itemIndex)
    const item = itemFor(index)
    if (!item) return
    item.status = target.value
    if (item.status === 'pending') {
      item.supplierName = null
      item.supplierSku = null
      item.unitPriceKopecks = null
      item.shippingEta = null
      item.lineTotalKopecks = null
    }
    state.errors = []
    renderErrors()
    renderForm()
    renderSummary()
    updateDirty()
  }
})

const jsonEditor = $('#json-editor')

jsonEditor.addEventListener('input', () => {
  state.jsonText = jsonEditor.value
  state.jsonDirty = true
  renderJsonMeta()
  updateDirty()
})

jsonEditor.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !event.shiftKey) {
    event.preventDefault()
    const { selectionStart, selectionEnd, value } = jsonEditor
    jsonEditor.value = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`
    jsonEditor.selectionStart = jsonEditor.selectionEnd = selectionStart + 2
    state.jsonText = jsonEditor.value
    state.jsonDirty = true
    renderJsonMeta()
    updateDirty()
  }
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    applyJson()
  }
})

// Стрелки переключают вкладки, когда фокус на табах (паттерн ARIA tabs).
$('.tabs').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const nextTab = state.tab === 'form' ? 'json' : 'form'
  switchTab(nextTab)
  $(`[data-tab="${nextTab}"]`)?.focus()
})

// Ctrl/Cmd+S сохраняет текущий режим (форму или JSON).
document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (!state.busy && state.server) saveFromForm()
  }
})

// Обновляем данные, если вкладку вернули после изменений в другой вкладке (например, из API).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return
  if (state.busy || state.tab === 'json' && state.jsonDirty || isDraftDirty()) return
  api(`/orders/${ORDER_NUMBER}`)
    .then(async (order) => {
      if (order.meta.version !== state.server?.meta?.version) {
        applyServerState(order)
        await refreshHistory()
        renderAll()
        showToast(`Заявка обновлена на сервере · версия ${order.meta.version}`)
      }
    })
    .catch(() => {})
})

loadInitial()
