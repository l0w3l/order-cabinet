/** Типы исходных данных заявки (соответствуют materials/order.json). */

export type BaseItemStatus = 'matched' | 'pending'

export interface BaseOrderItem {
  id: number
  clientName: string
  supplierName: string | null
  supplierSku: string | null
  quantity: number
  unit: string
  unitPriceKopecks: number | null
  lineTotalKopecks: number | null
  shippingEta: string | null
  status: BaseItemStatus
}

export interface Payer {
  name: string
  inn: string
  kpp: string
  address: string
  email: string
  isFictional: boolean
  note: string
}

export interface InvoiceSource {
  number: string
  filename: string
  url: string
  isTraining: boolean
  note: string
}

export interface BaseOrder {
  number: string
  paymentStatus: string
  processedCount: number
  totalCount: number
  currency: string
  totalKopecks: number
  payer: Payer
  invoice: InvoiceSource
  items: BaseOrderItem[]
  processingNote: string
}
