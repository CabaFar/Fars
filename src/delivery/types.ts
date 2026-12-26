export type BranchId = 'wasita' | 'beirut'
export const BRANCHES: { id: BranchId; label: string }[] = [
  { id: 'wasita', label: 'الوسيطاء' },
  { id: 'beirut', label: 'بيروت (الخزامى)' },
]
export function branchLabel(id: BranchId): string {
  return id === 'wasita' ? 'الوسيطاء' : 'بيروت (الخزامى)'
}

export type DeliveryAppId = 'keeta' | 'hungerstation' | 'jahez'
export const DELIVERY_APPS: { id: DeliveryAppId; label: string }[] = [
  { id: 'keeta', label: 'كيتا' },
  { id: 'hungerstation', label: 'هنقرستيشن' },
  { id: 'jahez', label: 'جاهز' },
]
export function appLabel(id: DeliveryAppId): string {
  return DELIVERY_APPS.find((a) => a.id === id)?.label ?? id
}

export type DeliveryEntry = {
  id: string
  app: DeliveryAppId
  branch: BranchId
  dateFrom: string
  dateTo: string
  sales: number
  orders: number
  commission: number
  deliveryFees: number
  discounts: number
  refunds: number
  received: number
  receivedDate: string
  notes: string
}

export type DeliveryStore = {
  version: 1
  /** عمولة افتراضية % لكل تطبيق */
  commissionRates: Record<DeliveryAppId, number>
  entries: DeliveryEntry[]
}

export function emptyStore(): DeliveryStore {
  return { version: 1, commissionRates: { keeta: 0, hungerstation: 0, jahez: 0 }, entries: [] }
}
export function newId(): string {
  return `del-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
