import { Building2, Info, ShieldCheck, Store } from 'lucide-react'
import { seller } from '../data/seller'
import type { InvoiceView } from '../domain/orderView'
import type { Payer } from '../domain/types'
import styles from './PayerSection.module.css'

interface PayerSectionProps {
  payer: Payer
  invoice: InvoiceView
}

/** Реквизиты покупателя/плательщика и продавца из учебного счёта. */
export function PayerSection({ payer, invoice }: PayerSectionProps) {
  return (
    <section className={styles.section} aria-labelledby="payer-title">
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
            <span className={styles.trainingChip}>
              <ShieldCheck size={13} aria-hidden="true" />
              Учебные реквизиты
            </span>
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

          <p className={styles.note}>
            <Info size={15} aria-hidden="true" />
            <span>{payer.note}</span>
          </p>
        </article>

        <article className={styles.card} aria-labelledby="seller-card-title">
          <div className={styles.cardTop}>
            <span className={styles.cardEyebrow}>
              <Store size={16} aria-hidden="true" />
              Продавец
            </span>
            <span className={styles.neutralChip}>Вымышленная организация</span>
          </div>

          <h3 id="seller-card-title" className={styles.orgName}>
            {seller.name}
          </h3>

          <dl className={styles.details}>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Роль</dt>
              <dd>Поставщик в учебном счёте</dd>
            </div>
            <div className={`${styles.detail} ${styles.detailWide}`}>
              <dt>Банковские реквизиты</dt>
              <dd>Не указаны — документ учебный</dd>
            </div>
            {invoice.available && invoice.number && (
              <div className={`${styles.detail} ${styles.detailWide}`}>
                <dt>Документ</dt>
                <dd>Учебный счёт № {invoice.number}</dd>
              </div>
            )}
          </dl>

          <p className={styles.note}>
            <Info size={15} aria-hidden="true" />
            <span>{seller.note}</span>
          </p>
        </article>
      </div>
    </section>
  )
}
