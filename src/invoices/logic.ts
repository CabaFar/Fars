import { TAX_LABEL, branchLabel, type InvoiceRecord, type TaxStatus } from './types'

const r2 = (n: number) => Math.round(n * 100) / 100

/** الحقول الناقصة — تُعلَّم ولا تُخمَّن أبدًا */
export function missingFields(inv: InvoiceRecord): string[] {
  const m: string[] = []
  if (!inv.supplier.trim()) m.push('المورد')
  if (!inv.date) m.push('التاريخ')
  if (!inv.invoiceNo.trim()) m.push('رقم الفاتورة')
  if (!(inv.total > 0)) m.push('الإجمالي')
  if (!(inv.amountExVat > 0)) m.push('المبلغ قبل الضريبة')
  if (!(inv.vat > 0) && inv.taxStatus === 'valid') m.push('الضريبة')
  if (inv.storage === 'none' || (!inv.dataUrl && !inv.storagePath)) m.push('الملف')
  return m
}
export function effectiveStatus(inv: InvoiceRecord): TaxStatus {
  if (inv.taxStatus === 'invalid') return 'invalid'
  if (inv.taxStatus === 'incomplete' || missingFields(inv).length > 0) return 'incomplete'
  return 'valid'
}
export type InvoiceFilter = { supplier: string; month: string; branch: string; status: string; q: string }
export function filterInvoices(list: InvoiceRecord[], f: InvoiceFilter): InvoiceRecord[] {
  const q = f.q.trim()
  return list.filter((i) =>
    (f.supplier === 'all' || i.supplier === f.supplier) &&
    (!f.month || i.date.slice(0, 7) === f.month) &&
    (f.branch === 'all' || i.branch === f.branch) &&
    (f.status === 'all' || effectiveStatus(i) === f.status) &&
    (!q || [i.supplier, i.invoiceNo, i.category, i.notes, i.date, i.fileName].some((x) => x.includes(q))),
  ).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
}
export type InvoiceTotals = { count: number; total: number; exVat: number; vat: number; inputVat: number; incomplete: number; invalid: number; inlineBytes: number }
export function totals(list: InvoiceRecord[]): InvoiceTotals {
  const t: InvoiceTotals = { count: list.length, total: 0, exVat: 0, vat: 0, inputVat: 0, incomplete: 0, invalid: 0, inlineBytes: 0 }
  for (const i of list) {
    t.total += i.total; t.exVat += i.amountExVat; t.vat += i.vat
    if (effectiveStatus(i) === 'valid') t.inputVat += i.vat
    if (effectiveStatus(i) === 'incomplete') t.incomplete++
    if (effectiveStatus(i) === 'invalid') t.invalid++
    if (i.storage === 'inline') t.inlineBytes += i.sizeBytes
  }
  t.total = r2(t.total); t.exVat = r2(t.exVat); t.vat = r2(t.vat); t.inputVat = r2(t.inputVat)
  return t
}
export function suppliersOf(list: InvoiceRecord[]): string[] {
  return [...new Set(list.map((i) => i.supplier.trim()).filter(Boolean))].sort()
}
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} بايت`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} كيلوبايت`
  return `${(n / 1024 / 1024).toFixed(2)} ميجا`
}
const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`
export function toCsv(list: InvoiceRecord[]): string {
  const head = ['المورد', 'الفرع', 'التاريخ', 'رقم الفاتورة', 'قبل الضريبة', 'الضريبة', 'الإجمالي', 'التصنيف', 'الحالة', 'الناقص', 'القيد المرتبط', 'الملف', 'الحجم', 'ملاحظات']
  const rows = list.map((i) => [
    i.supplier, branchLabel(i.branch), i.date, i.invoiceNo, i.amountExVat, i.vat, i.total,
    i.category, TAX_LABEL[effectiveStatus(i)], missingFields(i).join('، '), i.entryKey,
    i.fileName, formatBytes(i.sizeBytes), i.notes,
  ].map(csvCell).join(','))
  return '\uFEFF' + [head.map(csvCell).join(','), ...rows].join('\n')
}
