import { useState, type ReactNode } from 'react'
import { Check, Clock, CornerDownRight, Hourglass, Truck } from 'lucide-react'
import { formatQuantity, formatRub } from '../domain/money'
import type { OrderItemView, OrderView, ProposedOfferView } from '../domain/orderView'
import { cx } from '../lib/cx'
import styles from './ItemsSection.module.css'
import { useReveal } from '../hooks/useReveal'

interface ItemsSectionProps {
  view: OrderView
}

/** Список позиций: подобранные с ценой и сроком, отдельно — ожидающие подбора. */
export function ItemsSection({ view }: ItemsSectionProps) {
  const { ref, revealed } = useReveal<HTMLElement>()
  const hasMatched = view.matchedCount > 0
  const hasPending = view.pendingCount > 0
  // Все ожидающие позиции уже имеют найденный вариант и ждут только подтверждения покупателя
  const allPendingProposed = hasPending && view.pendingItems.every((item) => item.proposedOffer !== null)
  const canFocus = hasPending && hasMatched
  const [focusOnly, setFocusOnly] = useState(false)
  const [focusScenario, setFocusScenario] = useState(view.scenarioId)

  // При смене сценария сбрасываем фильтр, не вызывая лишний эффект.
  if (focusScenario !== view.scenarioId) {
    setFocusScenario(view.scenarioId)
    setFocusOnly(false)
  }

  const hideMatched = focusOnly && canFocus

  return (
    <section ref={ref} className={cx(styles.section, revealed && styles.revealed)} id="items" aria-labelledby="items-title">
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Состав заявки</p>
          <h2 id="items-title" className={styles.title}>
            Товарные позиции
          </h2>
        </div>
        <p className={styles.summary} data-testid="items-summary">
          {view.itemsSummary}
        </p>
      </div>

      {canFocus && (
        <div className={styles.filterRow} role="group" aria-label="Какие позиции показать">
          <button
            type="button"
            className={cx(styles.filterButton, !focusOnly && styles.filterActive)}
            aria-pressed={!focusOnly}
            onClick={() => setFocusOnly(false)}
            data-testid="items-filter-all"
          >
            Все позиции <span className="num">{view.totalCount}</span>
          </button>
          <button
            type="button"
            className={cx(styles.filterButton, focusOnly && styles.filterActive)}
            aria-pressed={focusOnly}
            onClick={() => setFocusOnly(true)}
            data-testid="items-filter-attention"
          >
            Требуют внимания <span className="num">{view.pendingCount}</span>
          </button>
        </div>
      )}

      {hideMatched && (
        <p className={styles.filterHint} role="status" data-testid="items-filter-hint">
          Показаны позиции, которые ждут подбора или подтверждения. Остальные {view.matchedCount}{' '}
          уже подобраны и входят в итог.
        </p>
      )}

      {hasPending && (
        <div className={cx(styles.group, styles.pendingGroup)} data-testid="pending-group">
          <div className={styles.groupHead}>
            <div className={styles.groupTitleRow}>
              <h3 className={styles.groupTitle}>
                {allPendingProposed
                  ? 'Ждёт вашего подтверждения'
                  : view.pendingCount === 1
                    ? 'Ожидает подбора'
                    : 'Ожидают подбора'}
              </h3>
              <span className={cx('chip', 'chipAmber', 'num')} data-testid="pending-count">
                {view.pendingCount}
              </span>
            </div>
            <p className={cx(styles.groupHint, styles.groupHintPending)}>
              {allPendingProposed
                ? 'Цена и срок уже известны, но позиция войдёт в счёт и итог только после вашего подтверждения.'
                : view.pendingCount === 1
                  ? 'Не входит в счёт и итог: цена появится, когда менеджер подберёт товар поставщика.'
                  : 'Не входят в счёт и итог: цены появятся, когда менеджер подберёт товары поставщиков.'}
            </p>
          </div>

          <ol className={styles.list}>
            {view.pendingItems.map((item) =>
              item.proposedOffer ? (
                <ProposedItem key={item.id} item={item} offer={item.proposedOffer} />
              ) : (
                <PendingItem key={item.id} item={item} />
              ),
            )}
          </ol>
        </div>
      )}

      {hasMatched && !hideMatched && (
        <div className={styles.group} data-testid="matched-group">
          <div className={styles.groupHead}>
            <div className={styles.groupTitleRow}>
              <h3 className={styles.groupTitle}>Подобраны и включены в счёт</h3>
              <span className={cx('chip', 'chipGreen', 'num')}>{view.matchedCount}</span>
            </div>
            <p className={styles.groupHint}>
              Сверху — ваша позиция из заявки, под ней — что предложил поставщик.
            </p>
          </div>

          <div className={styles.tableHead} aria-hidden="true">
            <span>№</span>
            <span>Ваша позиция и предложение поставщика</span>
            <span>Кол-во</span>
            <span className={styles.alignRight}>Цена за ед.</span>
            <span className={styles.alignRight}>Сумма</span>
            <span>Отгрузка</span>
          </div>

          <ol className={styles.list}>
            {view.matchedItems.map((item) => (
              <MatchedItem key={item.id} item={item} />
            ))}
          </ol>
        </div>
      )}

      <p className={styles.footnote}>
        В итог и счёт входят только подобранные позиции. Позиции, которые ждут подбора или
        подтверждения, в сумму не входят.
      </p>
    </section>
  )
}

function MatchedItem({ item }: { item: OrderItemView }) {
  return (
    <li
      className={cx(styles.item, styles.matched)}
      data-testid="item-matched"
      data-item-id={item.id}
    >
      <div className={styles.pos}>
        <span className={styles.posNumber}>№&nbsp;{item.id}</span>
        <span className={cx('chip', 'chipGreen', styles.statusChip)}>
          <Check size={12} strokeWidth={3.2} aria-hidden="true" />
          Подобрано
        </span>
      </div>

      <div className={styles.product}>
        <div>
          <span className={styles.blockLabel}>Ваша позиция</span>
          <p className={styles.clientName}>{item.clientName}</p>
        </div>

        <div className={styles.supplierBlock}>
          <div className={styles.supplierHead}>
            <span className={styles.blockLabelGreen}>
              <CornerDownRight size={13} aria-hidden="true" />
              Предложение поставщика
            </span>
            <span className={styles.sku}>
              Арт. <span className="num">{item.supplierSku}</span>
            </span>
          </div>
          <p className={styles.supplierName}>{item.supplierName}</p>
        </div>
      </div>

      <Cell label="Кол-во" value={formatQuantity(item.quantity, item.unit)} className={styles.qtyCell} />
      <Cell
        label="Цена за ед."
        value={formatRub(item.unitPriceKopecks ?? 0)}
        className={styles.priceCell}
      />
      <Cell
        label="Сумма"
        value={formatRub(item.lineTotalKopecks ?? 0)}
        strong
        className={styles.sumCell}
      />
      <Cell
        label="Отгрузка"
        numeric={false}
        className={styles.etaCell}
        value={
          <span className={styles.eta}>
            <Truck size={15} aria-hidden="true" />
            <span>{item.shippingEta}</span>
          </span>
        }
      />
    </li>
  )
}

/** Позиция, по которой найден вариант, но он ещё не подтверждён покупателем. */
function ProposedItem({ item, offer }: { item: OrderItemView; offer: ProposedOfferView }) {
  return (
    <li
      className={cx(styles.item, styles.proposed)}
      data-testid="item-proposed"
      data-item-id={item.id}
    >
      <div className={styles.pos}>
        <span className={styles.posNumber}>№&nbsp;{item.id}</span>
        <span className={cx('chip', 'chipAmber', styles.statusChip)}>
          <Clock size={12} aria-hidden="true" />
          Ждёт ответа
        </span>
      </div>

      <div className={styles.product}>
        <div>
          <span className={styles.blockLabel}>Ваша позиция</span>
          <p className={styles.clientName}>{item.clientName}</p>
        </div>

        <div className={styles.supplierBlockProposed}>
          <div className={styles.supplierHead}>
            <span className={styles.blockLabelAmber}>
              <CornerDownRight size={13} aria-hidden="true" />
              Вариант на подтверждении
            </span>
            <span className={styles.sku}>
              Арт. <span className="num">{offer.supplierSku}</span>
            </span>
          </div>
          <p className={styles.supplierName}>{offer.supplierName}</p>
        </div>
      </div>

      <Cell label="Кол-во" value={formatQuantity(item.quantity, item.unit)} className={styles.qtyCell} />
      <Cell
        label="Цена за ед."
        value={formatRub(offer.unitPriceKopecks)}
        className={styles.priceCell}
      />
      <Cell
        label="Сумма"
        value={formatRub(offer.lineTotalKopecks)}
        hint="не входит в итог"
        hintClassName={styles.cellHintAmber}
        strong
        className={styles.sumCell}
      />
      <Cell
        label="Отгрузка"
        numeric={false}
        className={styles.etaCell}
        value={
          <span className={styles.eta}>
            <Truck size={15} aria-hidden="true" />
            <span>{offer.shippingEta}</span>
          </span>
        }
      />
    </li>
  )
}

function PendingItem({ item }: { item: OrderItemView }) {
  return (
    <li
      className={cx(styles.item, styles.pending)}
      data-testid="item-pending"
      data-item-id={item.id}
    >
      <div className={styles.pos}>
        <span className={styles.posNumber}>№&nbsp;{item.id}</span>
        <span className={cx('chip', 'chipAmber', styles.statusChip)}>
          <Hourglass size={12} aria-hidden="true" />
          Ожидает подбора
        </span>
      </div>

      <div className={styles.product}>
        <div>
          <span className={styles.blockLabel}>Ваша позиция</span>
          <p className={styles.clientName}>{item.clientName}</p>
        </div>

        <div className={styles.pendingBlock}>
          <Hourglass size={16} aria-hidden="true" className={styles.pendingIcon} />
          <div>
            <p className={styles.pendingTitle}>Товар поставщика ещё не подобран</p>
            <p className={styles.pendingText}>
              Менеджер ищет подходящий вариант у поставщиков. Цена и срок отгрузки появятся после
              подбора.
            </p>
          </div>
        </div>
      </div>

      <Cell label="Кол-во" value={formatQuantity(item.quantity, item.unit)} className={styles.qtyCell} />
      <Cell label="Цена за ед." value="—" hint="не рассчитана" empty className={styles.priceCell} />
      <Cell label="Сумма" value="—" hint="не рассчитана" empty className={styles.sumCell} />
      <Cell
        label="Отгрузка"
        value="—"
        hint="после подбора"
        empty
        numeric={false}
        className={styles.etaCell}
      />
    </li>
  )
}

interface CellProps {
  label: string
  value: ReactNode
  hint?: string
  hintClassName?: string
  strong?: boolean
  empty?: boolean
  numeric?: boolean
  className?: string
}

function Cell({
  label,
  value,
  hint,
  hintClassName,
  strong = false,
  empty = false,
  numeric = true,
  className,
}: CellProps) {
  return (
    <div className={cx(styles.cell, className)}>
      <span className={styles.cellLabel}>{label}</span>
      <span
        className={cx(
          styles.cellValue,
          strong && styles.cellValueStrong,
          empty && styles.cellValueEmpty,
          numeric && 'num',
        )}
      >
        {value}
      </span>
      {hint && <span className={cx(styles.cellHint, hintClassName)}>{hint}</span>}
    </div>
  )
}
