import { useMemo, useState } from 'react'
import { BackupBar } from '../BackupBar'
import { loadStore, saveStore } from './storage'
import { commissionFromRate, diff, entryStatus, isLateTransfer, netDue, STATUS_LABEL, totals, type EntryStatus } from './logic'
import {
  BRANCHES, DELIVERY_APPS, appLabel, branchLabel, newId, todayIso,
  type BranchId, type DeliveryAppId, type DeliveryEntry, type DeliveryStore,
} from './types'

const fmt = (n: number) => n.toLocaleString('ar-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function emptyEntry(app: DeliveryAppId, branch: BranchId): DeliveryEntry {
  const today = todayIso()
  return {
    id: newId(), app, branch, dateFrom: today, dateTo: today,
    sales: 0, orders: 0, commission: 0, deliveryFees: 0, discounts: 0,
    refunds: 0, received: 0, receivedDate: '', notes: '',
  }
}

export default function App() {
  const [store, setStore] = useState<DeliveryStore>(() => loadStore())
  const [appFilter, setAppFilter] = useState<'all' | DeliveryAppId>('all')
  const [branchFilter, setBranchFilter] = useState<'all' | BranchId>('all')
  const [monthFilter, setMonthFilter] = useState(() => todayIso().slice(0, 7))
  const [statusFilter, setStatusFilter] = useState<'all' | EntryStatus>('all')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<DeliveryEntry | null>(null)
  const [commissionManual, setCommissionManual] = useState(false)

  function update(next: DeliveryStore) {
    setStore(next)
    saveStore(next)
  }

  const q = search.trim()
  const entries = useMemo(
    () => store.entries
      .filter((e) =>
        (appFilter === 'all' || e.app === appFilter) &&
        (branchFilter === 'all' || e.branch === branchFilter) &&
        (!monthFilter || e.dateFrom.slice(0, 7) === monthFilter || e.dateTo.slice(0, 7) === monthFilter) &&
        (statusFilter === 'all' || entryStatus(e) === statusFilter) &&
        (!q || [appLabel(e.app), branchLabel(e.branch), e.notes, e.dateFrom, e.dateTo].some((f) => f.includes(q))),
      )
      .sort((a, b) => b.dateFrom.localeCompare(a.dateFrom)),
    [store, appFilter, branchFilter, monthFilter, statusFilter, q],
  )

  const monthEntries = useMemo(
    () => store.entries.filter((e) => !monthFilter || e.dateFrom.slice(0, 7) === monthFilter || e.dateTo.slice(0, 7) === monthFilter),
    [store, monthFilter],
  )
  const monthTotals = totals(monthEntries)
  const today = todayIso()
  const diffEntries = monthEntries.filter((e) => entryStatus(e) === 'diff')
  const lateEntries = store.entries.filter((e) => isLateTransfer(e, today))

  function openForm(entry: DeliveryEntry, manual: boolean) {
    setForm(entry)
    setCommissionManual(manual)
  }
  function patchForm(patch: Partial<DeliveryEntry>) {
    setForm((f) => {
      if (!f) return f
      const next = { ...f, ...patch }
      // عمولة تلقائية من النسبة الافتراضية ما لم تُعدَّل يدويًا
      if (!commissionManual && (patch.sales !== undefined || patch.app !== undefined)) {
        next.commission = commissionFromRate(next.sales, store.commissionRates[next.app] ?? 0)
      }
      return next
    })
  }
  function saveEntry() {
    if (!form) return
    const exists = store.entries.some((e) => e.id === form.id)
    update({ ...store, entries: exists ? store.entries.map((e) => (e.id === form.id ? form : e)) : [...store.entries, form] })
    setForm(null)
  }
  function deleteEntry(e: DeliveryEntry) {
    if (window.confirm(`حذف تسجيل ${appLabel(e.app)} — ${branchLabel(e.branch)} (${e.dateFrom})؟ لا يمكن التراجع.`)) {
      update({ ...store, entries: store.entries.filter((x) => x.id !== e.id) })
    }
  }
  function setRate(app: DeliveryAppId, rate: number) {
    update({ ...store, commissionRates: { ...store.commissionRates, [app]: rate } })
  }

  const numField = (label: string, value: number, onChange: (n: number) => void) => (
    <label>{label}
      <input type="number" step="0.01" min="0" value={value || ''} placeholder="0"
        onChange={(ev) => onChange(Number(ev.target.value) || 0)} />
    </label>
  )

  return (
    <div className="q-app">
      <header className="q-top">
        <div>
          <h1>تطبيقات التوصيل — شاورما بسيط</h1>
          <p>تسجيل وتدقيق يدوي لكيتا وهنقرستيشن وجاهز لكل فرع، جاهز للربط لاحقًا</p>
        </div>
        <nav className="q-nav" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a>
          <a href="./cash.html">الكاش</a>
          <a href="./invoices.html">الفواتير</a>
          <a className="current" href="./delivery.html">تطبيقات التوصيل</a>
          <a href="./inventory.html">المخزون</a>
          <a href="./hr.html">الموارد البشرية</a>
          <a href="./quality.html">الجودة والصيانة</a>
          <a href="./offers.html">العروض والأكواد</a>
        </nav>
      </header>

      <BackupBar />

      <section className="q-kpis">
        <article><span>مبيعات الشهر</span><strong>{fmt(monthTotals.sales)}</strong><small>{monthTotals.orders} طلب · {monthTotals.count} تسجيل</small></article>
        <article><span>عمولات ورسوم وخصومات</span><strong>{fmt(monthTotals.commission + monthTotals.deliveryFees + monthTotals.discounts + monthTotals.refunds)}</strong>
          <small>عمولة {fmt(monthTotals.commission)} · توصيل {fmt(monthTotals.deliveryFees)}</small></article>
        <article><span>صافي مستحق الشهر</span><strong>{fmt(monthTotals.net)}</strong></article>
        <article><span>مستلم بنكيًا</span><strong>{fmt(monthTotals.received)}</strong></article>
        <article className={Math.abs(monthTotals.diff) >= 0.01 ? 'warn' : ''}><span>فرق الشهر (مستحق − مستلم)</span><strong>{fmt(monthTotals.diff)}</strong>
          {diffEntries.length > 0 && <small>{diffEntries.length} تسجيل بفرق غير صفري</small>}</article>
        <article className={lateEntries.length ? 'warn' : ''}><span>تحويلات متأخرة (+7 أيام)</span><strong>{lateEntries.length}</strong>
          {lateEntries.length > 0 && <small>{lateEntries.map((e) => `${appLabel(e.app)} ${branchLabel(e.branch)}`).join('، ')}</small>}</article>
      </section>

      <section className="q-section">
        <div className="q-head"><h2>ملخص الشهر لكل تطبيق ومقارنة الفروع</h2></div>
        <div className="d-table-wrap">
          <table className="d-table">
            <thead><tr><th>التطبيق / الفرع</th><th>المبيعات</th><th>الطلبات</th><th>العمولة</th><th>صافي مستحق</th><th>مستلم</th><th>الفرق</th></tr></thead>
            <tbody>
              {DELIVERY_APPS.map((a) => {
                const t = totals(monthEntries.filter((e) => e.app === a.id))
                return (
                  <tr key={a.id}><td>{a.label}</td><td>{fmt(t.sales)}</td><td>{t.orders}</td><td>{fmt(t.commission)}</td><td>{fmt(t.net)}</td><td>{fmt(t.received)}</td>
                    <td className={Math.abs(t.diff) >= 0.01 ? 'q-warn' : ''}>{fmt(t.diff)}</td></tr>
                )
              })}
              {BRANCHES.map((b) => {
                const t = totals(monthEntries.filter((e) => e.branch === b.id))
                return (
                  <tr key={b.id} className="d-branch-row"><td>{b.label}</td><td>{fmt(t.sales)}</td><td>{t.orders}</td><td>{fmt(t.commission)}</td><td>{fmt(t.net)}</td><td>{fmt(t.received)}</td>
                    <td className={Math.abs(t.diff) >= 0.01 ? 'q-warn' : ''}>{fmt(t.diff)}</td></tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="q-form inline d-rates">
          {DELIVERY_APPS.map((a) => (
            <label key={a.id}>عمولة {a.label} الافتراضية %
              <input type="number" step="0.01" min="0" value={store.commissionRates[a.id] || ''} placeholder="0"
                onChange={(ev) => setRate(a.id, Number(ev.target.value) || 0)} />
            </label>
          ))}
        </div>
      </section>

      <section className="q-filters">
        <div className="q-tabs" role="tablist" aria-label="التطبيق">
          <button type="button" className={appFilter === 'all' ? 'on' : ''} onClick={() => setAppFilter('all')}>كل التطبيقات</button>
          {DELIVERY_APPS.map((a) => (
            <button key={a.id} type="button" className={appFilter === a.id ? 'on' : ''} onClick={() => setAppFilter(a.id)}>{a.label}</button>
          ))}
        </div>
        <div className="q-tabs" role="tablist" aria-label="الفرع">
          <button type="button" className={branchFilter === 'all' ? 'on' : ''} onClick={() => setBranchFilter('all')}>كل الفروع</button>
          {BRANCHES.map((b) => (
            <button key={b.id} type="button" className={branchFilter === b.id ? 'on' : ''} onClick={() => setBranchFilter(b.id)}>{b.label}</button>
          ))}
        </div>
        <input type="month" value={monthFilter} onChange={(ev) => setMonthFilter(ev.target.value)} aria-label="الشهر" />
        <select value={statusFilter} onChange={(ev) => setStatusFilter(ev.target.value as typeof statusFilter)} aria-label="الحالة">
          <option value="all">كل الحالات</option>
          <option value="matched">متطابق</option>
          <option value="diff">فرق</option>
          <option value="waiting">بانتظار التحويل</option>
        </select>
        <input type="search" placeholder="بحث…" value={search} onChange={(ev) => setSearch(ev.target.value)} />
      </section>

      <section className="q-section">
        <div className="q-head">
          <h2>تسجيلات الفترة</h2>
          <button type="button" onClick={() => openForm(emptyEntry(appFilter === 'all' ? 'keeta' : appFilter, branchFilter === 'all' ? 'wasita' : branchFilter), false)}>
            + تسجيل جديد
          </button>
        </div>

        {form && (
          <form className="q-form" onSubmit={(ev) => { ev.preventDefault(); saveEntry() }}>
            <label>التطبيق
              <select value={form.app} onChange={(ev) => patchForm({ app: ev.target.value as DeliveryAppId })}>
                {DELIVERY_APPS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </select>
            </label>
            <label>الفرع
              <select value={form.branch} onChange={(ev) => patchForm({ branch: ev.target.value as BranchId })}>
                {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </label>
            <label>من تاريخ<input type="date" required value={form.dateFrom} onChange={(ev) => patchForm({ dateFrom: ev.target.value })} /></label>
            <label>إلى تاريخ<input type="date" required value={form.dateTo} onChange={(ev) => patchForm({ dateTo: ev.target.value })} /></label>
            {numField('إجمالي المبيعات', form.sales, (n) => patchForm({ sales: n }))}
            {numField('عدد الطلبات', form.orders, (n) => patchForm({ orders: Math.round(n) }))}
            <label>العمولة {commissionManual ? '(يدوية)' : `(تلقائية ${store.commissionRates[form.app] ?? 0}%)`}
              <input type="number" step="0.01" min="0" value={form.commission || ''} placeholder="0"
                onChange={(ev) => { setCommissionManual(true); patchForm({ commission: Number(ev.target.value) || 0 }) }} />
            </label>
            {numField('رسوم توصيل', form.deliveryFees, (n) => patchForm({ deliveryFees: n }))}
            {numField('خصومات / عروض', form.discounts, (n) => patchForm({ discounts: n }))}
            {numField('ملغاة / مستردة', form.refunds, (n) => patchForm({ refunds: n }))}
            {numField('تحويل بنكي مستلم', form.received, (n) => patchForm({ received: n }))}
            <label>تاريخ التحويل<input type="date" value={form.receivedDate} onChange={(ev) => patchForm({ receivedDate: ev.target.value })} /></label>
            <label className="wide">ملاحظات<input value={form.notes} onChange={(ev) => patchForm({ notes: ev.target.value })} /></label>
            <p className="wide d-preview">
              صافي مستحق: <strong>{fmt(netDue(form))}</strong> · الفرق: <strong className={Math.abs(diff(form)) >= 0.01 ? 'q-warn' : ''}>{fmt(diff(form))}</strong>
              {' '}· الحالة: {STATUS_LABEL[entryStatus(form)]}
            </p>
            <div className="q-actions wide">
              <button type="submit">حفظ</button>
              <button type="button" onClick={() => setForm(null)}>إلغاء</button>
            </div>
          </form>
        )}

        <div className="q-list">
          {entries.length === 0 && <p className="q-empty">لا تسجيلات مطابقة. أضف أول تسجيل من «+ تسجيل جديد».</p>}
          {entries.map((e) => {
            const st = entryStatus(e)
            return (
              <article key={e.id} className="q-card">
                <strong>{appLabel(e.app)} — {branchLabel(e.branch)}</strong>
                <span className={`q-badge ${st === 'matched' ? 'done' : st === 'diff' ? 'missing' : 'late'}`}>{STATUS_LABEL[st]}</span>
                {isLateTransfer(e, today) && <span className="q-badge missing">تحويل متأخر</span>}
                <p>
                  {e.dateFrom}{e.dateTo !== e.dateFrom ? ` إلى ${e.dateTo}` : ''} · مبيعات {fmt(e.sales)} ({e.orders} طلب)
                  · عمولة {fmt(e.commission)} · توصيل {fmt(e.deliveryFees)} · خصومات {fmt(e.discounts)} · مستردة {fmt(e.refunds)}
                </p>
                <p>
                  صافي مستحق <strong>{fmt(netDue(e))}</strong> · مستلم {fmt(e.received)}{e.receivedDate ? ` بتاريخ ${e.receivedDate}` : ''}
                  {' '}· الفرق <strong className={Math.abs(diff(e)) >= 0.01 ? 'q-warn' : ''}>{fmt(diff(e))}</strong>
                  {e.notes ? ` · ${e.notes}` : ''}
                </p>
                <div className="q-actions">
                  <button type="button" onClick={() => openForm({ ...e }, true)}>تعديل</button>
                  <button type="button" onClick={() => deleteEntry(e)}>حذف</button>
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}
