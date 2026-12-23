import { useCallback, useSyncExternalStore } from 'react'
import {
  DEFAULT_SCENARIO,
  isScenarioId,
  readScenarioFromSearch,
  type ScenarioId,
} from '../domain/scenarios'

const CHANGE_EVENT = 'order-cabinet:scenario-change'

function subscribe(onStoreChange: () => void): () => void {
  window.addEventListener('popstate', onStoreChange)
  window.addEventListener(CHANGE_EVENT, onStoreChange)
  return () => {
    window.removeEventListener('popstate', onStoreChange)
    window.removeEventListener(CHANGE_EVENT, onStoreChange)
  }
}

function getSnapshot(): ScenarioId {
  return readScenarioFromSearch(window.location.search)
}

function getServerSnapshot(): ScenarioId {
  return DEFAULT_SCENARIO
}

/** Формирует относительный URL страницы с выбранным сценарием (базовый — без параметра). */
export function buildScenarioUrl(pathname: string, search: string, hash: string, id: ScenarioId): string {
  const params = new URLSearchParams(search)
  if (id === DEFAULT_SCENARIO) {
    params.delete('scenario')
  } else {
    params.set('scenario', id)
  }
  const query = params.toString()
  return `${pathname}${query ? `?${query}` : ''}${hash}`
}

/**
 * Сценарий хранится в query-параметре `?scenario=…`.
 * Это даёт прямые ссылки на любое состояние и переживает перезагрузку страницы.
 */
export function useScenario() {
  const scenarioId = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  const setScenario = useCallback((next: ScenarioId) => {
    if (!isScenarioId(next)) return
    const url = buildScenarioUrl(window.location.pathname, window.location.search, window.location.hash, next)
    window.history.replaceState(null, '', url)
    window.dispatchEvent(new Event(CHANGE_EVENT))
  }, [])

  return [scenarioId, setScenario] as const
}
