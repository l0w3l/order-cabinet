import { Building2, Copy, Store } from 'lucide-react'
import { seller } from '../data/seller'
import type { InvoiceView } from '../domain/orderView'
import type { Payer } from '../domain/types'
import { copyText } from '../lib/clipboard'
import { cx } from '../lib/cx'
import { useReveal } from '../hooks/useReveal'
import styles from './PayerSection.module.css'

interface PayerSectionProps {
  payer: Payer
  invoice: InvoiceView
  onNotify?: (message: string) => void
}

/** Реквизиты покупателя/плательщика и продавца заявки. */
export function PayerSection({ payer, invoice, onNotify }: PayerSectionProps) {
  const { ref, revealed } = useReveal<HTMLElement>()

  const copyPayer = async () => {
    const text = [
      payer.name,
      `ИНН: ${payer.inn}`,
      `КПП: ${payer.kpp}`,
      `Адрес: ${payer.address}`,
      `Email: ${payer.email}`,
    ].join('\n')
    const ok = await copyText(text)
    onNotify?.(
      ok
        ? 'Реквизиты покупателя скопированы'
        : 'Не удалось скопировать реквизиты — выделите текст вручную',
    )
  }

  return (
    <section ref={ref} className={cx(styles.section, revealed && styles.revealed)} aria-labelledby="payer-title">
      <div className={styles.head}>
        <p className={styles.eyebrow}>Данные сторон</p>
        <h2 id="payer-title" className={styles.title}>
          Реквизиты заявки
        </h2>
      </div>

      <div className={styles.grid}>
        <article className={styles.card} aria-labelledby="payer-card-title">
          <div className={styles.cardTop}>
            <span className={styles.cardEyebrow}>
              <Building2 size={16} aria-hidden="true" />
              Покупатель и плательщик
            </span>
            <span className={styles.neutralChip}>Плательщик</span>
          </div>

          <h3 id="payer-card-title" className={styles.orgName} data-testid="payer-name">
            {payer.name}
          </h3>

          <dl className={styles.details}>
            <div className={styles.detail}>
              <dt>ИНН</dt>
              <dd className="num">{payer.inn}</dd>
            </div>
            <div className={styles.detail}>
              <dt>КПП</dt>
              <dd className="num">{payer.kpp}</dd>
            </div>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Адрес</dt>
              <dd>{payer.address}</dd>
            </div>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Email</dt>
              <dd>
                <a className={styles.mail} href={`mailto:${payer.email}`}>
                  {payer.email}
                </a>
              </dd>
            </div>
          </dl>

          <button
            type="button"
            className={styles.copyButton}
            onClick={() => void copyPayer()}
            data-testid="copy-payer"
          >
            <Copy size={14} aria-hidden="true" />
            Скопировать реквизиты покупателя
          </button>
        </article>

        <article className={styles.card} aria-labelledby="seller-card-title">
          <div className={styles.cardTop}>
            <span className={styles.cardEyebrow}>
              <Store size={16} aria-hidden="true" />
              Продавец
            </span>
            <span className={styles.neutralChip}>Поставщик</span>
          </div>

          <h3 id="seller-card-title" className={styles.orgName}>
            {seller.name}
          </h3>

          <dl className={styles.details}>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Роль</dt>
              <dd>Поставщик в счёте</dd>
            </div>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Банковские реквизиты</dt>
              <dd>Не указаны</dd>
            </div>
            {invoice.available && invoice.number && (
              <div className={`${styles.detail} ${styles.detailWide}`}>
                <dt>Документ</dt>
                <dd>Счёт № {invoice.number}</dd>
              </div>
            )}
          </dl>
        </article>
      </div>
    </section>
  )
}
