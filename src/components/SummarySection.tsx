import { CreditCard, FileText, ReceiptText, Wallet } from 'lucide-react'
import { formatRub, pluralRu } from '../domain/money'
import { PAYMENT_VIEWS, type OrderView, type Tone } from '../domain/orderView'
import type { PaymentState } from '../domain/scenarios'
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

const PAYMENT_RAIL: ReadonlyArray<{ state: PaymentState; label: string }> = [
  { state: 'not_billed', label: 'Не выставлен' },
  { state: 'preliminary_unpaid', label: 'Предварительный' },
  { state: 'awaiting_payment', label: 'Ожидает оплаты' },
  { state: 'paid', label: 'Оплачен' },
]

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
  const proposedCount = view.pendingItems.filter((item) => item.proposedOffer !== null).length
  const awaitingCount = view.pendingCount - proposedCount
  const pendingLabel =
    awaitingCount > 0 && proposedCount > 0
      ? `${awaitingCount} без цены, ${proposedCount} ${pluralRu(proposedCount, ['ждёт', 'ждут', 'ждут'])} подтверждения — не входят в итог`
      : proposedCount > 0
        ? `${proposedCount} ${pluralRu(proposedCount, ['позиция', 'позиции', 'позиций'])} ${pluralRu(proposedCount, ['ждёт', 'ждут', 'ждут'])} подтверждения — ${pluralRu(proposedCount, ['не входит', 'не входят', 'не входят'])} в итог`
        : `${view.pendingCount} ${pluralRu(view.pendingCount, ['позиция', 'позиции', 'позиций'])} без цены — ${pluralRu(view.pendingCount, ['не входит', 'не входят', 'не входят'])} в итог`

  const awaitingIds = view.pendingItems
    .filter((item) => item.proposedOffer === null)
    .map((item) => item.id)
  const hasProposedForecast =
    view.proposedExtraKopecks > 0 && view.potentialTotalKopecks !== null
  const hasPendingForecast =
    view.totalKopecks !== null && view.proposedExtraKopecks === 0 && awaitingIds.length > 0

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

      {hasProposedForecast && (
        <div className={styles.forecast} data-testid="total-forecast">
          <span className={styles.forecastLabel}>
            {view.totalKopecks === null
              ? proposedCount === 1
                ? 'Если подтвердить вариант'
                : 'Если подтвердить варианты'
              : proposedCount === 1
                ? 'После подтверждения варианта'
                : 'После подтверждения вариантов'}
          </span>{' '}
          <span className={styles.forecastFormula}>
            {view.totalKopecks !== null && (
              <>
                <span className="num">{formatRub(view.totalKopecks)}</span>{' '}
                <span className={styles.forecastOp} aria-hidden="true">
                  +
                </span>{' '}
                <span className="num">{formatRub(view.proposedExtraKopecks)}</span>{' '}
                <span className={styles.forecastOp} aria-hidden="true">
                  =
                </span>{' '}
              </>
            )}
            <strong className="num" data-testid="potential-total">
              {formatRub(view.potentialTotalKopecks!)}
            </strong>
          </span>
        </div>
      )}

      {hasPendingForecast && (
        <div className={cx(styles.forecast, styles.forecastPending)} data-testid="total-forecast">
          <span className={styles.forecastLabel}>Итог может измениться</span>{' '}
          <span className={styles.forecastFormula}>
            <span className="num">{formatRub(view.totalKopecks!)}</span>{' '}
            <span className={styles.forecastOp} aria-hidden="true">
              +
            </span>{' '}
            <span className={styles.forecastUnknown}>
              стоимость{' '}
              {awaitingIds.length === 1
                ? `позиции № ${awaitingIds[0]}`
                : `позиций № ${awaitingIds.join(', ')}`}
            </span>
          </span>
        </div>
      )}

      <p className={styles.totalNote}>{view.totalNote}</p>

      <div className={styles.breakdown}>
        {view.matchedCount > 0 && (
          <span className={styles.breakItem}>
            <span className={styles.dotGreen} aria-hidden="true" />
            {matchedLabel}
          </span>
        )}
        {view.pendingCount > 0 && (
          <span className={cx(styles.breakItem, styles.breakPending)} data-testid="pending-breakdown">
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
                <p className={styles.docScope} data-testid="invoice-scope">
                  {view.totalFinal
                    ? `В счёт включены все ${view.totalCount} ${pluralRu(view.totalCount, ['позиция', 'позиции', 'позиций'])}`
                    : `В счёт ${pluralRu(view.matchedCount, ['включена', 'включены', 'включены'])} ${view.matchedCount} ${pluralRu(view.matchedCount, ['позиция', 'позиции', 'позиций'])} из ${view.totalCount}`}
                </p>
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
        <PaymentRail state={invoice.payment.state} />
        <p className={styles.paymentNote}>{invoice.payment.note}</p>
        {invoice.payment.state === 'awaiting_payment' && (
          <button type="button" className={styles.payButton} onClick={onPay} data-testid="invoice-pay">
            <CreditCard size={17} aria-hidden="true" />
            Оплатить счёт № {invoice.number}
          </button>
        )}
      </div>
    </section>
  )
}

function PaymentRail({ state }: { state: PaymentState }) {
  const currentIndex = PAYMENT_RAIL.findIndex((step) => step.state === state)

  return (
    <ol className={styles.paymentRail} aria-label="Шкала оплаты" data-testid="payment-rail">
      {PAYMENT_RAIL.map((step, index) => {
        const active = index === currentIndex
        const done = index < currentIndex
        return (
          <li
            key={step.state}
            className={cx(styles.railStep, active && styles.railActive, done && styles.railDone)}
            data-tone={
              step.state === 'preliminary_unpaid'
                ? 'info'
                : PAYMENT_VIEWS[step.state].tone
            }
            aria-current={active ? 'step' : undefined}
            data-testid={`payment-rail-${step.state}`}
          >
            <span className={styles.railBar} aria-hidden="true" />
            <span className={styles.railLabel}>{step.label}</span>
          </li>
        )
      })}
    </ol>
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
