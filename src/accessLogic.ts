export type FarsRole = 'owner' | 'accountant' | 'cashier'
export type FarsBranch = 'all' | 'wasita' | 'beirut'
export type FarsPage =
  | 'accounting' | 'cash' | 'inventory' | 'hr' | 'quality'
  | 'delivery' | 'invoices' | 'reports' | 'offers'

export type FarsAccess = {
  email: string
  role: FarsRole
  branch: FarsBranch
  pages: FarsPage[]
  displayName: string
  active: boolean
}

export const FARS_PAGES: Array<{ id: FarsPage; label: string; href: string }> = [
  { id: 'accounting', label: 'المحاسبة', href: './' },
  { id: 'cash', label: 'الكاش', href: './cash.html' },
  { id: 'invoices', label: 'الفواتير', href: './invoices.html' },
  { id: 'delivery', label: 'تطبيقات التوصيل', href: './delivery.html' },
  { id: 'reports', label: 'التقارير', href: './reports.html' },
  { id: 'offers', label: 'العروض والأكواد', href: './offers.html' },
  { id: 'inventory', label: 'المخزون', href: './inventory.html' },
  { id: 'hr', label: 'الموارد البشرية', href: './hr.html' },
  { id: 'quality', label: 'الجودة والصيانة', href: './quality.html' },
]
export const ALL_PAGES = FARS_PAGES.map((p) => p.id)
export const pageLabel = (page: FarsPage) => FARS_PAGES.find((p) => p.id === page)?.label ?? page
export const roleLabel = (role: FarsRole) =>
  role === 'owner' ? 'المالك' : role === 'accountant' ? 'محاسب' : 'كاشير'
export const branchLabel = (branch: FarsBranch) =>
  branch === 'all' ? 'الكل (أي فرع)' : branch === 'wasita' ? 'الوسيطاء' : 'بيروت (الخزامى)'

export function defaultPages(role: FarsRole): FarsPage[] {
  if (role === 'owner') return [...ALL_PAGES]
  if (role === 'cashier') return ['offers']
  return ['accounting', 'cash', 'delivery', 'invoices', 'reports']
}

export function normalizePages(role: FarsRole, pages: unknown): FarsPage[] {
  if (role === 'owner') return [...ALL_PAGES]
  if (!Array.isArray(pages) || pages.length === 0) return defaultPages(role)
  const clean = pages.filter((p): p is FarsPage => ALL_PAGES.includes(p as FarsPage))
  return clean.length ? [...new Set(clean)] : defaultPages(role)
}
export function normalizeBranch(value: unknown): FarsBranch {
  return value === 'wasita' || value === 'beirut' ? value : 'all'
}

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
export const ALL_STORE_KEYS: string[] = [
  ACCOUNTING_STORE_KEY, CASH_STORE_KEY, DELIVERY_STORE_KEY, INVOICES_STORE_KEY,
  OFFERS_STORE_KEY, HR_STORE_KEY, QUALITY_STORE_KEY, ...INVENTORY_STORE_KEYS,
]

const PAGE_STORES: Record<FarsPage, string[]> = {
  accounting: [ACCOUNTING_STORE_KEY],
  cash: [CASH_STORE_KEY],
  inventory: [...INVENTORY_STORE_KEYS],
  hr: [HR_STORE_KEY],
  quality: [QUALITY_STORE_KEY],
  delivery: [DELIVERY_STORE_KEY],
  invoices: [INVOICES_STORE_KEY],
  // التقارير تُبنى من المحاسبة والفواتير، فمنحها يعني الوصول لبياناتهما
  reports: [ACCOUNTING_STORE_KEY, INVOICES_STORE_KEY],
  offers: [OFFERS_STORE_KEY],
}

export function canAccessPage(access: Pick<FarsAccess, 'role' | 'pages'>, page: FarsPage): boolean {
  return access.role === 'owner' || access.pages.includes(page)
}

/**
 * Stores التي يحق للحساب تنزيلها/دفعها. الكاشير لا ينزّل مخزن العروض كاملًا
 * (فيه كل الأكواد والمعلنين)؛ يستبدل الكود عبر RPC يعيد كودًا واحدًا فقط.
 */
export function allowedStoreKeys(access: Pick<FarsAccess, 'role' | 'pages'>): string[] {
  if (access.role === 'owner') return [...ALL_STORE_KEYS]
  const keys = new Set<string>()
  for (const page of access.pages) {
    if (access.role === 'cashier' && page === 'offers') continue
    for (const key of PAGE_STORES[page]) keys.add(key)
  }
  return [...keys]
}

/** توافق قديم: دمج دفع المحاسب في الصف الموحّد قبل تشغيل SQL الفصل. */
export function mergeAccountantStores(
  localStores: Record<string, unknown>,
  remoteStores: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...remoteStores }
  for (const key of [ACCOUNTING_STORE_KEY, CASH_STORE_KEY, DELIVERY_STORE_KEY, INVOICES_STORE_KEY]) {
    merged[key] = localStores[key] ?? null
  }
  for (const key of [HR_STORE_KEY, QUALITY_STORE_KEY, OFFERS_STORE_KEY, ...INVENTORY_STORE_KEYS]) {
    merged[key] = remoteStores[key] ?? null
  }
  return merged
}

/**
 * SQL إدارة الحسابات وفصل البيانات — يُشغَّل مرة واحدة في Supabase SQL Editor.
 * - يضيف دور الكاشير والفرع والصفحات المسموحة واسم العرض.
 * - يفصل كل store في صف مستقل (fars_stores) بسياسات RLS حسب الصفحات،
 *   وينسخ البيانات الحالية من الصف الموحّد دون حذفها.
 * - الصف الموحّد القديم يصبح للمالك فقط، فلا يقرأ المحاسب/الكاشير كل البيانات.
 * - الكاشير يستبدل الأكواد عبر RPC فقط (كود واحد، فرعه فقط).
 * استبدل «ضع-بريد-المالك-هنا» ببريد المالك إن كان الإعداد جديدًا.
 */
export const FARS_ACCESS_SQL = `-- إدارة حسابات وصلاحيات داشبورد شاورما بسيط (مالك + محاسب + كاشير)
-- شغّله مرة واحدة في Supabase ← SQL Editor. لا يحذف أي بيانات.

create table if not exists public.fars_dashboard (
  id text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.fars_access (
  email text primary key check (email = lower(email)),
  role text not null default 'cashier',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.fars_access add column if not exists display_name text not null default '';
alter table public.fars_access add column if not exists branch text not null default 'all';
alter table public.fars_access add column if not exists pages text[];

-- تحديث قيود الدور/الفرع
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.fars_access'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop execute format('alter table public.fars_access drop constraint %I', c.conname); end loop;
  if not exists (select 1 from pg_constraint where conname = 'fars_access_role_check') then
    alter table public.fars_access add constraint fars_access_role_check
      check (role in ('owner','accountant','cashier'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fars_access_branch_check') then
    alter table public.fars_access add constraint fars_access_branch_check
      check (branch in ('all','wasita','beirut'));
  end if;
end $$;

update public.fars_access set branch = 'all' where branch is null or branch not in ('all','wasita','beirut');
update public.fars_access set pages = case role
  when 'accountant' then array['accounting','cash','delivery','invoices','reports']
  when 'cashier' then array['offers']
  else array['accounting','cash','inventory','hr','quality','delivery','invoices','reports','offers'] end
where pages is null or cardinality(pages) = 0;

insert into public.fars_access (email, role, active, branch, pages)
values (lower('ضع-بريد-المالك-هنا'), 'owner', true, 'all',
  array['accounting','cash','inventory','hr','quality','delivery','invoices','reports','offers'])
on conflict (email) do update set role = 'owner', active = true, branch = 'all', updated_at = now();

-- فصل البيانات: صف لكل store
create table if not exists public.fars_stores (
  store_key text primary key,
  payload jsonb,
  updated_at timestamptz not null default now()
);
insert into public.fars_stores (store_key, payload, updated_at)
select kv.key, kv.value, d.updated_at
from public.fars_dashboard d
cross join lateral jsonb_each(coalesce(d.payload -> 'stores', '{}'::jsonb)) kv
where d.id = 'fars'
on conflict (store_key) do nothing;

alter table public.fars_dashboard enable row level security;
alter table public.fars_access enable row level security;
alter table public.fars_stores enable row level security;

create or replace function public.fars_current_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.fars_access
  where email = lower(coalesce(auth.jwt() ->> 'email','')) and active limit 1
$$;
create or replace function public.fars_current_branch() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(branch,'all') from public.fars_access
  where email = lower(coalesce(auth.jwt() ->> 'email','')) and active limit 1
$$;
create or replace function public.fars_current_pages() returns text[]
language sql stable security definer set search_path = public as $$
  select case
    when role = 'owner' then array['accounting','cash','inventory','hr','quality','delivery','invoices','reports','offers']
    when pages is not null and cardinality(pages) > 0 then pages
    when role = 'cashier' then array['offers']
    else array['accounting','cash','delivery','invoices','reports'] end
  from public.fars_access
  where email = lower(coalesce(auth.jwt() ->> 'email','')) and active limit 1
$$;
create or replace function public.fars_can_page(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p = any(public.fars_current_pages()), false)
$$;
create or replace function public.fars_can_store(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.fars_current_role() = 'owner' then true
    when public.fars_current_role() is null then false
    -- الكاشير لا يقرأ مخزن العروض كاملًا؛ الاستبدال عبر RPC فقط
    when k = 'shawarma-offers-v1' then public.fars_current_role() <> 'cashier' and public.fars_can_page('offers')
    when k = 'shawarma-accounting-aug-2026-v1' then public.fars_can_page('accounting') or public.fars_can_page('reports')
    when k = 'daily-cash-ledger-aug-2026-v1' then public.fars_can_page('cash')
    when k = 'shawarma-hr-employees-v1' then public.fars_can_page('hr')
    when k = 'shawarma-quality-v1' then public.fars_can_page('quality')
    when k = 'shawarma-delivery-v1' then public.fars_can_page('delivery')
    when k = 'shawarma-invoices-v1' then public.fars_can_page('invoices') or public.fars_can_page('reports')
    when k like 'shawarma-inventory-%' then public.fars_can_page('inventory')
    else false end
$$;
revoke all on function public.fars_current_role(), public.fars_current_branch(),
  public.fars_current_pages(), public.fars_can_page(text), public.fars_can_store(text) from public;
grant execute on function public.fars_current_role(), public.fars_current_branch(),
  public.fars_current_pages(), public.fars_can_page(text), public.fars_can_store(text) to authenticated;

-- جدول الصلاحيات: المستخدم يقرأ صفه، والمالك وحده يدير الحسابات
drop policy if exists "fars_access_read" on public.fars_access;
create policy "fars_access_read" on public.fars_access for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email','')) or public.fars_current_role() = 'owner');
drop policy if exists "fars_access_owner_insert" on public.fars_access;
create policy "fars_access_owner_insert" on public.fars_access for insert to authenticated
  with check (public.fars_current_role() = 'owner');
drop policy if exists "fars_access_owner_update" on public.fars_access;
create policy "fars_access_owner_update" on public.fars_access for update to authenticated
  using (public.fars_current_role() = 'owner') with check (public.fars_current_role() = 'owner');
drop policy if exists "fars_access_owner_delete" on public.fars_access;
create policy "fars_access_owner_delete" on public.fars_access for delete to authenticated
  using (public.fars_current_role() = 'owner');

-- الصف الموحّد القديم: للمالك فقط (نسخة احتياطية/توافق)
drop policy if exists "fars_dashboard_anon_read" on public.fars_dashboard;
drop policy if exists "fars_dashboard_anon_insert" on public.fars_dashboard;
drop policy if exists "fars_dashboard_anon_update" on public.fars_dashboard;
drop policy if exists "fars_dashboard_access_read" on public.fars_dashboard;
drop policy if exists "fars_dashboard_access_insert" on public.fars_dashboard;
drop policy if exists "fars_dashboard_access_update" on public.fars_dashboard;
drop policy if exists "fars_dashboard_owner_read" on public.fars_dashboard;
create policy "fars_dashboard_owner_read" on public.fars_dashboard for select to authenticated
  using (id = 'fars' and public.fars_current_role() = 'owner');
drop policy if exists "fars_dashboard_owner_insert" on public.fars_dashboard;
create policy "fars_dashboard_owner_insert" on public.fars_dashboard for insert to authenticated
  with check (id = 'fars' and public.fars_current_role() = 'owner');
drop policy if exists "fars_dashboard_owner_update" on public.fars_dashboard;
create policy "fars_dashboard_owner_update" on public.fars_dashboard for update to authenticated
  using (id = 'fars' and public.fars_current_role() = 'owner')
  with check (id = 'fars' and public.fars_current_role() = 'owner');

-- البيانات المفصولة حسب الصفحات المسموحة
drop policy if exists "fars_stores_read" on public.fars_stores;
create policy "fars_stores_read" on public.fars_stores for select to authenticated
  using (public.fars_can_store(store_key));
drop policy if exists "fars_stores_insert" on public.fars_stores;
create policy "fars_stores_insert" on public.fars_stores for insert to authenticated
  with check (public.fars_can_store(store_key));
drop policy if exists "fars_stores_update" on public.fars_stores;
create policy "fars_stores_update" on public.fars_stores for update to authenticated
  using (public.fars_can_store(store_key)) with check (public.fars_can_store(store_key));

-- ملفات الفواتير: لمن له صفحة الفواتير فقط
drop policy if exists "fars_invoices_read" on storage.objects;
create policy "fars_invoices_read" on storage.objects for select to authenticated
  using (bucket_id = 'fars-invoices' and public.fars_can_page('invoices'));
drop policy if exists "fars_invoices_insert" on storage.objects;
create policy "fars_invoices_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'fars-invoices' and public.fars_can_page('invoices'));
drop policy if exists "fars_invoices_update" on storage.objects;
create policy "fars_invoices_update" on storage.objects for update to authenticated
  using (bucket_id = 'fars-invoices' and public.fars_can_page('invoices'))
  with check (bucket_id = 'fars-invoices' and public.fars_can_page('invoices'));
drop policy if exists "fars_invoices_delete" on storage.objects;
create policy "fars_invoices_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'fars-invoices' and public.fars_can_page('invoices'));

-- بحث/استبدال كود للكاشير: يعيد كودًا واحدًا فقط ويلتزم بفرع الحساب
create or replace function public.fars_offer_action(p_code text, p_branch text, p_redeem boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.fars_current_role();
  v_branch text := public.fars_current_branch();
  v_payload jsonb; v_code jsonb; v_offer jsonb; v_status text; v_used_at text; v_used_branch text;
begin
  if v_role is null or not public.fars_can_page('offers') then
    return jsonb_build_object('status','forbidden');
  end if;
  if p_branch not in ('wasita','beirut') then return jsonb_build_object('status','bad_branch'); end if;
  if v_branch <> 'all' and v_branch <> p_branch then
    return jsonb_build_object('status','wrong_cashier_branch','cashierBranch',v_branch);
  end if;
  if p_redeem then
    select payload into v_payload from public.fars_stores
      where store_key = 'shawarma-offers-v1' for update;
  else
    select payload into v_payload from public.fars_stores
      where store_key = 'shawarma-offers-v1';
  end if;
  if v_payload is null then return jsonb_build_object('status','not_found'); end if;
  select c into v_code from jsonb_array_elements(coalesce(v_payload->'codes','[]'::jsonb)) c
    where upper(c->>'code') = upper(trim(p_code)) limit 1;
  if v_code is null then return jsonb_build_object('status','not_found'); end if;
  select o into v_offer from jsonb_array_elements(coalesce(v_payload->'offers','[]'::jsonb)) o
    where o->>'id' = v_code->>'offerId' limit 1;
  if v_offer is null then return jsonb_build_object('status','not_found'); end if;
  v_used_at := coalesce(v_code->>'usedAt',''); v_used_branch := coalesce(v_code->>'usedBranch','');
  if v_used_at <> '' then v_status := 'used';
  elsif coalesce(nullif(v_offer->>'active','')::boolean, true) = false then v_status := 'inactive';
  elsif coalesce(v_offer->>'expires','') <> ''
    and (v_offer->>'expires') < ((now() at time zone 'Asia/Riyadh')::date)::text then v_status := 'expired';
  elsif coalesce(v_offer->>'branch','all') <> 'all' and (v_offer->>'branch') <> p_branch then v_status := 'wrong_branch';
  elsif p_redeem then
    v_used_at := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
    v_used_branch := p_branch; v_status := 'redeemed';
    update public.fars_stores set
      payload = jsonb_set(v_payload, '{codes}', (
        select coalesce(jsonb_agg(case when c->>'id' = v_code->>'id'
          then c || jsonb_build_object('usedAt', v_used_at, 'usedBranch', v_used_branch) else c end), '[]'::jsonb)
        from jsonb_array_elements(coalesce(v_payload->'codes','[]'::jsonb)) c)),
      updated_at = now()
    where store_key = 'shawarma-offers-v1';
  else v_status := 'available'; end if;
  return jsonb_build_object(
    'status', v_status, 'code', v_code->>'code',
    'title', coalesce(v_offer->>'title',''), 'description', coalesce(v_offer->>'description',''),
    'itemName', coalesce(v_offer->>'itemName',''), 'itemPrice', coalesce(v_offer->>'itemPrice',''),
    'benefitType', coalesce(v_offer->>'benefitType','general'),
    'discountValue', coalesce(nullif(v_offer->>'discountValue','')::numeric, 0),
    'discountUnit', coalesce(v_offer->>'discountUnit','percent'),
    'advertiser', coalesce(v_offer->>'advertiser',''), 'campaign', coalesce(v_offer->>'campaign',''),
    'branch', coalesce(v_offer->>'branch','all'), 'expires', coalesce(v_offer->>'expires',''),
    'usedAt', v_used_at, 'usedBranch', v_used_branch);
end $$;
revoke all on function public.fars_offer_action(text,text,boolean) from public;
grant execute on function public.fars_offer_action(text,text,boolean) to authenticated;
`
