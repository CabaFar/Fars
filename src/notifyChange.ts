import { getBrandId } from './brand'

export const LOCAL_CHANGE_EVENT = 'shawarma-local-change'
export const CLOUD_DIRTY_KEY = 'shawarma-cloud-dirty'
export const CLOUD_DIRTY_AT_KEY = 'shawarma-cloud-dirty-at'

export function notifyLocalChange(): void {
  if (getBrandId() !== 'fars') return
  try {
    localStorage.setItem(CLOUD_DIRTY_KEY, '1')
    localStorage.setItem(CLOUD_DIRTY_AT_KEY, new Date().toISOString())
  } catch {
    /* ignore quota */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LOCAL_CHANGE_EVENT))
  }
}
