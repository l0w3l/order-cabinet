import { BrandMark } from './Brand'
import styles from './Footer.module.css'

interface FooterProps {
  /** Добавить отступ снизу, чтобы закреплённая мобильная панель не перекрывала футер. */
  reserveBarSpace: boolean
  onOpenScenarios: () => void
}

export function Footer({ reserveBarSpace, onOpenScenarios }: FooterProps) {
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.brandRow}>
          <BrandMark size={34} />
          <div>
            <p className={styles.brandName}>Снабком</p>
            <p className={styles.brandCaption}>Кабинет покупателя · учебный прототип</p>
          </div>
        </div>

        <p className={styles.disclaimer}>
          Учебный прототип. Все реквизиты, товары, цены и документы вымышлены и не предназначены
          для реальных платежей.
        </p>

        <div className={styles.links}>
          <button type="button" className={styles.linkButton} onClick={onOpenScenarios}>
            Сценарии демо
          </button>
          <a href="#top" className={styles.linkButton}>
            Наверх ↑
          </a>
        </div>
      </div>
      {reserveBarSpace && <div className={styles.barSpacer} aria-hidden="true" />}
    </footer>
  )
}
