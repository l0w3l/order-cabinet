import { describe, expect, it } from 'vitest'
import { formatEta, formatQuantity, formatRub, pluralRu, positionsCount } from './money'

/** Заменяет неразрывные пробелы на обычные, чтобы проверки читались. */
const plain = (value: string) => value.replace(/[\u00A0\u202F]/g, ' ')

describe('formatRub', () => {
  it('форматирует целые рубли без копеек и с разделителями разрядов', () => {
    expect(plain(formatRub(13178600))).toBe('131 786 ₽')
    expect(plain(formatRub(203800))).toBe('2 038 ₽')
    expect(plain(formatRub(862100))).toBe('8 621 ₽')
  })

  it('показывает копейки, если они не нулевые', () => {
    expect(plain(formatRub(203850))).toBe('2 038,50 ₽')
    expect(plain(formatRub(13178655))).toBe('131 786,55 ₽')
  })

  it('всегда показывает два знака после запятой по флагу alwaysKopecks', () => {
    expect(plain(formatRub(13178600, { alwaysKopecks: true }))).toBe('131 786,00 ₽')
    expect(plain(formatRub(90500, { alwaysKopecks: true }))).toBe('905,00 ₽')
  })
})

describe('formatQuantity', () => {
  it('добавляет единицу измерения через неразрывный пробел', () => {
    expect(plain(formatQuantity(8, 'шт.'))).toBe('8 шт.')
    expect(formatQuantity(8, 'шт.')).toContain('\u00A0')
  })
})

describe('formatEta', () => {
  it('заменяет дефис в диапазонах на тире', () => {
    expect(formatEta('2-3 рабочих дня после оплаты')).toBe('2–3 рабочих дня после оплаты')
    expect(formatEta('5-7 рабочих дней после оплаты')).toBe('5–7 рабочих дней после оплаты')
  })

  it('возвращает null для отсутствующего срока', () => {
    expect(formatEta(null)).toBeNull()
  })
})

describe('pluralRu / positionsCount', () => {
  it('склоняет существительные по русским правилам', () => {
    const forms = ['позиция', 'позиции', 'позиций'] as const
    expect(pluralRu(1, forms)).toBe('позиция')
    expect(pluralRu(2, forms)).toBe('позиции')
    expect(pluralRu(4, forms)).toBe('позиции')
    expect(pluralRu(5, forms)).toBe('позиций')
    expect(pluralRu(10, forms)).toBe('позиций')
    expect(pluralRu(11, forms)).toBe('позиций')
    expect(pluralRu(21, forms)).toBe('позиция')
    expect(pluralRu(0, forms)).toBe('позиций')
    expect(positionsCount(10)).toBe('10 позиций')
  })
})
