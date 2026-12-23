import { BrandMark } from './Brand'
import styles from './Footer.module.css'

interface FooterProps {
  /** Добавить отступ снизу, чтобы закреплённая мобильная панель не перекрывала футер. */
  reserveBarSpace: boolean
  onOpenScenarios: () => void
  /** Ссылки на API, CRM и Swagger — только на стенде, где есть бэкенд. */
  standLinks?: { api: string; crm: string; docs: string } | null
}

export function Footer({ reserveBarSpace, onOpenScenarios, standLinks }: FooterProps) {
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.brandRow}>
          <BrandMark size={34} />
          <div>
            <p className={styles.brandName}>Снабком</p>
            <p className={styles.brandCaption}>Кабинет покупателя</p>
          </div>
        </div>

        <p className={styles.disclaimer}>
          {standLinks
            ? 'Учебные данные и документы · заявка из REST API, правки — в CRM или через API'
            : 'Учебные данные и документы · не для реальных платежей'}
        </p>

        <div className={styles.links}>
          {!standLinks && (
            <a
              href="https://order-cabinet.176-123-168-35.sslip.io/"
              className={styles.linkButton}
              target="_blank"
              rel="noreferrer"
              data-testid="footer-stand-link"
              title="Демонстрационный стенд с REST API, CRM и Swagger"
            >
              Стенд с API ↗
            </a>
          )}
          {standLinks && (
            <span className={styles.standLinks}>
              <a
                href={standLinks.api}
                className={styles.linkButton}
                target="_blank"
                rel="noreferrer"
                data-testid="footer-api-link"
              >
                API
              </a>
              <a
                href={standLinks.crm}
                className={styles.linkButton}
                target="_blank"
                rel="noreferrer"
                data-testid="footer-crm-link"
              >
                CRM
              </a>
              <a
                href={standLinks.docs}
                className={styles.linkButton}
                target="_blank"
                rel="noreferrer"
                data-testid="footer-docs-link"
              >
                Swagger
              </a>
              <span className={styles.linksDivider} aria-hidden="true" />
            </span>
          )}
          <button type="button" className={styles.linkButton} onClick={onOpenScenarios}>
            Сценарии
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
