import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { baseOrder } from '../data/baseOrder'

const root = process.cwd()

describe('Базовые данные заявки', () => {
  it('src/data/order.json — неизменённая копия materials/order.json', () => {
    const source = JSON.parse(readFileSync(resolve(root, 'materials/order.json'), 'utf8'))
    const appCopy = JSON.parse(readFileSync(resolve(root, 'src/data/order.json'), 'utf8'))
    expect(appCopy).toEqual(source)
    expect(baseOrder).toEqual(source)
  })

  it('содержит 10 позиций: 9 подобраны и 1 ожидает подбора', () => {
    expect(baseOrder.items).toHaveLength(10)
    expect(baseOrder.totalCount).toBe(10)
    expect(baseOrder.processedCount).toBe(9)

    const matched = baseOrder.items.filter((item) => item.status === 'matched')
    const pending = baseOrder.items.filter((item) => item.status === 'pending')
    expect(matched).toHaveLength(9)
    expect(pending).toHaveLength(1)
    expect(pending[0]?.id).toBe(10)
    expect(pending[0]?.clientName).toBe('Тройник DN160/110 45°')
  })

  it('сумма подобранных позиций равна totalKopecks — 131 786,00 ₽', () => {
    const sum = baseOrder.items
      .filter((item) => item.status === 'matched')
      .reduce((acc, item) => acc + (item.lineTotalKopecks ?? 0), 0)

    expect(sum).toBe(13178600)
    expect(sum).toBe(baseOrder.totalKopecks)
    expect(baseOrder.currency).toBe('RUB')
  })

  it('у каждой подобранной позиции заполнены товар поставщика, артикул, цена, сумма и срок', () => {
    const matched = baseOrder.items.filter((item) => item.status === 'matched')
    for (const item of matched) {
      expect(item.supplierName, `позиция ${item.id}`).toBeTruthy()
      expect(item.supplierSku, `позиция ${item.id}`).toBeTruthy()
      expect(item.unitPriceKopecks, `позиция ${item.id}`).toBeGreaterThan(0)
      expect(item.lineTotalKopecks, `позиция ${item.id}`).toBe((item.unitPriceKopecks ?? 0) * item.quantity)
      expect(item.shippingEta, `позиция ${item.id}`).toBeTruthy()
    }
  })

  it('у ожидающей позиции нет цены, суммы, срока и товара поставщика', () => {
    const pending = baseOrder.items.find((item) => item.status === 'pending')
    expect(pending).toBeDefined()
    expect(pending?.supplierName).toBeNull()
    expect(pending?.supplierSku).toBeNull()
    expect(pending?.unitPriceKopecks).toBeNull()
    expect(pending?.lineTotalKopecks).toBeNull()
    expect(pending?.shippingEta).toBeNull()
    expect(pending?.quantity).toBe(4)
    expect(pending?.unit).toBe('шт.')
  })

  it('реквизиты и счёт помечены как учебные', () => {
    expect(baseOrder.number).toBe('853933')
    expect(baseOrder.payer.isFictional).toBe(true)
    expect(baseOrder.payer.name).toBe('ООО Учебный покупатель')
    expect(baseOrder.payer.inn).toBe('0000000000')
    expect(baseOrder.payer.kpp).toBe('000000000')
    expect(baseOrder.invoice.isTraining).toBe(true)
    expect(baseOrder.invoice.number).toBe('DEMO-853933')
  })
})
