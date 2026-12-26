import { INVOICES_STORE_KEY } from '../accessLogic'
import { notifyLocalChange } from '../notifyChange'
import { emptyStore, type InvoiceStore } from './types'

export function loadStore(): InvoiceStore {
  try {
    const raw = localStorage.getItem(INVOICES_STORE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<InvoiceStore>
    return { version: 1, invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [] }
  } catch { return emptyStore() }
}
/** يرمي خطأ عند امتلاء التخزين المحلي حتى لا تضيع فاتورة بصمت */
export function saveStore(store: InvoiceStore): void {
  localStorage.setItem(INVOICES_STORE_KEY, JSON.stringify(store))
  notifyLocalChange()
}
