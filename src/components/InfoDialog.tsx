import { useId, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useModalDialog } from '../hooks/useModalDialog'
import styles from './InfoDialog.module.css'

export interface InfoDialogAction {
  label: string
  onClick: () => void
  variant?: 'primary' | 'secondary'
  testId?: string
}

interface InfoDialogProps {
  open: boolean
  onClose: () => void
  eyebrow: string
  title: string
  icon: ReactNode
  children: ReactNode
  actions: InfoDialogAction[]
  testId?: string
}

/** Модальное информационное окно для демо-действий (оплата, связь с менеджером). */
export function InfoDialog({
  open,
  onClose,
  eyebrow,
  title,
  icon,
  children,
  actions,
  testId,
}: InfoDialogProps) {
  const ref = useModalDialog(open)
  const titleId = useId()

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      tabIndex={-1}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid={testId}
    >
      <div className={styles.sheet}>
        <div className={styles.head}>
          <span className={styles.icon} aria-hidden="true">
            {icon}
          </span>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Закрыть">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <p className={styles.eyebrow}>{eyebrow}</p>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>

        <div className={styles.body}>{children}</div>

        <div className={styles.actions}>
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={action.variant === 'secondary' ? styles.secondary : styles.primary}
              onClick={action.onClick}
              data-testid={action.testId}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </dialog>
  )
}
