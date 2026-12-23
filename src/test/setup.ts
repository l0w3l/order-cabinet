import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'

// Настройки ниже нужны только для тестов в окружении jsdom (не для node-тестов PDF/API).
if (typeof window !== 'undefined') {
  // jsdom не реализует прокрутку окна — подменяем, чтобы демо-переходы не шумели в тестах.
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo

  // По умолчанию API стенда «недоступен» (как на GitHub Pages). Тесты живого режима
  // переопределяют fetch через vi.spyOn(globalThis, 'fetch').
  globalThis.fetch = vi.fn(() =>
    Promise.reject(new Error('API стенда недоступен в юнит-тестах')),
  ) as unknown as typeof fetch
}

// В части версий jsdom нет showModal()/close() у <dialog> — добавляем минимальную реализацию.
if (typeof HTMLDialogElement !== 'undefined') {
  if (typeof HTMLDialogElement.prototype.showModal !== 'function') {
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
  }
  if (typeof HTMLDialogElement.prototype.close !== 'function') {
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    }
  }
}
