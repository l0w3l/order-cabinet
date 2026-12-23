import { useEffect, useState } from 'react'
import type { ApiOrderResponse } from '../domain/liveOrder'

const ORDER_NUMBER = '853933'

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
  data: ApiOrderResponse
}

/**
 * Загружает «живую» заявку с API стенда (GET /api/orders/853933).
 *
 * Сервер стенда подставляет window.__ORDER_API_BASE__ в index.html. На статическом
 * хостинге (GitHub Pages) флага нет — запрос к API не делается вовсе, и кабинет
 * работает на встроенных демо-данных. При возврате на вкладку данные перезапрашиваются,
 * чтобы правки из CRM были видны без перезагрузки.
 */
export function useLiveOrder(enabled: boolean): ApiOrderResponse | null {
  const apiBase =
    typeof window === 'undefined'
      ? undefined
      : (window as Window & { __ORDER_API_BASE__?: string }).__ORDER_API_BASE__
  const activeKey = enabled && apiBase ? apiBase.replace(/\/$/, '') : null
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null)

  useEffect(() => {
    if (!activeKey) return

    let cancelled = false

    const load = async () => {
      try {
        const response = await fetch(`${activeKey}/orders/${ORDER_NUMBER}`, {
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) return
        const contentType = response.headers.get('content-type') ?? ''
        if (!contentType.includes('application/json')) return
        const data: unknown = await response.json()
        if (!cancelled && isApiOrderResponse(data)) {
          setSnapshot({ key: activeKey, data })
        }
      } catch {
        // API недоступен (офлайн или перезапуск стенда) — остаёмся на встроенных данных.
      }
    }

    void load()

    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [activeKey])

  return activeKey && snapshot?.key === activeKey ? snapshot.data : null
}
