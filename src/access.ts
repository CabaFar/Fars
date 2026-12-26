import { getSupabase } from './supabaseClient'
import type { FarsRole } from './accessLogic'

export type AccessRow = {
  email: string
  role: FarsRole
  active: boolean
}

export type AccessState =
  | { kind: 'granted'; role: FarsRole; email: string; setupRequired: boolean }
  | { kind: 'denied'; email: string }
  | { kind: 'error'; email: string; message: string }

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase()
  return (
    text.includes('42p01') ||
    text.includes('pgrst205') ||
    text.includes('pgrst202') ||
    text.includes('schema cache') ||
    text.includes('does not exist') ||
    text.includes('could not find the table')
  )
}

/**
 * قراءة دور المستخدم المسجل من fars_access.
 * قبل تشغيل SQL الإعداد (الجدول غير موجود) يُعامل المسجل كمالك مؤقتًا
 * حتى لا يُحبس المالك خارج داشبورده، وتظهر له إرشادات الإعداد ونسخ SQL.
 * بعد إنشاء الجدول: لا صف مفعّل = لا وصول ولا بيانات ولا مزامنة.
 */
export async function fetchAccess(email: string): Promise<AccessState> {
  const cleanEmail = email.trim().toLowerCase()
  const supabase = getSupabase()
  if (!supabase) return { kind: 'error', email: cleanEmail, message: 'إعداد Supabase غير موجود على هذا الجهاز.' }
  const { data, error } = await supabase
    .from('fars_access')
    .select('email, role, active')
    .eq('email', cleanEmail)
    .maybeSingle()
  if (error) {
    if (isMissingTableError(error)) {
      return { kind: 'granted', role: 'owner', email: cleanEmail, setupRequired: true }
    }
    return { kind: 'error', email: cleanEmail, message: 'تعذر التحقق من الصلاحيات. حاول مرة أخرى.' }
  }
  if (!data || !data.active || (data.role !== 'owner' && data.role !== 'accountant')) {
    return { kind: 'denied', email: cleanEmail }
  }
  return { kind: 'granted', role: data.role, email: cleanEmail, setupRequired: false }
}

export async function listAccessRows(): Promise<{ rows: AccessRow[]; setupRequired: boolean }> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { data, error } = await supabase
    .from('fars_access')
    .select('email, role, active')
    .order('role')
    .order('email')
  if (error) {
    if (isMissingTableError(error)) return { rows: [], setupRequired: true }
    throw new Error('تعذر قراءة قائمة الصلاحيات.')
  }
  return { rows: (data ?? []) as AccessRow[], setupRequired: false }
}

/** إضافة/تفعيل محاسب من صفحة إعدادات المالك. */
export async function upsertAccountant(email: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { error } = await supabase.from('fars_access').upsert(
    {
      email: email.trim().toLowerCase(),
      role: 'accountant',
      active: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'email' },
  )
  if (error) {
    if (isMissingTableError(error)) {
      throw new Error('جدول الصلاحيات غير موجود بعد. شغّل SQL الإعداد أولًا.')
    }
    throw new Error('تعذر حفظ بريد المحاسب. تحقق أن حسابك مالك مفعّل.')
  }
}

export async function setAccessActive(email: string, active: boolean): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('إعداد Supabase غير موجود على هذا الجهاز.')
  const { error } = await supabase
    .from('fars_access')
    .update({ active, updated_at: new Date().toISOString() })
    .eq('email', email.trim().toLowerCase())
  if (error) throw new Error('تعذر تحديث الصلاحية.')
}
