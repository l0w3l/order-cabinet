/** Форматирование денег, количеств и сроков. Все суммы хранятся в копейках (целые числа). */

const NBSP = '\u00A0'

/**
 * Форматирует копейки в рубли: 13178600 → «131 786 ₽».
 * Копейки показываются только если они не нулевые (или если передан alwaysKopecks).
 */
export function formatRub(kopecks: number, options: { alwaysKopecks?: boolean } = {}): string {
  const hasFraction = Math.abs(kopecks) % 100 !== 0
  const fractionDigits = options.alwaysKopecks || hasFraction ? 2 : 0
  const formatted = new Intl.NumberFormat('ru-RU', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(kopecks / 100)

  return `${formatted}${NBSP}₽`
}

/** Количество с единицей измерения: «8 шт.» (неразрывный пробел). */
export function formatQuantity(quantity: number, unit: string): string {
  return `${quantity}${NBSP}${unit}`
}

/** Типографская замена дефиса на тире в диапазонах: «2-3 рабочих дня» → «2–3 рабочих дня». */
export function formatEta(eta: string | null): string | null {
  if (!eta) return null
  return eta.replace(/(\d)\s*-\s*(\d)/g, '$1–$2')
}

/** Русская плюрализация: pluralRu(1, ['позиция', 'позиции', 'позиций']) → «позиция». */
export function pluralRu(n: number, forms: readonly [string, string, string]): string {
  const abs = Math.abs(n)
  const n10 = abs % 10
  const n100 = abs % 100
  if (n10 === 1 && n100 !== 11) return forms[0]
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1]
  return forms[2]
}

/** «1 позиция», «2 позиции», «10 позиций». */
export function positionsCount(n: number): string {
  return `${n} ${pluralRu(n, ['позиция', 'позиции', 'позиций'])}`
}
