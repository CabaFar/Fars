import { createIsolatedSupabase, getSupabase } from './supabaseClient'
import {
  ALL_PAGES, defaultPages, normalizeBranch, normalizePages,
  type FarsAccess, type FarsRole,
} from './accessLogic'

export type AccessRow = FarsAccess
export type AccessState =
  | { kind: 'granted'; access: FarsAccess; setupRequired: boolean }
  | { kind: 'denied'; email: string }
  | { kind: 'error'; email: string; message: string }

type RawRow = {
  email: string; role: string; active: boolean
  display_name?: string | null; branch?: string | null; pages?: string[] | null
}

function isSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase()
  return ['42p01', '42703', 'pgrst204', 'pgrst205', 'pgrst202', 'schema cache',
    'does not exist', 'could not find'].some((s) => text.includes(s))
}
function toAccess(row: RawRow): FarsAccess | null {
  if (row.role !== 'owner' && row.role !== 'accountant' && row.role !== 'cashier') return null
  const role = row.role as FarsRole
  return {
    email: row.email.trim().toLowerCase(),
    role,
    branch: role === 'owner' ? 'all' : normalizeBranch(row.branch),
    pages: normalizePages(role, row.pages),
    displayName: (row.display_name ?? '').trim(),
    active: Boolean(row.active),
  }
}
const ownerFallback = (email: string): FarsAccess => ({
  email, role: 'owner', branch: 'all', pages: [...ALL_PAGES], displayName: '', active: true,
})

/**
 * صلاحية المستخدم من fars_access. قبل SQL الإعداد يُعامل المسجل كمالك مؤقتًا
 * حتى لا يُحبس المالك، وتظهر له خطوة SQL. بعده: لا صف مفعّل = لا بيانات.
 */
export async function fetchAccess(email: string): Promise<AccessState> {
  const cleanEmail = email.trim().toLowerCase()
  const supabase = getSupabase()
  if (!supabase) return { kind: 'error', email: cleanEmail, message: 'إعداد Supabase غير موجود على هذا الجهاز.' }
  const extended = await supabase.from('fars_access')
    .select('email, role, active, display_name, branch, pages')
    .eq('email', cleanEmail).maybeSingle()
  if (!extended.error) {
    const access = extended.data ? toAccess(extended.data as RawRow) : null
    if (!access || !access.active) return { kind: 'denied', email: cleanEmail }
    return { kind: 'granted', access, setupRequired: false }
  }
  if (!isSchemaError(extended.error)) {
    return { kind: 'error', email: cleanEmail, message: 'تعذر التحقق من الصلاحيات. حاول مرة أخرى.' }
  }
  const legacy = await supabase.from('fars_access')
    .select('email, role, active').eq('email', cleanEmail).maybeSingle()
  if (legacy.error) {
    if (isSchemaError(legacy.error)) {
      return { kind: 'granted', access: ownerFallback(cleanEmail), setupRequired: true }
    }
    return { kind: 'error', email: cleanEmail, message: 'تعذر التحقق من الصلاحيات. حاول مرة أخرى.' }
  }
  const access = legacy.data ? toAccess(legacy.data as RawRow) : null
  if (!access || !access.active) return { kind: 'denied', email: cleanEmail }
  return { kind: 'granted', access, setupRequired: true }
}

export async function listAccessRows(): Promise<{ rows: AccessRow[]; setupRequired: boolean }> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const extended = await supabase.from('fars_access')
    .select('email, role, active, display_name, branch, pages').order('role').order('email')
  if (!extended.error) {
    const probe = await supabase.from('fars_stores').select('store_key').limit(1)
    return {
      rows: ((extended.data ?? []) as RawRow[]).map(toAccess).filter((r): r is FarsAccess => Boolean(r)),
      setupRequired: Boolean(probe.error && isSchemaError(probe.error)),
    }
  }
  if (!isSchemaError(extended.error)) throw new Error('تعذر قراءة قائمة الحسابات.')
  const legacy = await supabase.from('fars_access')
    .select('email, role, active').order('role').order('email')
  if (legacy.error) {
    if (isSchemaError(legacy.error)) return { rows: [], setupRequired: true }
    throw new Error('تعذر قراءة قائمة الحسابات.')
  }
  return {
    rows: ((legacy.data ?? []) as RawRow[]).map(toAccess).filter((r): r is FarsAccess => Boolean(r)),
    setupRequired: true,
  }
}

/** إنشاء/تعديل صلاحية كاشير أو محاسب (للمالك فقط عبر RLS). */
export async function upsertAccess(input: Omit<FarsAccess, 'active'> & { active?: boolean }): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const email = input.email.trim().toLowerCase()
  const pages = input.pages.length ? input.pages : defaultPages(input.role)
  const { error } = await supabase.from('fars_access').upsert({
    email, role: input.role, active: input.active ?? true,
    display_name: input.displayName.trim(), branch: input.branch, pages,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'email' })
  if (!error) return
  // قبل SQL الفصل: المحاسب بالصلاحيات الافتراضية فقط يبقى قابلًا للحفظ
  const isDefaultAccountant = input.role === 'accountant' && input.branch === 'all' &&
    JSON.stringify([...pages].sort()) === JSON.stringify([...defaultPages('accountant')].sort())
  if (isSchemaError(error) && isDefaultAccountant) {
    const legacy = await supabase.from('fars_access').upsert(
      { email, role: 'accountant', active: input.active ?? true, updated_at: new Date().toISOString() },
      { onConflict: 'email' },
    )
    if (!legacy.error) return
  }
  if (isSchemaError(error)) throw new Error('شغّل SQL إدارة الحسابات أولًا من أعلى هذه الصفحة، ثم أعد الحفظ.')
  throw new Error('تعذر حفظ الحساب. تحقق أن حسابك مالك مفعّل وأن البريد صحيح.')
}

export async function setAccessActive(email: string, active: boolean): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { error } = await supabase.from('fars_access')
    .update({ active, updated_at: new Date().toISOString() })
    .eq('email', email.trim().toLowerCase())
  if (error) throw new Error('تعذر تحديث حالة الحساب.')
}

export async function deleteAccess(email: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { error } = await supabase.from('fars_access').delete()
    .eq('email', email.trim().toLowerCase())
  if (error) throw new Error('تعذر حذف الصلاحية.')
}

/**
 * إنشاء حساب دخول الموظف بكلمة مرور يعيّنها المالك، بعميل معزول لا يبدّل
 * جلسة المالك. كلمة المرور لا تُحفظ في الداشبورد أبدًا.
 */
export async function createAuthUser(email: string, password: string): Promise<string> {
  const isolated = createIsolatedSupabase()
  if (!isolated) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { data, error } = await isolated.auth.signUp({ email: email.trim().toLowerCase(), password })
  if (error) {
    const text = error.message.toLowerCase()
    if (text.includes('already registered') || text.includes('already exists')) {
      return 'حساب الدخول موجود أصلًا، وحُفظت صلاحيته. كلمة مروره الحالية لم تتغير.'
    }
    if (text.includes('signups not allowed') || text.includes('signup is disabled')) {
      return 'حُفظت الصلاحية، لكن إنشاء الحسابات معطّل في Supabase. أنشئ المستخدم من Authentication ← Add user بنفس البريد.'
    }
    if (text.includes('password')) return 'حُفظت الصلاحية، لكن كلمة المرور مرفوضة. اختر كلمة أقوى وأعد المحاولة.'
    return 'حُفظت الصلاحية، لكن تعذر إنشاء حساب الدخول تلقائيًا. أنشئه من Supabase ← Authentication بنفس البريد.'
  }
  if (data.session) {
    await isolated.auth.signOut().catch(() => undefined)
    return 'تم إنشاء حساب الدخول وحفظ الصلاحية. سلّم الموظف البريد وكلمة المرور.'
  }
  return 'أُنشئ الحساب وحُفظت الصلاحية، لكنه يحتاج تأكيد البريد قبل أول دخول: افتح رسالة التأكيد في بريد الموظف واضغط رابطها، ثم سجّل الدخول بنفس البريد وكلمة المرور.'
}
