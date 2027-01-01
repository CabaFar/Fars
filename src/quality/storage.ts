import { QUALITY_STORE_KEY } from '../accessLogic'
import { notifyLocalChange } from '../notifyChange'
import { emptyStore, type QualityStore } from './types'

export function qualityStorageKey(): string {
  return QUALITY_STORE_KEY
}

export function loadStore(): QualityStore {
  try {
    const raw = localStorage.getItem(QUALITY_STORE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as Partial<QualityStore>
    return {
      version: 1,
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      issues: Array.isArray(parsed.issues) ? parsed.issues : [],
      equipment: (Array.isArray(parsed.equipment) ? parsed.equipment : []).map((e) => ({
        ...e,
        transfers: Array.isArray(e.transfers) ? e.transfers : [],
        maintenance: Array.isArray(e.maintenance) ? e.maintenance : [],
      })),
    }
  } catch {
    return emptyStore()
  }
}

export function saveStore(store: QualityStore): void {
  try {
    localStorage.setItem(QUALITY_STORE_KEY, JSON.stringify(store))
  } catch {
    /* ignore quota */
  }
  notifyLocalChange()
}
