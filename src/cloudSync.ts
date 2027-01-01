import {
  FULL_BACKUP_KIND,
  collectBackup,
  restoreBackup,
  restoreBackupStores,
  type FullBackup,
} from './backup'
import {
  ALL_STORE_KEYS,
  FARS_ACCESS_SQL,
  OFFERS_STORE_KEY,
  allowedStoreKeys,
  mergeAccountantStores,
  type FarsAccess,
  type FarsRole,
} from './accessLogic'
import { getBrandId, storageKey } from './brand'
import { CLOUD_DIRTY_AT_KEY, CLOUD_DIRTY_KEY, LOCAL_CHANGE_EVENT } from './notifyChange'

export const CLOUD_ROW_ID = 'fars'
export const CLOUD_TABLE = 'fars_dashboard'
export const CLOUD_URL_KEY = 'shawarma-supabase-url'
export const CLOUD_ANON_KEY = 'shawarma-supabase-anon'

export const FARS_DASHBOARD_SQL = FARS_ACCESS_SQL

const PUSH_DELAY_MS = 800
const CLOUD_BASE_KEY = 'shawarma-cloud-base-updated-at'
const CLOUD_BASES_KEY = 'shawarma-cloud-base-stores-v1'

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
let currentAccess: FarsAccess | null = null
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
  currentAccess = null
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

export function setCloudAccess(access: FarsAccess | null): void {
  currentAccess = access
  if (access && access.role !== 'owner') {
    const allowed = new Set(allowedStoreKeys(access))
    try {
      for (const key of ALL_STORE_KEYS) {
        if (!allowed.has(key)) localStorage.removeItem(storageKey(key))
      }
    } catch { /* ignore */ }
  }
}
export function cloudAccess(): FarsAccess | null { return currentAccess }
export function cloudRole(): FarsRole | null { return currentAccess?.role ?? null }

function restoreForRole(payload: FullBackup): void {
  if (currentAccess && currentAccess.role !== 'owner') {
    restoreBackupStores(payload, allowedStoreKeys(currentAccess))
  } else {
    restoreBackup(payload)
  }
}
function allowedKeys(): string[] {
  return currentAccess ? allowedStoreKeys(currentAccess) : []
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

function baseMap(): Record<string, string> {
  try { return JSON.parse(readLocal(CLOUD_BASES_KEY) || '{}') as Record<string, string> } catch { return {} }
}
function setBaseMap(map: Record<string, string>): void {
  try { localStorage.setItem(CLOUD_BASES_KEY, JSON.stringify(map)) } catch { /* ignore */ }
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

async function fetchLegacyRow(): Promise<{ payload: FullBackup; updatedAt: string } | null> {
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

type SplitRow = { store_key: string; payload: unknown; updated_at: string }
async function fetchSplitRows(): Promise<SplitRow[] | null> {
  const keys = allowedKeys()
  if (!keys.length) return []
  const { url, anonKey } = getCloudConfig()
  const list = keys.map((k) => `"${k}"`).join(',')
  const res = await fetch(
    restUrl(url, `fars_stores?store_key=in.(${encodeURIComponent(list)})&select=store_key,payload,updated_at`),
    { headers: restHeaders(anonKey) },
  )
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 404 || text.includes('schema cache') || text.includes('does not exist')) {
      return null
    }
    throw new Error(explainError(res.status, text))
  }
  return JSON.parse(text) as SplitRow[]
}
function splitPayload(rows: SplitRow[]): { payload: FullBackup; updatedAt: string } {
  const stores: Record<string, unknown> = {}
  const bases = baseMap()
  let updatedAt = ''
  for (const row of rows) {
    stores[row.store_key] = row.payload ?? null
    bases[row.store_key] = row.updated_at
    if (row.updated_at > updatedAt) updatedAt = row.updated_at
  }
  setBaseMap(bases)
  return {
    payload: { kind: FULL_BACKUP_KIND, version: 1, brand: 'fars', exportedAt: updatedAt, stores },
    updatedAt,
  }
}
async function fetchCloudRow(): Promise<{ payload: FullBackup; updatedAt: string } | null> {
  if (!allowedKeys().length) return null
  const rows = await fetchSplitRows()
  if (rows && rows.length) return splitPayload(rows)
  if (currentAccess?.role === 'cashier') {
    if (rows === null) throw new Error('شغّل SQL إدارة الحسابات في Supabase أولًا لتفعيل حساب الكاشير.')
    return null
  }
  // قبل SQL الفصل، أو قبل ترحيل الصفوف: الصف الموحّد للمالك/المحاسب فقط
  return fetchLegacyRow()
}
/**
 * حذف الأكواد المقصود من المالك قد يصغّر مخزن العروض كثيرًا دفعة واحدة.
 * لا يُعفى من حارس النسخة الفارغة إلا بعلامة حذف أحدث من السحابية وبنية
 * عروض/منيو سليمة؛ النسخة الفارغة أو القديمة لا تحمل علامة جديدة.
 */
function intentionalOffersDeletion(local: unknown, remote: unknown): boolean {
  if (currentAccess?.role !== 'owner') return false
  const rec = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
  const l = rec(local); const r = rec(remote)
  if (!l || !Array.isArray(l.offers) || !Array.isArray(l.codes) || !Array.isArray(l.menu)) return false
  const localAt = typeof l.codesDeletedAt === 'string' ? Date.parse(l.codesDeletedAt) : NaN
  const remoteAt = r && typeof r.codesDeletedAt === 'string' ? Date.parse(r.codesDeletedAt) : NaN
  return Number.isFinite(localAt) && (!Number.isFinite(remoteAt) || localAt > remoteAt)
}

async function pushSplitRows(payload: FullBackup, remoteRows: SplitRow[]): Promise<string> {
  const { url, anonKey } = getCloudConfig()
  const keys = allowedKeys()
  const bases = baseMap()
  const dirtyAt = readLocal(CLOUD_DIRTY_AT_KEY)
  const size = (v: unknown) => JSON.stringify(v ?? null).length
  for (const row of remoteRows) {
    const local = payload.stores[row.store_key]
    if (size(row.payload) > 2000 && size(local) < size(row.payload) / 4 &&
        !(row.store_key === OFFERS_STORE_KEY && intentionalOffersDeletion(local, row.payload))) {
      restoreForRole(splitPayload(remoteRows).payload)
      clearDirty()
      throw new Error('أُلغي حفظ نسخة فارغة أو ناقصة وحُمّلت النسخة السحابية.')
    }
    const base = bases[row.store_key]
    const stale = base ? !sameInstant(base, row.updated_at)
      : Boolean(dirtyAt) && Date.parse(row.updated_at) > Date.parse(dirtyAt)
    if (stale) {
      restoreForRole(splitPayload(remoteRows).payload)
      clearDirty()
      throw new Error('وُجدت نسخة أحدث على الرابط، فأُلغي الحفظ القديم وحُمّلت النسخة الأحدث. أعد إدخال تعديلك الأخير إن لزم.')
    }
  }
  const pushedAt = new Date().toISOString()
  const body = keys.map((key) => ({
    store_key: key, payload: payload.stores[key] ?? null, updated_at: pushedAt,
  }))
  const res = await fetch(restUrl(url, 'fars_stores?on_conflict=store_key'), {
    method: 'POST', headers: restHeaders(anonKey), body: JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(explainError(res.status, text))
  const next = baseMap()
  for (const key of keys) next[key] = pushedAt
  setBaseMap(next)
  return pushedAt
}

export async function flushCloudPush(): Promise<void> {
  if (!cloudEnabled() || !cloudConfigured() || !authorized) return
  const { url, anonKey } = getCloudConfig()
  let payload = collectBackup()
  if (!allowedKeys().length) { clearDirty(); ready = true; return }
  syncing = true
  try {
    const splitRows = await fetchSplitRows()
    if (splitRows && (splitRows.length || currentAccess?.role !== 'owner')) {
      if (!splitRows.length && currentAccess?.role === 'accountant') {
        throw new Error('بيانات الصفحات المسموحة غير مرحّلة بعد. اطلب من المالك تشغيل SQL إدارة الحسابات.')
      }
      const pushedAt = await pushSplitRows(payload, splitRows)
      if (currentAccess?.role === 'owner') {
        // إبقاء الصف الموحّد محدثًا كنسخة توافق للمالك فقط
        await fetch(restUrl(url, `${CLOUD_TABLE}?on_conflict=id`), {
          method: 'POST', headers: restHeaders(anonKey),
          body: JSON.stringify({ id: CLOUD_ROW_ID, payload, updated_at: pushedAt }),
        }).catch(() => undefined)
        setBaseUpdatedAt(pushedAt)
      }
      clearDirty(); lastError = null; lastSyncedAt = pushedAt
      syncing = false; ready = true; emitStatus(); return
    }
    if (splitRows === null && currentAccess?.role === 'cashier') {
      throw new Error('شغّل SQL إدارة الحسابات في Supabase أولًا لتفعيل حساب الكاشير.')
    }
    if (splitRows && !splitRows.length && currentAccess?.role === 'owner') {
      // أول دفع بعد SQL: تهيئة الصفوف المفصولة من نسخة المالك المحلية
      const legacy = await fetchLegacyRow()
      const size = (v: unknown) => JSON.stringify(v ?? null).length
      if (legacy && size(legacy.payload.stores) > 2000 &&
          size(payload.stores) < size(legacy.payload.stores) / 4) {
        restoreForRole(legacy.payload); clearDirty(); setBaseUpdatedAt(legacy.updatedAt)
        throw new Error('أُلغي حفظ نسخة فارغة وحُمّلت النسخة السحابية الكاملة.')
      }
      const pushedAt = await pushSplitRows(payload, [])
      await fetch(restUrl(url, `${CLOUD_TABLE}?on_conflict=id`), {
        method: 'POST', headers: restHeaders(anonKey),
        body: JSON.stringify({ id: CLOUD_ROW_ID, payload, updated_at: pushedAt }),
      }).catch(() => undefined)
      setBaseUpdatedAt(pushedAt); clearDirty(); lastError = null; lastSyncedAt = pushedAt
      syncing = false; ready = true; emitStatus(); return
    }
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
    if (currentAccess?.role === 'accountant') {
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
  if (!allowedKeys().length && authorized) { ready = true; emitStatus(); return }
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
