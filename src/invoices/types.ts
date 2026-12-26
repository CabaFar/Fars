export type BranchId = 'wasita' | 'beirut'
export const BRANCHES: { id: BranchId; label: string }[] = [
  { id: 'wasita', label: 'الوسيطاء' },
  { id: 'beirut', label: 'بيروت (الخزامى)' },
]
export function branchLabel(id: BranchId): string {
  return id === 'wasita' ? 'الوسيطاء' : 'بيروت (الخزامى)'
}
export type TaxStatus = 'valid' | 'invalid' | 'incomplete'
export const TAX_LABEL: Record<TaxStatus, string> = {
  valid: 'صالحة للضريبة',
  invalid: 'غير صالحة للضريبة',
  incomplete: 'ناقصة',
}
export type InvoiceRecord = {
  id: string
  supplier: string
  branch: BranchId
  date: string
  invoiceNo: string
  amountExVat: number
  vat: number
  total: number
  category: string
  categoryKey: string
  /** رابط القيد المرتبط: branch|YYYY-MM-DD|categoryKey أو فارغ */
  entryKey: string
  entryAmount: number
  taxStatus: TaxStatus
  notes: string
  fileName: string
  mime: string
  sizeBytes: number
  originalSizeBytes: number
  storage: 'supabase' | 'inline' | 'none'
  storagePath: string
  dataUrl: string
  createdAt: string
  updatedAt: string
}
export type InvoiceStore = { version: 1; invoices: InvoiceRecord[] }
export function emptyStore(): InvoiceStore { return { version: 1, invoices: [] } }
export function newId(): string { return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function entryKeyOf(branch: BranchId, date: string, categoryKey: string): string {
  return `${branch}|${date}|${categoryKey}`
}
