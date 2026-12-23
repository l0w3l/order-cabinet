import { formatRub } from '../domain/money'
import type { ActionKind } from '../domain/scenarios'
import type { OrderView } from '../domain/orderView'
import { cx } from '../lib/cx'
import { DownloadLink } from './DownloadLink'
import styles from './MobileActionBar.module.css'

interface MobileActionBarProps {
  view: OrderView
  onAction: (kind: ActionKind) => void
}

/**
 * Закреплённая нижняя панель на телефоне: итог, главное действие текущего
 * состояния (если оно нужно) и скачивание счёта под рукой.
 */
export function MobileActionBar({ view, onAction }: MobileActionBarProps) {
  if (!view.invoice.available) {
    return null
  }

  const primary = view.action.primary
  const showPrimary =
    view.action.required && primary !== undefined && primary.kind !== 'download'

  return (
    <div className={styles.bar} data-testid="mobile-action-bar" data-action-bar={showPrimary ? 'primary' : 'invoice'}>
      <div className={`container ${styles.inner}`}>
        <div className={cx(styles.total, showPrimary && styles.totalCompact)}>
          <span className={styles.totalLabel}>
            {view.totalFinal ? 'Итог заказа' : 'Итог по подобранным'}
          </span>
          <span className={`${styles.totalValue} num`} data-testid="bar-total">
            {view.totalKopecks !== null ? formatRub(view.totalKopecks) : '—'}
          </span>
        </div>
        {showPrimary && primary && (
          <button
            type="button"
            className={styles.actionButton}
            onClick={() => onAction(primary.kind)}
            data-testid="bar-primary-action"
          >
            {primary.label}
          </button>
        )}
        <DownloadLink invoice={view.invoice} variant="bar" compact={showPrimary} />
      </div>
    </div>
  )
}
