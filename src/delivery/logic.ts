import type { DeliveryEntry } from './types'

export type EntryStatus = 'matched' | 'diff' | 'waiting'
export const STATUS_LABEL: Record<EntryStatus, string> = {
  matched: 'متطابق',
  diff: 'فرق',
  waiting: 'بانتظار التحويل',
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** صافي المستحق = المبيعات − العمولة − رسوم التوصيل − الخصومات/العروض − الملغاة/المستردة */
export function netDue(e: DeliveryEntry): number {
  return r2(e.sales - e.commission - e.deliveryFees - e.discounts - e.refunds)
}
/** الفرق = المستحق − المستلم (موجب: باقٍ لنا، سالب: استلمنا زيادة) */
export function diff(e: DeliveryEntry): number {
  return r2(netDue(e) - e.received)
}
export function entryStatus(e: DeliveryEntry): EntryStatus {
  if (e.received <= 0 && netDue(e) > 0) return 'waiting'
  return Math.abs(diff(e)) < 0.01 ? 'matched' : 'diff'
}
/** تحويل متأخر: بانتظار التحويل وانتهت الفترة قبل أكثر من 7 أيام */
export function isLateTransfer(e: DeliveryEntry, today: string): boolean {
  if (entryStatus(e) !== 'waiting') return false
  const end = new Date(`${e.dateTo || e.dateFrom}T00:00:00`).getTime()
  const now = new Date(`${today}T00:00:00`).getTime()
  if (Number.isNaN(end) || Number.isNaN(now)) return false
  return (now - end) / 86400000 > 7
}
export function commissionFromRate(sales: number, ratePercent: number): number {
  return r2((sales * ratePercent) / 100)
}

export type Totals = {
  sales: number; orders: number; commission: number; deliveryFees: number
  discounts: number; refunds: number; net: number; received: number; diff: number; count: number
}
export function totals(entries: DeliveryEntry[]): Totals {
  const t: Totals = { sales: 0, orders: 0, commission: 0, deliveryFees: 0, discounts: 0, refunds: 0, net: 0, received: 0, diff: 0, count: entries.length }
  for (const e of entries) {
    t.sales += e.sales; t.orders += e.orders; t.commission += e.commission
    t.deliveryFees += e.deliveryFees; t.discounts += e.discounts; t.refunds += e.refunds
    t.net += netDue(e); t.received += e.received; t.diff += diff(e)
  }
  for (const k of ['sales', 'commission', 'deliveryFees', 'discounts', 'refunds', 'net', 'received', 'diff'] as const) t[k] = r2(t[k])
  return t
}
