// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { baseOrder } from '../data/baseOrder'
import { formatRub } from './money'
import { buildOrderView } from './orderView'

interface PdfText {
  pages: number
  text: string
}

/** Извлекает текст из PDF тем же способом, которым его увидит получатель документа. */
async function readPdfText(relativePath: string): Promise<PdfText> {
  const data = new Uint8Array(readFileSync(resolve(process.cwd(), relativePath)))
  const loadingTask = getDocument({
    data,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  })
  const pdf = await loadingTask.promise

  try {
    let text = ''
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      text += `${content.items.map((item) => ('str' in item ? item.str : '')).join(' ')} `
    }
    return { pages: pdf.numPages, text: text.replace(/\s+/g, ' ').trim() }
  } finally {
    await loadingTask.destroy()
  }
}

/** Сумма в формате счёта: «131 786,00» (без знака рубля). */
function invoiceAmount(kopecks: number): string {
  return formatRub(kopecks, { alwaysKopecks: true })
    .replace(/\u00A0/g, ' ')
    .replace(' ₽', '')
}

const SKU_PATTERN = /DEMO-0\d\d/g

describe('Содержимое приложенного счёта invoice-demo.pdf', () => {
  it('одна страница, 9 позиций, итог 131 786,00 и пометка о позиции 10', async () => {
    const { pages, text } = await readPdfText('public/invoices/invoice-demo.pdf')

    // Сумма совпадает с базовыми данными и view-моделью
    expect(baseOrder.totalKopecks).toBe(13178600)
    expect(invoiceAmount(baseOrder.totalKopecks)).toBe('131 786,00')

    expect(pages).toBe(1)
    expect(text).toContain('УЧЕБНЫЙ СЧЁТ')
    expect(text).toContain('DEMO-853933')
    expect(text).toContain('131 786,00')
    expect(text).not.toContain('136 766,00')
    expect(text).toContain('ООО Учебный покупатель')
    expect(text).toContain('Позиция 10')
    expect(text).toContain('ожидает подбора')
    expect(text).toContain('в счёт и итог не включена')
    expect(text.toLowerCase()).toContain('не оплачено')
    expect(text).toContain('Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм')
    expect(text).toContain('Клапан обратный канализационный DN110')
  })
})

describe('Содержимое сгенерированных учебных счетов', () => {
  const view = buildOrderView(baseOrder, 'offer_ready')
  const expectedAmount = invoiceAmount(view.totalKopecks ?? 0)

  it('итог в счетах совпадает с итогом сценария «Ждём вашего решения» — 136 766,00', () => {
    expect(view.totalKopecks).toBe(13676600)
    expect(expectedAmount).toBe('136 766,00')
  })

  it('invoice-demo-853933-unpaid.pdf: 10 позиций, DEMO-010, итог 136 766,00, не оплачен', async () => {
    const { pages, text } = await readPdfText('public/invoices/invoice-demo-853933-unpaid.pdf')

    expect(pages).toBe(1)
    expect(text).toContain(expectedAmount)
    expect(text).toContain('DEMO-010')
    expect(text.match(SKU_PATTERN)).toEqual([
      'DEMO-001',
      'DEMO-002',
      'DEMO-003',
      'DEMO-004',
      'DEMO-005',
      'DEMO-006',
      'DEMO-007',
      'DEMO-008',
      'DEMO-009',
      'DEMO-010',
    ])
    expect(text).toContain('Тройник ПВХ для наружной канализации DN160/110, 45°')
    expect(text).toMatch(/Статус оплаты\s*:\s*не оплачен/i)
    expect(text).not.toContain('ОПЛАЧЕНО')
    expect(text).toContain('ВЫМЫШЛЕННЫЕ ДАННЫЕ')
    expect(text).not.toContain('131 786,00')
  })

  it('invoice-demo-853933-paid.pdf: 10 позиций, итог 136 766,00, оплачен', async () => {
    const { pages, text } = await readPdfText('public/invoices/invoice-demo-853933-paid.pdf')

    expect(pages).toBe(1)
    expect(text).toContain(expectedAmount)
    expect(text.match(SKU_PATTERN)).toHaveLength(10)
    expect(text).toContain('DEMO-010')
    expect(text).toContain('ОПЛАЧЕНО')
    expect(text).toMatch(/Статус оплаты\s*:\s*оплачен/i)
    expect(text).not.toMatch(/Статус оплаты\s*:\s*не оплачен/i)
    expect(text).toContain('ВЫМЫШЛЕННЫЕ ДАННЫЕ')
  })
})
