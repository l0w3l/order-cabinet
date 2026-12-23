import { Download } from 'lucide-react'
import type { InvoiceView } from '../domain/orderView'
import { publicAssetUrl } from '../lib/assets'
import { cx } from '../lib/cx'
import styles from './DownloadLink.module.css'

type Variant = 'primary' | 'outline' | 'bar' | 'onDark' | 'onGold'

interface DownloadLinkProps {
  invoice: InvoiceView
  variant?: Variant
  block?: boolean
  /** Компактная иконка без видимой подписи (доступное имя остаётся). */
  compact?: boolean
  className?: string
}

/**
 * Настоящая ссылка на PDF с атрибутом download: работает без JavaScript
 * и скачивает файл, а не открывает его во вьюере (в поддерживающих браузерах).
 */
export function DownloadLink({
  invoice,
  variant = 'primary',
  block = false,
  compact = false,
  className,
}: DownloadLinkProps) {
  if (!invoice.available || !invoice.url || !invoice.fileName) {
    return null
  }

  return (
    <a
      href={publicAssetUrl(invoice.url)}
      download={invoice.fileName}
      type="application/pdf"
      className={cx(
        styles.link,
        styles[variant],
        block && styles.block,
        compact && styles.compact,
        className,
      )}
      data-download-invoice
      data-invoice-file={invoice.fileName}
      aria-label={compact ? 'Скачать счёт' : undefined}
      onClick={() => {
        window.dispatchEvent(
          new CustomEvent('invoice:download', { detail: { fileName: invoice.fileName } }),
        )
      }}
    >
      <Download size={18} aria-hidden="true" />
      {compact ? <span className="srOnly">Скачать счёт</span> : <span>Скачать счёт</span>}
    </a>
  )
}
