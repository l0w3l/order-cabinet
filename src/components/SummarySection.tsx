import { CreditCard, FileText, ReceiptText, Wallet } from 'lucide-react'
import { formatRub, pluralRu } from '../domain/money'
import type { OrderView, Tone } from '../domain/orderView'
import { cx } from '../lib/cx'
import { DownloadLink } from './DownloadLink'
import { useAnimatedNumber } from '../hooks/useAnimatedNumber'
import { useReveal } from '../hooks/useReveal'
import styles from './SummarySection.module.css'

interface SummarySectionProps {
  view: OrderView
  onPay: () => void
}

const PAYMENT_CHIP: Record<Tone, string> = {
  neutral: 'chipNeutral',
  amber: 'chipAmber',
  green: 'chipGreen',
}

/** Две ключевые карточки покупателя: итог по заявке и счёт с оплатой. */
export function SummarySection({ view, onPay }: SummarySectionProps) {
  const { ref, revealed } = useReveal<HTMLDivElement>()

  return (
    <div ref={ref} className={cx(styles.grid, revealed && styles.revealed)}>
      <TotalCard view={view} />
      <InvoiceCard view={view} onPay={onPay} />
    </div>
  )
}

function TotalCard({ view }: { view: OrderView }) {
  const hasTotal = view.totalKopecks !== null
  const animatedTotal = useAnimatedNumber(view.totalKopecks)
  const badgeChip = view.totalBadgeTone === 'amber' ? 'chipAmber' : 'chipGreen'

  const matchedLabel = `${view.matchedCount} ${pluralRu(view.matchedCount, ['позиция', 'позиции', 'позиций'])} в сумме`
  const pendingLabel =
    view.pendingCount === 1
      ? '1 позиция без цены — не входит в итог'
      : `${view.pendingCount} ${pluralRu(view.pendingCount, ['позиция', 'позиции', 'позиций'])} без цены — не входят в итог`

  return (
    <section className={`${styles.card} ${styles.totalCard}`} aria-labelledby="total-title" data-testid="total-card">
      <div className={styles.cardTop}>
        <span className={styles.eyebrow} id="total-title">
          <Wallet size={16} aria-hidden="true" />
          {view.totalTitle}
        </span>
        {view.totalBadge && (
          <span className={cx('chip', badgeChip)} data-testid="total-badge">
            {view.totalBadge}
          </span>
        )}
      </div>

      <p
        className={cx(styles.totalValue, !hasTotal && styles.totalValueEmpty, 'num')}
        data-testid="order-total"
      >
        {hasTotal ? formatRub(animatedTotal ?? 0) : 'Пока не рассчитан'}
      </p>

      <p className={styles.totalNote}>{view.totalNote}</p>

      <div className={styles.breakdown}>
        {view.matchedCount > 0 && (
          <span className={styles.breakItem}>
            <span className={styles.dotGreen} aria-hidden="true" />
            {matchedLabel}
          </span>
        )}
        {view.pendingCount > 0 && (
          <span className={cx(styles.breakItem, styles.breakPending)}>
            <span className={styles.dotAmber} aria-hidden="true" />
            {pendingLabel}
          </span>
        )}
      </div>
    </section>
  )
}

function InvoiceCard({ view, onPay }: { view: OrderView; onPay: () => void }) {
  const { invoice } = view

  return (
    <section className={`${styles.card} ${styles.invoiceCard}`} aria-labelledby="invoice-title" data-testid="invoice-card">
      <div className={styles.cardTop}>
        <span className={styles.eyebrow}>
          <ReceiptText size={16} aria-hidden="true" />
          Счёт и оплата
        </span>
        {invoice.available && <span className={styles.invoiceMeta}>PDF · {invoice.payment.label}</span>}
      </div>

      {invoice.available ? (
          <div className={styles.invoiceBody}>
            <div className={styles.docRow}>
              <InvoicePreview />
              <div>
                <h3 id="invoice-title" className={styles.docTitle}>
                  {invoice.title}
                </h3>
                <p className={styles.docNumber}>
                  Счёт № <span className="num">{invoice.number}</span>
                </p>
                <p className={styles.docMeta}>{invoice.meta}</p>
              </div>
            </div>
            <DownloadLink invoice={invoice} variant="primary" block />
          </div>
      ) : (
        <div className={styles.emptyInvoice}>
          <span className={styles.docIconMuted} aria-hidden="true">
            <FileText size={24} />
          </span>
          <div>
            <h3 id="invoice-title" className={styles.docTitle}>
              {invoice.title}
            </h3>
            <p className={styles.emptyText}>{invoice.description}</p>
          </div>
        </div>
      )}

      <div
        className={styles.paymentBlock}
        data-testid="payment-block"
        data-payment-state={invoice.payment.state}
      >
        <div className={styles.paymentHead}>
          <span className={styles.paymentLabel}>Оплата</span>
          <span className={cx('chip', PAYMENT_CHIP[invoice.payment.tone])} data-testid="payment-status">
            {invoice.payment.label}
          </span>
        </div>
        <p className={styles.paymentNote}>{invoice.payment.note}</p>
        {invoice.payment.state === 'awaiting_payment' && (
          <button type="button" className={styles.payButton} onClick={onPay} data-testid="invoice-pay">
            <CreditCard size={17} aria-hidden="true" />
            Оплатить счёт
          </button>
        )}
      </div>
    </section>
  )
}

function InvoicePreview() {
  return (
    <span className={styles.invoicePreview} aria-hidden="true">
      <span className={styles.previewHead}>
        <span className={styles.previewMark} />
        <span className={styles.previewLabel}>СЧЁТ</span>
      </span>
      <span className={styles.previewLine} />
      <span className={`${styles.previewLine} ${styles.previewLineShort}`} />
      <span className={styles.previewRows}>
        <span />
        <span />
        <span />
      </span>
      <span className={styles.previewTotal}>₽</span>
    </span>
  )
}
