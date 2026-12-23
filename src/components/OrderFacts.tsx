import { CircleAlert, CircleCheck, Clock, Hourglass, Wallet } from 'lucide-react'
import { formatRub } from '../domain/money'
import type { OrderView } from '../domain/orderView'
import { cx } from '../lib/cx'
import styles from './OrderFacts.module.css'

interface OrderFactsProps {
  view: OrderView
}

/**
 * «Сводка за 7 секунд» под номером заявки: что уже подобрано, сколько это стоит,
 * какие позиции ждут и нужно ли что-то делать покупателю прямо сейчас.
 */
export function OrderFacts({ view }: OrderFactsProps) {
  const proposedItems = view.pendingItems.filter((item) => item.proposedOffer !== null)
  const awaitingItems = view.pendingItems.filter((item) => item.proposedOffer === null)
  const allMatched = view.totalCount > 0 && view.matchedCount === view.totalCount

  return (
    <ul className={styles.facts} aria-label="Коротко о заявке" data-testid="order-facts">
      <li
        className={cx(styles.fact, allMatched && styles.good)}
        data-testid="order-fact-matched"
      >
        <CircleCheck size={15} aria-hidden="true" />
        <span>
          Подобрано{' '}
          <strong className="num">
            {view.matchedCount} из {view.totalCount}
          </strong>
        </span>
      </li>

      <li className={styles.fact} data-testid="order-fact-total">
        <Wallet size={15} aria-hidden="true" />
        <span>
          {view.totalKopecks !== null ? (
            <>
              Итог{' '}
              <strong className="num" data-testid="order-fact-total-value">
                {formatRub(view.totalKopecks)}
              </strong>
            </>
          ) : (
            'Итог пока не рассчитан'
          )}
        </span>
      </li>

      {awaitingItems.length > 0 && (
        <li className={cx(styles.fact, styles.warn)} data-testid="order-fact-awaiting">
          <Hourglass size={15} aria-hidden="true" />
          <span>
            Ожидают подбора:{' '}
            <strong className="num">{awaitingItems.length}</strong>
          </span>
        </li>
      )}

      {proposedItems.length > 0 && (
        <li className={cx(styles.fact, styles.warn)} data-testid="order-fact-proposed">
          <Clock size={15} aria-hidden="true" />
          <span>
            Ждут подтверждения:{' '}
            <strong className="num">{proposedItems.length}</strong>
          </span>
        </li>
      )}

      {view.pendingCount === 0 && view.totalCount > 0 && (
        <li className={cx(styles.fact, styles.good)} data-testid="order-fact-all-done">
          <CircleCheck size={15} aria-hidden="true" />
          <span>Все оценены</span>
        </li>
      )}

      {view.action.required ? (
        <li className={cx(styles.fact, styles.warn)} data-testid="order-fact-action">
          <CircleAlert size={15} aria-hidden="true" />
          <span>
            <strong>Нужно ваше действие</strong>
          </span>
        </li>
      ) : (
        <li className={cx(styles.fact, styles.calm)} data-testid="order-fact-action">
          <CircleCheck size={15} aria-hidden="true" />
          <span>Действий не требуется</span>
        </li>
      )}
    </ul>
  )
}
