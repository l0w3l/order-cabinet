import { formatRub } from '../domain/money'
import type { OrderView } from '../domain/orderView'
import { DownloadLink } from './DownloadLink'
import styles from './MobileActionBar.module.css'

/** Закреплённая нижняя панель на телефоне: итог и скачивание счёта под рукой. */
export function MobileActionBar({ view }: { view: OrderView }) {
  if (!view.invoice.available) {
    return null
  }

  return (
    <div className={styles.bar} data-testid="mobile-action-bar">
      <div className={`container ${styles.inner}`}>
        <div className={styles.total}>
          <span className={styles.totalLabel}>
            {view.totalFinal ? 'Итог заказа' : 'Итог по подобранным'}
          </span>
          <span className={`${styles.totalValue} num`} data-testid="bar-total">
            {view.totalKopecks !== null ? formatRub(view.totalKopecks) : '—'}
          </span>
        </div>
        <DownloadLink invoice={view.invoice} variant="bar" />
      </div>
    </div>
  )
}
