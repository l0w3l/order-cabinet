import { CircleCheck, X } from 'lucide-react'
import styles from './Toast.module.css'

interface ToastProps {
  message: string
  onClose: () => void
}

/** Всплывающее уведомление о демо-переходе между состояниями. */
export function Toast({ message, onClose }: ToastProps) {
  return (
    <div className={styles.toast} role="status" aria-live="polite" data-testid="toast">
      <CircleCheck size={18} aria-hidden="true" className={styles.icon} />
      <span className={styles.text}>{message}</span>
      <button type="button" className={styles.close} onClick={onClose} aria-label="Скрыть уведомление">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
