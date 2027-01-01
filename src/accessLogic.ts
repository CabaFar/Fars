export type FarsRole = 'owner' | 'accountant'
export type FarsPage = 'accounting' | 'cash' | 'inventory' | 'hr' | 'quality' | 'delivery' | 'invoices' | 'reports' | 'offers'

export const ACCOUNTING_STORE_KEY = 'shawarma-accounting-aug-2026-v1'
export const CASH_STORE_KEY = 'daily-cash-ledger-aug-2026-v1'
export const HR_STORE_KEY = 'shawarma-hr-employees-v1'
export const QUALITY_STORE_KEY = 'shawarma-quality-v1'
export const DELIVERY_STORE_KEY = 'shawarma-delivery-v1'
export const INVOICES_STORE_KEY = 'shawarma-invoices-v1'
export const OFFERS_STORE_KEY = 'shawarma-offers-v1'
export const INVENTORY_STORE_KEYS = [
  'shawarma-inventory-v1',
  'shawarma-inventory-prices-v1',
  'shawarma-inventory-extras-v1',
  'shawarma-inventory-units-v1',
  'shawarma-inventory-removed-v1',
  'shawarma-inventory-meta-v1',
] as const

/** الصفحات التي يراها كل دور. المحاسب: المحاسبة والكاش وتطبيقات التوصيل والفواتير (تدقيق مالي). */
export function canAccessPage(role: FarsRole, page: FarsPage): boolean {
  if (role === 'owner') return true
  return page === 'accounting' || page === 'cash' || page === 'delivery' || page === 'invoices' || page === 'reports'
}

/** مفاتيح stores التي يحق للدور استعادتها محليًا من النسخة السحابية. */
export function allowedStoreKeys(role: FarsRole): string[] {
  if (role === 'owner') {
    return [ACCOUNTING_STORE_KEY, CASH_STORE_KEY, DELIVERY_STORE_KEY, INVOICES_STORE_KEY, OFFERS_STORE_KEY, HR_STORE_KEY, QUALITY_STORE_KEY, ...INVENTORY_STORE_KEYS]
  }
  return [ACCOUNTING_STORE_KEY, CASH_STORE_KEY, DELIVERY_STORE_KEY, INVOICES_STORE_KEY]
}

/**
 * دمج دفع المحاسب: المحاسبة والكاش وتطبيقات التوصيل والفواتير من نسخته المحلية،
 * والمخزون والموارد البشرية والجودة والصيانة تبقى كما هما في النسخة السحابية الحالية
 * حتى لا يستبدلهما المحاسب بنسخة محلية فارغة أو قديمة.
 */
export function mergeAccountantStores(
  localStores: Record<string, unknown>,
  remoteStores: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...remoteStores }
  merged[ACCOUNTING_STORE_KEY] = localStores[ACCOUNTING_STORE_KEY] ?? null
  merged[CASH_STORE_KEY] = localStores[CASH_STORE_KEY] ?? null
  merged[DELIVERY_STORE_KEY] = localStores[DELIVERY_STORE_KEY] ?? null
  merged[INVOICES_STORE_KEY] = localStores[INVOICES_STORE_KEY] ?? null
  for (const key of [HR_STORE_KEY, QUALITY_STORE_KEY, OFFERS_STORE_KEY, ...INVENTORY_STORE_KEYS]) {
    merged[key] = remoteStores[key] ?? null
  }
  return merged
}

/**
 * SQL إعداد الصلاحيات — يُشغَّل مرة واحدة في Supabase SQL Editor بعد نجاح
 * اختبار تسجيل دخول المالك، مع استبدال «ضع-بريد-المالك-هنا» ببريد المالك.
 * إضافي/تقييدي فقط: لا يحذف جدول البيانات ولا أي بيانات سحابية.
 */
export const FARS_ACCESS_SQL = `-- إعداد صلاحيات داشبورد شاورما بسيط (مالك + محاسب)
-- استبدل «ضع-بريد-المالك-هنا» ببريد تسجيل دخول المالك قبل التشغيل.
-- شغّله فقط بعد نجاح اختبار تسجيل الدخول. لا يحذف أي بيانات.

create table if not exists public.fars_dashboard (
  id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.fars_access (
  email text primary key check (email = lower(email)),
  role text not null check (role in ('owner', 'accountant')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.fars_dashboard enable row level security;
alter table public.fars_access enable row level security;

-- دالة دور المستخدم الحالي (تتجنب تكرار سياسات RLS على الجدول نفسه)
create or replace function public.fars_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.fars_access
  where email = lower(coalesce(auth.jwt() ->> 'email', ''))
    and active
  limit 1
$$;

revoke all on function public.fars_current_role() from public;
grant execute on function public.fars_current_role() to authenticated;

-- بذرة المالك
insert into public.fars_access (email, role, active)
values (lower('ضع-بريد-المالك-هنا'), 'owner', true)
on conflict (email) do update
  set role = 'owner', active = true, updated_at = now();

-- سياسات جدول الصلاحيات: المستخدم يقرأ صفه، والمالك وحده يدير الصفوف
drop policy if exists "fars_access_read" on public.fars_access;
create policy "fars_access_read"
  on public.fars_access for select
  to authenticated
  using (
    email = lower(coalesce(auth.jwt() ->> 'email', ''))
    or public.fars_current_role() = 'owner'
  );

drop policy if exists "fars_access_owner_insert" on public.fars_access;
create policy "fars_access_owner_insert"
  on public.fars_access for insert
  to authenticated
  with check (public.fars_current_role() = 'owner');

drop policy if exists "fars_access_owner_update" on public.fars_access;
create policy "fars_access_owner_update"
  on public.fars_access for update
  to authenticated
  using (public.fars_current_role() = 'owner')
  with check (public.fars_current_role() = 'owner');

drop policy if exists "fars_access_owner_delete" on public.fars_access;
create policy "fars_access_owner_delete"
  on public.fars_access for delete
  to authenticated
  using (public.fars_current_role() = 'owner');

-- سياسات بيانات الداشبورد: المفعّلون في fars_access فقط (مالك أو محاسب)
drop policy if exists "fars_dashboard_anon_read" on public.fars_dashboard;
drop policy if exists "fars_dashboard_anon_insert" on public.fars_dashboard;
drop policy if exists "fars_dashboard_anon_update" on public.fars_dashboard;
drop policy if exists "fars_dashboard_owner_read" on public.fars_dashboard;
drop policy if exists "fars_dashboard_owner_insert" on public.fars_dashboard;
drop policy if exists "fars_dashboard_owner_update" on public.fars_dashboard;

drop policy if exists "fars_dashboard_access_read" on public.fars_dashboard;
create policy "fars_dashboard_access_read"
  on public.fars_dashboard for select
  to authenticated
  using (id = 'fars' and public.fars_current_role() is not null);

drop policy if exists "fars_dashboard_access_insert" on public.fars_dashboard;
create policy "fars_dashboard_access_insert"
  on public.fars_dashboard for insert
  to authenticated
  with check (id = 'fars' and public.fars_current_role() is not null);

drop policy if exists "fars_dashboard_access_update" on public.fars_dashboard;
create policy "fars_dashboard_access_update"
  on public.fars_dashboard for update
  to authenticated
  using (id = 'fars' and public.fars_current_role() is not null)
  with check (id = 'fars' and public.fars_current_role() is not null);
`
