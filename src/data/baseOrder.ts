import type { BaseOrder } from '../domain/types'
import rawOrder from './order.json'

/**
 * Базовые данные заявки — неизменённая копия materials/order.json.
 * TypeScript выводит для JSON широкие типы (string вместо 'matched' | 'pending'),
 * поэтому приводим к доменному типу; корректность структуры проверяется тестами.
 */
export const baseOrder = rawOrder as unknown as BaseOrder
