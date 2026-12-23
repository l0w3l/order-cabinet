import { useCallback, useEffect, useState } from 'react'
import type { ApiOrderResponse } from '../domain/liveOrder'

const ORDER_NUMBER = '853933'
/** Пока вкладка открыта, раз в 10 секунд проверяем изменения из CRM/API. */
export const LIVE_POLL_INTERVAL_MS = 10_000

/** Базовый адрес API, который подставляет сервер стенда; на статике — null. */
export function getApiBase(): string | null {
  if (typeof window === 'undefined') return null
  const value = (window as Window & { __ORDER_API_BASE__?: string }).__ORDER_API_BASE__
  return typeof value === 'string' && value ? value.replace(/\/$/, '') : null
}

/** Ссылки на инструменты стенда для футера (API, CRM, Swagger). */
export function getStandLinks(orderNumber: string): { api: string; crm: string; docs: string } | null {
  const apiBase = getApiBase()
  if (!apiBase) return null
  const root = /^https?:\/\//.test(apiBase)
    ? `${apiBase.replace(/\/api$/, '')}/`
    : './'
  return {
    api: `${apiBase}/orders/${orderNumber}`,
    crm: `${root}admin/`,
    docs: `${root}docs`,
  }
}

function isApiOrderResponse(value: unknown): value is ApiOrderResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { order?: { items?: unknown }; status?: { effectiveScenario?: unknown } }
  return (
    typeof candidate.status?.effectiveScenario === 'string' &&
    typeof candidate.order === 'object' &&
    candidate.order !== null &&
    Array.isArray(candidate.order.items)
  )
}

interface LiveSnapshot {
  key: string
  data: ApiOrderResponse | null
  failed: boolean
}

export interface LiveOrderState {
  data: ApiOrderResponse | null
  /** Последняя попытка загрузить/обновить заявку из API завершилась ошибкой. */
  failed: boolean
  reload: () => void
}

/**
 * Загружает «живую» заявку с API стенда (GET /api/orders/853933).
 *
 * Сервер стенда подставляет window.__ORDER_API_BASE__ в index.html. На статическом
 * хостинге (GitHub Pages) флага нет — запрос к API не делается вовсе, и кабинет
 * работает на встроенных демо-данных. При возврате на вкладку и раз в 10 секунд данные
 * перезапрашиваются, чтобы правки из CRM были видны без перезагрузки. Устаревшие ответы отбрасываются
 * (AbortController + счётчик запросов), а ошибка сети показывается, а не скрывается.
 */
export function useLiveOrder(enabled: boolean): LiveOrderState {
  const apiBase = getApiBase()
  const activeKey = enabled && apiBase ? apiBase : null
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (!activeKey) return

    let cancelled = false
    let requestSeq = 0
    let lastLoadAt = 0
    let controller: AbortController | null = null

    const markFailed = () => {
      setSnapshot((previous) =>
        previous?.key === activeKey
          ? { ...previous, failed: true }
          : { key: activeKey, data: null, failed: true },
      )
    }

    const load = async () => {
      lastLoadAt = Date.now()
      controller?.abort()
      const currentController = new AbortController()
      controller = currentController
      const seq = ++requestSeq

      try {
        const response = await fetch(`${activeKey}/orders/${ORDER_NUMBER}`, {
          headers: { Accept: 'application/json' },
          signal: currentController.signal,
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const contentType = response.headers.get('content-type') ?? ''
        if (!contentType.includes('application/json')) throw new Error('Unexpected content type')
        const data: unknown = await response.json()
        if (cancelled || seq !== requestSeq) return
        if (isApiOrderResponse(data)) {
          setSnapshot((previous) => {
            // Опрос раз в 10 секунд не должен вызывать лишние перерисовки, если ничего не изменилось.
            if (
              previous?.key === activeKey &&
              !previous.failed &&
              previous.data?.meta.updatedAt === data.meta.updatedAt &&
              previous.data?.meta.version === data.meta.version
            ) {
              return previous
            }
            return { key: activeKey, data, failed: false }
          })
        } else {
          markFailed()
        }
      } catch {
        // Отменённый запрос или устаревший ответ не считается ошибкой.
        if (cancelled || seq !== requestSeq || currentController.signal.aborted) return
        markFailed()
      }
    }

    void load()

    const onVisible = () => {
      // visibilitychange и focus часто приходят парой — не дублируем запрос
      if (document.visibilityState === 'visible' && Date.now() - lastLoadAt > 500) void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, LIVE_POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      controller?.abort()
      window.clearInterval(pollTimer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [activeKey, reloadToken])

  const reload = useCallback(() => setReloadToken((value) => value + 1), [])
  const current = activeKey && snapshot?.key === activeKey ? snapshot : null

  return { data: current?.data ?? null, failed: current?.failed ?? false, reload }
}
