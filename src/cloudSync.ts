import {
  FULL_BACKUP_KIND,
  collectBackup,
  restoreBackup,
  restoreBackupStores,
  type FullBackup,
} from './backup'
import {
  FARS_ACCESS_SQL,
  allowedStoreKeys,
  mergeAccountantStores,
  type FarsRole,
} from './accessLogic'
import { getBrandId } from './brand'
import { CLOUD_DIRTY_AT_KEY, CLOUD_DIRTY_KEY, LOCAL_CHANGE_EVENT } from './notifyChange'

export const CLOUD_ROW_ID = 'fars'
export const CLOUD_TABLE = 'fars_dashboard'
export const CLOUD_URL_KEY = 'shawarma-supabase-url'
export const CLOUD_ANON_KEY = 'shawarma-supabase-anon'

export const FARS_DASHBOARD_SQL = FARS_ACCESS_SQL

const PUSH_DELAY_MS = 800
const CLOUD_BASE_KEY = 'shawarma-cloud-base-updated-at'

type FileConfig = { url?: string; anonKey?: string }

export type CloudStatus = {
  enabled: boolean
  configured: boolean
  ready: boolean
  syncing: boolean
  lastError: string | null
  lastSyncedAt: string | null
}

let fileConfig: FileConfig = {}
let accessToken: string | null = null
let authorized = false
let currentRole: FarsRole | null = null
let ready = false
let syncing = false
let lastError: string | null = null
let lastSyncedAt: string | null = null
let pushTimer = 0
let started = false

function emitStatus(): void {
  window.dispatchEvent(new Event('shawarma-cloud-status'))
}

// ربط افتراضي بمشروع شاورما بسيط: المفتاح publishable عام بطبيعته،
const DEFAULT_CLOUD_URL = 'https://mzouyhqnaeouvngigggm.supabase.co'
const DEFAULT_CLOUD_ANON = 'sb_publishable_-PtHDhRC5C2eLn2l6b4ygw_Zq7leUxU'

function envUrl(): string {
  return String(import.meta.env.SHAWARMA_SUPABASE_URL ?? '').trim()
}

function envAnon(): string {
  return String(import.meta.env.SHAWARMA_SUPABASE_ANON_KEY ?? '').trim()
}

function readLocal(key: string): string {
  try {
    return (localStorage.getItem(key) ?? '').trim()
  } catch {
    return ''
  }
}

export function readSavedCloudConfig(): { url: string; anonKey: string } {
  return {
    url: readLocal(CLOUD_URL_KEY),
    anonKey: readLocal(CLOUD_ANON_KEY),
  }
}

export function getCloudConfig(): { url: string; anonKey: string } {
  const saved = readSavedCloudConfig()
  return {
    url: (envUrl() || saved.url || fileConfig.url || DEFAULT_CLOUD_URL).trim().replace(/\/+$/, ''),
    anonKey: (envAnon() || saved.anonKey || fileConfig.anonKey || DEFAULT_CLOUD_ANON).trim(),
  }
}

export function cloudEnabled(): boolean {
  return getBrandId() === 'fars'
}

export function cloudConfigured(): boolean {
  const { url, anonKey } = getCloudConfig()
  return Boolean(url && anonKey)
}

export function getCloudStatus(): CloudStatus {
  return {
    enabled: cloudEnabled(),
    configured: cloudConfigured(),
    ready,
    syncing,
    lastError,
    lastSyncedAt,
  }
}

export function subscribeCloudStatus(onChange: () => void): () => void {
  window.addEventListener('shawarma-cloud-status', onChange)
  return () => window.removeEventListener('shawarma-cloud-status', onChange)
}

export function saveCloudConfig(url: string, anonKey: string): void {
  localStorage.setItem(CLOUD_URL_KEY, url.trim().replace(/\/+$/, ''))
  localStorage.setItem(CLOUD_ANON_KEY, anonKey.trim())
  accessToken = null
  authorized = false
  currentRole = null
  ready = false
  lastError = null
  emitStatus()
}

/** جلسة تسجيل الدخول: تُضبط من بوابة الدخول، والمزامنة لا تعمل قبلها لعلامة fars. */
export function setCloudAccessToken(token: string | null): void {
  accessToken = token
}

export function setCloudAuthorized(value: boolean): void {
  authorized = value
}

export function cloudAuthorized(): boolean {
  return authorized
}

/** دور المستخدم المسجل: يحدد نطاق الاستعادة والدفع (المحاسب لا يلمس المخزون/الموارد). */
export function setCloudRole(role: FarsRole | null): void {
  currentRole = role
}

export function cloudRole(): FarsRole | null {
  return currentRole
}

function restoreForRole(payload: FullBackup): void {
  if (currentRole === 'accountant') {
    restoreBackupStores(payload, allowedStoreKeys('accountant'))
  } else {
    restoreBackup(payload)
  }
}

function isDirty(): boolean {
  return readLocal(CLOUD_DIRTY_KEY) === '1'
}

function clearDirty(): void {
  try {
    localStorage.removeItem(CLOUD_DIRTY_KEY)
    localStorage.removeItem(CLOUD_DIRTY_AT_KEY)
  } catch {
    /* ignore */
  }
}

function baseUpdatedAt(): string {
  return readLocal(CLOUD_BASE_KEY)
}

function setBaseUpdatedAt(value: string): void {
  try {
    if (value) localStorage.setItem(CLOUD_BASE_KEY, value)
  } catch {
    /* ignore */
  }
}

function sameInstant(a: string, b: string): boolean {
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb
}

function hasLocalDashboard(): boolean {
  const backup = collectBackup()
  return Object.values(backup.stores).some((value) => value != null)
}

function isFullBackup(value: unknown): value is FullBackup {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as FullBackup).kind === FULL_BACKUP_KIND &&
      (value as FullBackup).stores &&
      typeof (value as FullBackup).stores === 'object',
  )
}

function restHeaders(anonKey: string): HeadersInit {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${accessToken ?? anonKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation,resolution=merge-duplicates',
  }
}

function restUrl(base: string, path: string): string {
  return `${base}/rest/v1/${path}`
}

function explainError(status: number, body: string): string {
  if (status === 404 || body.includes('schema cache') || body.includes('does not exist')) {
    return 'الجدول غير موجود. انسخ أمر SQL مرة واحدة من الأسفل وشغّله في Supabase.'
  }
  if (status === 401 || status === 403) {
    return 'المفتاح أو صلاحيات الجدول غير صحيحة. تأكد من مفتاح anon ومن سياسات الأمان.'
  }
  return 'تعذر الاتصال بـ Supabase. تحقق من الرابط والمفتاح.'
}

export async function loadCloudFileConfig(): Promise<void> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}cloud.json`, { cache: 'no-store' })
    if (!res.ok) return
    const json = (await res.json()) as FileConfig
    if (json && typeof json === 'object') fileConfig = json
  } catch {
    /* optional file */
  }
}

async function fetchCloudRow(): Promise<{ payload: FullBackup; updatedAt: string } | null> {
  const { url, anonKey } = getCloudConfig()
  const res = await fetch(
    restUrl(url, `${CLOUD_TABLE}?id=eq.${encodeURIComponent(CLOUD_ROW_ID)}&select=payload,updated_at`),
    { headers: restHeaders(anonKey) },
  )
  const text = await res.text()
  if (!res.ok) throw new Error(explainError(res.status, text))
  const rows = JSON.parse(text) as Array<{ payload?: unknown; updated_at?: string }>
  const row = rows[0]
  if (!row || !isFullBackup(row.payload)) return null
  return { payload: row.payload, updatedAt: row.updated_at ?? '' }
}

export async function flushCloudPush(): Promise<void> {
  if (!cloudEnabled() || !cloudConfigured() || !authorized) return
  const { url, anonKey } = getCloudConfig()
  let payload = collectBackup()
  syncing = true
  try {
    // حماية من الكتابة القديمة: إن تغيرت النسخة السحابية منذ آخر
    // قراءة/حفظ لهذا الجهاز، أو كانت أحدث من تعديل محلي قديم لم
    // يُحفظ، يُلغى الدفع وتُحمّل النسخة الأحدث بدل الكتابة فوقها.
    const remote = await fetchCloudRow()
    if (remote) {
      // حماية من دفع نسخة فارغة فوق بيانات حقيقية
      const size = (v: unknown) => JSON.stringify(v ?? null).length
      const localSize = size(payload.stores)
      const remoteSize = size(remote.payload.stores)
      if (remoteSize > 2000 && localSize < remoteSize / 4) {
        restoreForRole(remote.payload)
        clearDirty()
        setBaseUpdatedAt(remote.updatedAt)
        lastSyncedAt = remote.updatedAt
        throw new Error('أُلغي حفظ نسخة فارغة أو ناقصة وحُمّلت النسخة السحابية الكاملة.')
      }
      const base = baseUpdatedAt()
      const dirtyAt = readLocal(CLOUD_DIRTY_AT_KEY)
      const remoteMs = Date.parse(remote.updatedAt)
      const staleBase = Boolean(base) && !sameInstant(base, remote.updatedAt)
      const staleDirty =
        !base && Boolean(dirtyAt) && Number.isFinite(remoteMs) && remoteMs > Date.parse(dirtyAt)
      if (staleBase || staleDirty) {
        restoreForRole(remote.payload)
        clearDirty()
        setBaseUpdatedAt(remote.updatedAt)
        lastSyncedAt = remote.updatedAt
        throw new Error(
          'وُجدت نسخة أحدث على الرابط، فأُلغي الحفظ القديم وحُمّلت النسخة الأحدث. أعد إدخال تعديلك الأخير إن لزم.',
        )
      }
    }
    if (currentRole === 'accountant') {
      if (!remote) {
        throw new Error('لا توجد نسخة سحابية للدمج معها. أُلغي الحفظ حمايةً للبيانات.')
      }
      payload = {
        ...remote.payload,
        exportedAt: new Date().toISOString(),
        stores: mergeAccountantStores(payload.stores, remote.payload.stores),
      }
    }
  } catch (err) {
    syncing = false
    lastError = err instanceof Error ? err.message : 'تعذر حفظ النسخة على الرابط.'
    emitStatus()
    throw err
  }
  emitStatus()
  try {
    const pushedAt = new Date().toISOString()
    const res = await fetch(restUrl(url, `${CLOUD_TABLE}?on_conflict=id`), {
      method: 'POST',
      headers: restHeaders(anonKey),
      body: JSON.stringify({
        id: CLOUD_ROW_ID,
        payload,
        updated_at: pushedAt,
      }),
    })
    const text = await res.text()
    if (!res.ok) throw new Error(explainError(res.status, text))
    clearDirty()
    setBaseUpdatedAt(pushedAt)
    lastError = null
    lastSyncedAt = pushedAt
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'تعذر حفظ النسخة على الرابط.'
    throw err
  } finally {
    syncing = false
    ready = true
    emitStatus()
  }
}

export function scheduleCloudPush(): void {
  if (!cloudEnabled() || !cloudConfigured() || !ready) return
  window.clearTimeout(pushTimer)
  pushTimer = window.setTimeout(() => {
    void flushCloudPush().catch(() => {
      /* status already recorded */
    })
  }, PUSH_DELAY_MS)
}

export async function restoreFromCloud(): Promise<void> {
  if (!cloudEnabled()) throw new Error('الاستعادة من السحابة متاحة لشاورما البسيط فقط.')
  if (!authorized) throw new Error('سجّل الدخول أولاً ثم أعد المحاولة.')
  if (!cloudConfigured()) throw new Error('اربط مشروع Supabase أولاً ثم أعد المحاولة.')
  syncing = true
  emitStatus()
  try {
    const remote = await fetchCloudRow()
    if (!remote) throw new Error('لا توجد نسخة محفوظة على Supabase بعد.')
    restoreForRole(remote.payload)
    clearDirty()
    lastError = null
    setBaseUpdatedAt(remote.updatedAt)
      lastSyncedAt = remote.updatedAt || new Date().toISOString()
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'تعذر استعادة النسخة من Supabase.'
    throw err
  } finally {
    syncing = false
    ready = true
    emitStatus()
  }
}

async function hydrateFromCloud(): Promise<void> {
  if (!cloudEnabled() || !cloudConfigured() || !authorized) {
    ready = true
    return
  }
  try {
    const remote = await fetchCloudRow()
    if (remote && isDirty() && !hasLocalDashboard()) {
      restoreForRole(remote.payload)
      clearDirty()
      setBaseUpdatedAt(remote.updatedAt)
      lastSyncedAt = remote.updatedAt || new Date().toISOString()
      lastError = null
      ready = true
      emitStatus()
      return
    }
    if (isDirty()) {
      await flushCloudPush()
      return
    }
    if (remote) {
      restoreForRole(remote.payload)
      setBaseUpdatedAt(remote.updatedAt)
      lastSyncedAt = remote.updatedAt || new Date().toISOString()
      lastError = null
    } else if (hasLocalDashboard()) {
      await flushCloudPush()
      return
    }
    ready = true
    emitStatus()
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'تعذر قراءة النسخة من الرابط.'
    ready = true
    emitStatus()
  }
}

function listenForLocalChanges(): void {
  if (started) return
  started = true
  window.addEventListener(LOCAL_CHANGE_EVENT, () => {
    scheduleCloudPush()
  })
}

export async function prepareCloud(): Promise<void> {
  if (!cloudEnabled()) {
    ready = true
    return
  }
  if (!authorized) return
  await loadCloudFileConfig()
  listenForLocalChanges()
  emitStatus()
  await hydrateFromCloud()
}
