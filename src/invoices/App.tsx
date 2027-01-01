import { useMemo, useRef, useState } from 'react'
import { BackupBar } from '../BackupBar'
import { InvoiceViewer } from './Attach'
import { INVOICES_BUCKET_SQL, fileUrl, prepareFile, privateBucketAvailable, removeStoredFile, storeFile } from './files'
import { effectiveStatus, filterInvoices, formatBytes, missingFields, suppliersOf, toCsv, totals } from './logic'
import { loadStore, saveStore } from './storage'
import {
  BRANCHES, TAX_LABEL, branchLabel, newId, todayIso,
  type BranchId, type InvoiceRecord, type InvoiceStore, type TaxStatus,
} from './types'

const fmt = (n: number) => n.toLocaleString('ar-SA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function blank(): InvoiceRecord {
  const now = new Date().toISOString()
  return {
    id: newId(), supplier: '', branch: 'wasita', date: todayIso(), invoiceNo: '',
    amountExVat: 0, vat: 0, total: 0, category: '', categoryKey: '', entryKey: '', entryAmount: 0,
    taxStatus: 'incomplete', notes: '', fileName: '', mime: '', sizeBytes: 0, originalSizeBytes: 0,
    storage: 'none', storagePath: '', dataUrl: '', createdAt: now, updatedAt: now,
  }
}

export default function App() {
  const [store, setStore] = useState<InvoiceStore>(() => loadStore())
  const [supplier, setSupplier] = useState('all')
  const [month, setMonth] = useState(todayIso().slice(0, 7))
  const [branch, setBranch] = useState('all')
  const [status, setStatus] = useState('all')
  const [q, setQ] = useState('')
  const [form, setForm] = useState<InvoiceRecord | null>(null)
  const [view, setView] = useState<InvoiceRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [bucket, setBucket] = useState<boolean | null>(null)
  const [showSql, setShowSql] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const pendingFile = useRef<File | null>(null)
  const [importMsg, setImportMsg] = useState('')
  const importMeta = useRef<unknown[] | null>(null)
  const importFiles = useRef<File[]>([])

  type ImportRow = {
    seq: number; file: string; supplier?: string; branch?: string; date?: string
    invoiceNo?: string; amountExVat?: number; vat?: number; total?: number
    category?: string; taxStatus?: string; notes?: string
  }
  /** استيراد جماعي: ملف بيانات JSON + ملفات الفواتير، مطابقة باسم الملف أو رقم التسلسل، دون تكرار */
  async function runImport() {
    const rows = (importMeta.current ?? []) as ImportRow[]
    if (!rows.length) {
      setImportMsg('اختر ملف البيانات JSON أولًا.')
      return
    }
    setBusy(true)
    let added = 0; let skipped = 0; let unmatched = 0; let failed = 0; let updated = 0
    const next = [...store.invoices]
    const byName = new Map(importFiles.current.map((f) => [f.name, f]))
    const branchOf = (b?: string) => (b === 'beirut' || b === 'بيروت' ? 'beirut' as const : 'wasita' as const)
    for (const row of rows) {
      const id = `inv-import-${row.seq}-${(row.date ?? '').replace(/-/g, '')}`
      const existing = next.findIndex((i) => i.id === id)
      if (existing >= 0) {
        // تحديث بيانات سجل موجود دون لمس ملفه أو ربطه
        next[existing] = {
          ...next[existing], supplier: row.supplier ?? next[existing].supplier,
          branch: branchOf(row.branch), date: row.date ?? next[existing].date,
          invoiceNo: row.invoiceNo ?? next[existing].invoiceNo,
          amountExVat: Number(row.amountExVat) || 0, vat: Number(row.vat) || 0,
          total: Number(row.total) || 0, category: row.category ?? next[existing].category,
          taxStatus: row.taxStatus === 'valid' || row.taxStatus === 'invalid' ? row.taxStatus : 'incomplete',
          notes: row.notes ?? next[existing].notes, updatedAt: new Date().toISOString(),
        }
        updated++; continue
      }
      const file = byName.get(row.file)
        ?? importFiles.current.find((f) => f.name.includes(`-${row.seq}-`))
      if (!file) { unmatched++; continue }
      try {
        const prepared = await prepareFile(file)
        const stored = await storeFile(id, row.date ?? todayIso(), prepared, true)
        const now = new Date().toISOString()
        next.push({
          id, supplier: row.supplier ?? '', branch: branchOf(row.branch),
          date: row.date ?? todayIso(), invoiceNo: row.invoiceNo ?? '',
          amountExVat: Number(row.amountExVat) || 0, vat: Number(row.vat) || 0,
          total: Number(row.total) || 0, category: row.category ?? '', categoryKey: '',
          entryKey: '', entryAmount: 0,
          taxStatus: row.taxStatus === 'valid' || row.taxStatus === 'invalid' ? row.taxStatus : 'incomplete',
          notes: row.notes ?? '', fileName: file.name, originalSizeBytes: prepared.originalSizeBytes,
          ...stored, createdAt: now, updatedAt: now,
        })
        added++
        // حفظ تدريجي كل 5 سجلات حتى لا يضيع الكل عند امتلاء التخزين المحلي
        if (added % 5 === 0) { saveStore({ ...store, invoices: next }); setStore({ ...store, invoices: [...next] }) }
        setImportMsg(`جارٍ الاستيراد… أُضيف ${added} من ${rows.length}`)
      } catch (e) {
        failed++
        if (failed === 1) setImportMsg(`خطأ: ${e instanceof Error ? e.message : 'تعذر الاستيراد'}`)
      }
    }
    try { saveStore({ ...store, invoices: next }); setStore({ ...store, invoices: [...next] }) }
    catch { setImportMsg('امتلأ التخزين المحلي أثناء الحفظ؛ ما حُفظ تدريجيًا باقٍ، أعد الاستيراد بعد تفريغ مساحة.') ; setBusy(false); return }
    setImportMsg(`انتهى الاستيراد: أُضيف ${added}، حُدّث ${updated}، تُخطّي مكرر ${skipped}، بلا ملف مطابق ${unmatched}، فشل ${failed}.`)
    setBusy(false)
  }

  if (bucket === null) void privateBucketAvailable().then(setBucket)

  function update(next: InvoiceStore) {
    try { saveStore(next); setStore(next) }
    catch { window.alert('امتلأ التخزين المحلي. فعّل بكت fars-invoices الخاص في Supabase أو احذف فواتير قديمة بعد تنزيل ملف الشهر.') }
  }
  const filtered = useMemo(
    () => filterInvoices(store.invoices, { supplier, month, branch, status, q }),
    [store, supplier, month, branch, status, q],
  )
  const monthList = useMemo(
    () => store.invoices.filter((i) => !month || i.date.slice(0, 7) === month),
    [store, month],
  )
  const t = totals(filtered)
  const mt = totals(monthList)
  const allT = totals(store.invoices)

  async function saveForm() {
    if (!form) return
    setBusy(true)
    try {
      let rec = { ...form, updatedAt: new Date().toISOString() }
      if (pendingFile.current) {
        const prepared = await prepareFile(pendingFile.current)
        const stored = await storeFile(rec.id, rec.date, prepared)
        if (rec.storagePath && rec.storagePath !== stored.storagePath) await removeStoredFile(rec)
        rec = { ...rec, ...stored, fileName: pendingFile.current.name, originalSizeBytes: prepared.originalSizeBytes }
        pendingFile.current = null
      }
      const exists = store.invoices.some((i) => i.id === rec.id)
      update({ ...store, invoices: exists ? store.invoices.map((i) => (i.id === rec.id ? rec : i)) : [...store.invoices, rec] })
      setForm(null)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'تعذر حفظ الفاتورة')
    } finally { setBusy(false) }
  }
  async function remove(inv: InvoiceRecord) {
    if (!window.confirm(`حذف فاتورة «${inv.supplier || inv.fileName || inv.id}» نهائيًا؟`)) return
    await removeStoredFile(inv)
    update({ ...store, invoices: store.invoices.filter((i) => i.id !== inv.id) })
  }
  function download(name: string, blob: Blob) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
  function exportCsv() {
    download(`فواتير-${month || 'الكل'}.csv`, new Blob([toCsv(filtered)], { type: 'text/csv;charset=utf-8' }))
  }
  async function monthPack() {
    // ملف الشهر: كشف CSV + تنزيل كل فاتورة ملفًا مستقلًا باسم المورد والتاريخ
    download(`كشف-فواتير-${month}.csv`, new Blob([toCsv(monthList)], { type: 'text/csv;charset=utf-8' }))
    for (const inv of monthList) {
      try {
        const url = await fileUrl(inv)
        const a = document.createElement('a')
        a.href = url
        a.download = `${inv.date}-${inv.supplier || 'مورد-غير-محدد'}-${inv.invoiceNo || inv.id}.${inv.mime === 'application/pdf' ? 'pdf' : 'jpg'}`
        a.click()
        await new Promise((r) => setTimeout(r, 350))
      } catch { /* فاتورة بلا ملف تظهر ناقصة في الكشف */ }
    }
  }
  const num = (label: string, value: number, onChange: (n: number) => void) => (
    <label>{label}<input type="number" step="0.01" min="0" value={value || ''} placeholder="0"
      onChange={(e) => onChange(Number(e.target.value) || 0)} /></label>
  )

  return (
    <div className="q-app">
      <header className="q-top">
        <div>
          <h1>الفواتير — شاورما بسيط</h1>
          <p>أرشيف فواتير الموردين مربوط بقيود المشتريات، جاهز للإقرار الضريبي. الناقص يُعلَّم ولا يُخمَّن.</p>
        </div>
        <nav className="q-nav" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a><a href="./cash.html">الكاش</a>
          <a className="current" href="./invoices.html">الفواتير</a>
          <a href="./delivery.html">تطبيقات التوصيل</a>
          <a href="./inventory.html">المخزون</a><a href="./hr.html">الموارد البشرية</a>
          <a href="./quality.html">الجودة والصيانة</a>
          <a href="./offers.html">العروض والأكواد</a>
        </nav>
      </header>
      <BackupBar />

      <section className="q-kpis">
        <article><span>فواتير الشهر</span><strong>{mt.count}</strong><small>إجمالي {fmt(mt.total)} ريال</small></article>
        <article><span>ضريبة مدخلة صالحة</span><strong>{fmt(mt.inputVat)}</strong><small>من فواتير صالحة فقط</small></article>
        <article className={mt.incomplete ? 'warn' : ''}><span>ناقصة</span><strong>{mt.incomplete}</strong><small>غير صالحة: {mt.invalid}</small></article>
        <article><span>حجم الملفات المضغوطة</span><strong>{formatBytes(allT.inlineBytes)}</strong>
          <small>{bucket ? 'الملفات الجديدة في تخزين Supabase الخاص' : 'داخل store مستقل مضغوط — فعّل بكت Supabase الخاص لتخفيف المزامنة'}</small></article>
      </section>
      {!bucket && (
        <section className="q-section">
          <p className="q-warn">تنبيه حجم: الصور تُضغط قبل الحفظ (هدف 200–400 كيلوبايت)، لكنها حاليًا داخل store مستقل يزامن مع الداشبورد. لتخزينها ملفاتٍ خاصة خارج المزامنة، شغّل SQL التالي مرة واحدة في Supabase.</p>
          <div className="q-actions">
            <button type="button" onClick={() => setShowSql(!showSql)}>{showSql ? 'إخفاء SQL' : 'عرض SQL تفعيل التخزين الخاص'}</button>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(INVOICES_BUCKET_SQL)}>نسخ SQL</button>
          </div>
          {showSql && <pre className="inv-sql">{INVOICES_BUCKET_SQL}</pre>}
        </section>
      )}

      <section className="q-section">
        <div className="q-head"><h2>أرشيف الفواتير</h2>
          <div className="q-actions">
            <button type="button" onClick={() => { pendingFile.current = null; setForm(blank()) }}>إضافة فاتورة</button>
            <button type="button" onClick={exportCsv}>تصدير كشف CSV</button>
            <button type="button" onClick={() => void monthPack()}>تجهيز ملف الشهر</button>
          </div>
        </div>
        <div className="q-filters">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="الشهر" />
          <select value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="المورد">
            <option value="all">كل الموردين</option>
            {suppliersOf(store.invoices).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="الفرع">
            <option value="all">الفرعان</option>
            {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="الحالة">
            <option value="all">كل الحالات</option>
            {(Object.keys(TAX_LABEL) as TaxStatus[]).map((s) => <option key={s} value={s}>{TAX_LABEL[s]}</option>)}
          </select>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث: مورد، رقم فاتورة، تصنيف…" />
        </div>
        <p>المعروض: {t.count} فاتورة · إجمالي {fmt(t.total)} · قبل الضريبة {fmt(t.exVat)} · ضريبة {fmt(t.vat)} · مدخلة صالحة {fmt(t.inputVat)}</p>
        <div className="q-form">
          <label>استيراد جماعي — ملف البيانات JSON
            <input type="file" accept="application/json,.json" aria-label="ملف بيانات الاستيراد"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                if (!f) return
                try {
                  const parsed = JSON.parse(await f.text()) as unknown
                  importMeta.current = Array.isArray(parsed) ? parsed : []
                  setImportMsg(`بيانات جاهزة: ${importMeta.current.length} سجلًا. اختر ملفات الفواتير ثم ابدأ الاستيراد.`)
                } catch { setImportMsg('تعذر قراءة ملف البيانات JSON.') }
              }} />
          </label>
          <label>استيراد جماعي — ملفات الفواتير (صور/PDF)
            <input type="file" multiple accept="image/*,application/pdf" aria-label="ملفات فواتير الاستيراد"
              onChange={(e) => {
                importFiles.current = [...(e.target.files ?? [])]
                setImportMsg(`ملفات مختارة: ${importFiles.current.length}.`)
              }} />
          </label>
          <div className="q-actions wide">
            <button type="button" disabled={busy} onClick={() => void runImport()}>{busy ? 'جارٍ الاستيراد…' : 'بدء الاستيراد الجماعي'}</button>
            {importMsg && <span role="status">{importMsg}</span>}
          </div>
        </div>

        {form && (
          <div className="q-form">
            <label>المورد/الجهة<input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="مثال: شركة البيت الأبيض" /></label>
            <label>الفرع<select value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value as BranchId })}>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label>التاريخ<input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
            <label>رقم الفاتورة<input value={form.invoiceNo} onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })} /></label>
            {num('المبلغ قبل الضريبة', form.amountExVat, (n) => setForm({ ...form, amountExVat: n }))}
            {num('الضريبة', form.vat, (n) => setForm({ ...form, vat: n }))}
            {num('الإجمالي', form.total, (n) => setForm({ ...form, total: n }))}
            <label>التصنيف<input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="مثال: الأكل | الدجاج" /></label>
            <label>الحالة الضريبية<select value={form.taxStatus} onChange={(e) => setForm({ ...form, taxStatus: e.target.value as TaxStatus })}>
              {(Object.keys(TAX_LABEL) as TaxStatus[]).map((s) => <option key={s} value={s}>{TAX_LABEL[s]}</option>)}</select></label>
            <label>ملف الفاتورة (صورة تُضغط تلقائيًا أو PDF)
              <input ref={fileRef} type="file" accept="image/*,application/pdf"
                onChange={(e) => { pendingFile.current = e.target.files?.[0] ?? null }} />
              {form.fileName && <small>الحالي: {form.fileName} · {formatBytes(form.sizeBytes)}</small>}
            </label>
            <label className="wide">ملاحظات<textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            {form.entryKey && <p className="wide">القيد المرتبط: {form.entryKey} · مبلغ القيد {fmt(form.entryAmount)}</p>}
            <div className="q-actions wide">
              <button type="button" disabled={busy} onClick={() => void saveForm()}>{busy ? 'جارٍ الحفظ…' : 'حفظ الفاتورة'}</button>
              <button type="button" onClick={() => setForm(null)}>إلغاء</button>
            </div>
          </div>
        )}

        <div className="q-list">
          {filtered.length === 0 && <p className="q-empty">لا فواتير مطابقة. ارفع فاتورة من قيد مشتريات في المحاسبة أو أضفها هنا.</p>}
          {filtered.map((inv) => {
            const st = effectiveStatus(inv)
            const missing = missingFields(inv)
            return (
              <article key={inv.id} className="q-card">
                <strong>{inv.supplier || 'مورد غير محدد'}</strong>
                <span className={`q-badge ${st === 'valid' ? 'done' : st === 'incomplete' ? 'missing' : 'late'}`}>{TAX_LABEL[st]}</span>
                <p>{branchLabel(inv.branch)} · {inv.date} · رقم {inv.invoiceNo || '—'} · {inv.category || 'بدون تصنيف'}</p>
                <p>قبل الضريبة {fmt(inv.amountExVat)} · ضريبة {fmt(inv.vat)} · إجمالي {fmt(inv.total)}
                  {inv.entryKey && <> · قيد مرتبط: {inv.entryKey}</>}</p>
                {missing.length > 0 && <p className="q-warn">الناقص: {missing.join('، ')}</p>}
                {inv.notes && <p>{inv.notes}</p>}
                <div className="q-actions">
                  {(inv.dataUrl || inv.storagePath) && <button type="button" onClick={() => setView(inv)}>عرض الفاتورة</button>}
                  <button type="button" onClick={() => { pendingFile.current = null; setForm({ ...inv }) }}>تعديل البيانات/استبدال الملف</button>
                  <button type="button" onClick={() => void remove(inv)}>حذف</button>
                  <small>{inv.fileName} · {formatBytes(inv.sizeBytes)}{inv.storage === 'supabase' ? ' · تخزين خاص' : inv.storage === 'inline' ? ' · مضغوطة بالداشبورد' : ' · بلا ملف'}</small>
                </div>
              </article>
            )
          })}
        </div>
      </section>
      {view && <InvoiceViewer inv={view} onClose={() => setView(null)} />}
    </div>
  )
}
