/**
 * Собирает URL файла из public/ с учётом base-пути сборки.
 * При base './' вернёт './invoices/…', при base '/' — '/invoices/…'.
 */
export function publicAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './'
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}
