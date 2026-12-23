import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

function getFocusableElements(dialog: HTMLDialogElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.hasAttribute('hidden') &&
      element.getAttribute('aria-hidden') !== 'true' &&
      element.getClientRects().length > 0,
  )
}

/**
 * Синхронизирует проп `open` с нативным <dialog> и управляет фокусом:
 *  • showModal() делает фон инертным и закрывает окно по Esc;
 *  • при открытии фокус переносится на контейнер диалога (скринридер объявляет заголовок);
 *  • Tab и Shift+Tab циклически остаются внутри диалога;
 *  • после закрытия фокус возвращается на элемент, открывший диалог.
 */
export function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return

    if (!open) {
      if (dialog.open) {
        if (typeof dialog.close === 'function') {
          dialog.close()
        } else {
          dialog.removeAttribute('open')
        }
      }
      return
    }

    if (!dialog.open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null

      if (typeof dialog.showModal === 'function') {
        dialog.showModal()
      } else {
        dialog.setAttribute('open', '')
      }

      // У самого <dialog> стоит tabIndex={-1}: фокус на контейнере, а не на первом элементе
      dialog.focus({ preventScroll: true })
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return

      const items = getFocusableElements(dialog)
      if (items.length === 0) {
        event.preventDefault()
        dialog.focus({ preventScroll: true })
        return
      }

      const first = items[0]!
      const last = items[items.length - 1]!
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const activeIndex = active ? items.indexOf(active) : -1

      if (event.shiftKey) {
        // С контейнера диалога или с первого элемента — на последний
        if (activeIndex <= 0) {
          event.preventDefault()
          last.focus()
        }
      } else if (activeIndex === -1 || activeIndex === items.length - 1) {
        // С контейнера, извне или с последнего элемента — на первый
        event.preventDefault()
        first.focus()
      }
    }

    dialog.addEventListener('keydown', handleKeyDown)
    return () => dialog.removeEventListener('keydown', handleKeyDown)
  }, [open])

  // Возврат фокуса на кнопку, открывшую диалог (в том числе при закрытии по Esc)
  useEffect(() => {
    if (wasOpenRef.current && !open) {
      const opener = openerRef.current
      openerRef.current = null
      if (opener && document.contains(opener)) {
        opener.focus({ preventScroll: true })
      }
    }
    wasOpenRef.current = open
  }, [open])

  return ref
}
