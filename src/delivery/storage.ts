import { DELIVERY_STORE_KEY } from '../accessLogic'
import { notifyLocalChange } from '../notifyChange'
import { emptyStore, type DeliveryStore } from './types'

export function loadStore(): DeliveryStore {
  try {
    const raw = localStorage.getItem(DELIVERY_STORE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<DeliveryStore>
    const base = emptyStore()
    return {
      version: 1,
      commissionRates: { ...base.commissionRates, ...(parsed.commissionRates ?? {}) },
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    }
  } catch {
    return emptyStore()
  }
}
export function saveStore(store: DeliveryStore): void {
  try {
    localStorage.setItem(DELIVERY_STORE_KEY, JSON.stringify(store))
  } catch {
    /* ignore quota */
  }
  notifyLocalChange()
}
