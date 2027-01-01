import { useMemo, useState } from 'react'
import { BackupBar } from '../BackupBar'
import { loadStore, saveStore } from './storage'
import {
  BRANCHES,
  branchLabel,
  newId,
  todayIso,
  warrantyDaysLeft,
  type BranchId,
  type Equipment,
  type EquipmentStatus,
  type IssueStatus,
  type QualityIssue,
  type QualityReport,
  type QualityStore,
  type ReportStatus,
} from './types'

type BranchFilter = 'all' | BranchId
const REPORT_LABEL: Record<ReportStatus, string> = { received: 'وصل', late: 'متأخر', missing: 'لم يصل' }
const ISSUE_LABEL: Record<IssueStatus, string> = { open: 'مفتوحة', 'in-progress': 'جارٍ الإصلاح', done: 'تمت' }
const EQ_LABEL: Record<EquipmentStatus, string> = {
  working: 'تعمل',
  'needs-maintenance': 'تحتاج صيانة',
  broken: 'معطلة',
  replaced: 'مستبدلة',
}

function emptyReport(branch: BranchId): QualityReport {
  return { id: newId('rep'), date: todayIso(), branch, sender: '', time: '', status: 'received', notes: '', imageUrl: '' }
}
function emptyIssue(branch: BranchId): QualityIssue {
  return { id: newId('iss'), description: '', branch, responsible: '', status: 'open', dueDate: '', doneDate: '' }
}
function emptyEquipment(branch: BranchId): Equipment {
  return {
    id: newId('eq'), name: '', type: '', serial: '', branch, custody: '', arrivalDate: '', startUseDate: '',
    price: 0, supplier: '', invoiceNumber: '', invoiceNote: '', warrantyMonths: 0, warrantyEnd: '',
    status: 'working', nextMaintenance: '', notes: '', transfers: [], maintenance: [],
  }
}

export default function App() {
  const [store, setStore] = useState<QualityStore>(() => loadStore())
  const [branchFilter, setBranchFilter] = useState<BranchFilter>('all')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [reportForm, setReportForm] = useState<QualityReport | null>(null)
  const [issueForm, setIssueForm] = useState<QualityIssue | null>(null)
  const [eqForm, setEqForm] = useState<Equipment | null>(null)
  const [openEq, setOpenEq] = useState<string | null>(null)

  function update(next: QualityStore) {
    setStore(next)
    saveStore(next)
  }
  const inBranch = (b: BranchId) => branchFilter === 'all' || branchFilter === b
  const q = search.trim()
  const matches = (...fields: (string | number)[]) => !q || fields.some((f) => String(f).includes(q))

  const reports = useMemo(
    () => store.reports.filter((r) => inBranch(r.branch) && (statusFilter === 'all' || r.status === statusFilter) && matches(r.sender, r.notes, r.date))
      .sort((a, b) => b.date.localeCompare(a.date)),
    [store, branchFilter, statusFilter, q],
  )
  const issues = useMemo(
    () => store.issues.filter((i) => inBranch(i.branch) && (statusFilter === 'all' || i.status === statusFilter) && matches(i.description, i.responsible)),
    [store, branchFilter, statusFilter, q],
  )
  const equipment = useMemo(
    () => store.equipment.filter((e) => inBranch(e.branch) && (statusFilter === 'all' || e.status === statusFilter) && matches(e.name, e.type, e.serial, e.custody, e.supplier, e.invoiceNumber)),
    [store, branchFilter, statusFilter, q],
  )

  const today = todayIso()
  const todayReports = store.reports.filter((r) => r.date === today)
  const openIssues = store.issues.filter((i) => i.status !== 'done').length
  const warrantySoon = store.equipment.filter((e) => {
    const d = warrantyDaysLeft(e)
    return d !== null && d >= 0 && d <= 30
  })

  function saveReport() {
    if (!reportForm) return
    const exists = store.reports.some((r) => r.id === reportForm.id)
    update({ ...store, reports: exists ? store.reports.map((r) => (r.id === reportForm.id ? reportForm : r)) : [...store.reports, reportForm] })
    setReportForm(null)
  }
  function saveIssue() {
    if (!issueForm || !issueForm.description.trim()) return
    const exists = store.issues.some((i) => i.id === issueForm.id)
    update({ ...store, issues: exists ? store.issues.map((i) => (i.id === issueForm.id ? issueForm : i)) : [...store.issues, issueForm] })
    setIssueForm(null)
  }
  function saveEquipment() {
    if (!eqForm || !eqForm.name.trim()) return
    const exists = store.equipment.some((e) => e.id === eqForm.id)
    update({ ...store, equipment: exists ? store.equipment.map((e) => (e.id === eqForm.id ? eqForm : e)) : [...store.equipment, eqForm] })
    setEqForm(null)
  }
  function confirmDelete(label: string, fn: () => void) {
    if (window.confirm(`حذف ${label}؟ لا يمكن التراجع.`)) fn()
  }
  function patchEquipment(id: string, patch: Partial<Equipment>) {
    update({ ...store, equipment: store.equipment.map((e) => (e.id === id ? { ...e, ...patch } : e)) })
  }

  const defaultBranch: BranchId = branchFilter === 'all' ? 'wasita' : branchFilter

  return (
    <div className="q-app">
      <header className="q-top">
        <div>
          <h1>الجودة والصيانة — شاورما بسيط</h1>
          <p>كل فرع له تسجيله وعهدته منفصلة: الوسيطاء وبيروت (الخزامى)</p>
        </div>
        <nav className="q-nav" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a>
          <a href="./cash.html">الكاش</a>
          <a href="./inventory.html">المخزون</a>
          <a href="./hr.html">الموارد البشرية</a>
          <a href="./invoices.html">الفواتير</a>
          <a href="./delivery.html">تطبيقات التوصيل</a>
          <a className="current" href="./quality.html">الجودة والصيانة</a>
          <a href="./offers.html">العروض والأكواد</a>
        </nav>
      </header>

      <BackupBar />

      <section className="q-kpis">
        <article><span>تقارير اليوم</span><strong>{todayReports.length} / 2</strong>
          <small>{BRANCHES.map((b) => `${b.label}: ${todayReports.some((r) => r.branch === b.id && r.status !== 'missing') ? 'وصل' : 'لم يصل'}`).join(' · ')}</small></article>
        <article><span>ملاحظات مفتوحة</span><strong>{openIssues}</strong></article>
        <article><span>معدات الوسيطاء</span><strong>{store.equipment.filter((e) => e.branch === 'wasita').length}</strong></article>
        <article><span>معدات بيروت (الخزامى)</span><strong>{store.equipment.filter((e) => e.branch === 'beirut').length}</strong></article>
        <article className={warrantySoon.length ? 'warn' : ''}><span>ضمانات تنتهي خلال 30 يومًا</span><strong>{warrantySoon.length}</strong>
          {warrantySoon.length > 0 && <small>{warrantySoon.map((e) => `${e.name} (${branchLabel(e.branch)})`).join('، ')}</small>}</article>
      </section>

      <section className="q-filters">
        <div className="q-tabs" role="tablist" aria-label="الفرع">
          <button className={branchFilter === 'all' ? 'on' : ''} onClick={() => setBranchFilter('all')}>الكل</button>
          {BRANCHES.map((b) => (
            <button key={b.id} className={branchFilter === b.id ? 'on' : ''} onClick={() => setBranchFilter(b.id)}>{b.label}</button>
          ))}
        </div>
        <input placeholder="بحث…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="الحالة">
          <option value="all">كل الحالات</option>
          {Object.entries(REPORT_LABEL).map(([v, l]) => <option key={v} value={v}>تقرير: {l}</option>)}
          {Object.entries(ISSUE_LABEL).map(([v, l]) => <option key={v} value={v}>ملاحظة: {l}</option>)}
          {Object.entries(EQ_LABEL).map(([v, l]) => <option key={v} value={v}>معدة: {l}</option>)}
        </select>
      </section>

      <section className="q-section">
        <div className="q-head"><h2>تقارير الجودة اليومية</h2>
          <button onClick={() => setReportForm(emptyReport(defaultBranch))}>إضافة تقرير</button></div>
        {reportForm && (
          <form className="q-form" onSubmit={(e) => { e.preventDefault(); saveReport() }}>
            <label>التاريخ<input type="date" required value={reportForm.date} onChange={(e) => setReportForm({ ...reportForm, date: e.target.value })} /></label>
            <label>الفرع<select value={reportForm.branch} onChange={(e) => setReportForm({ ...reportForm, branch: e.target.value as BranchId })}>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label>المرسل<input value={reportForm.sender} onChange={(e) => setReportForm({ ...reportForm, sender: e.target.value })} placeholder="محمد عزت / أشرف" /></label>
            <label>الوقت<input type="time" value={reportForm.time} onChange={(e) => setReportForm({ ...reportForm, time: e.target.value })} /></label>
            <label>الحالة<select value={reportForm.status} onChange={(e) => setReportForm({ ...reportForm, status: e.target.value as ReportStatus })}>
              {Object.entries(REPORT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>رابط الصورة<input dir="ltr" value={reportForm.imageUrl} onChange={(e) => setReportForm({ ...reportForm, imageUrl: e.target.value })} /></label>
            <label className="wide">ملاحظات<textarea value={reportForm.notes} onChange={(e) => setReportForm({ ...reportForm, notes: e.target.value })} /></label>
            <div className="q-actions"><button type="submit">حفظ</button><button type="button" onClick={() => setReportForm(null)}>إلغاء</button></div>
          </form>
        )}
        <div className="q-list">
          {reports.length === 0 && <p className="q-empty">لا تقارير مسجلة.</p>}
          {reports.map((r) => (
            <article key={r.id} className="q-card">
              <strong>{branchLabel(r.branch)} — {r.date}</strong>
              <span className={`q-badge ${r.status}`}>{REPORT_LABEL[r.status]}</span>
              <p>{r.sender || '—'}{r.time ? ` · ${r.time}` : ''}{r.notes ? ` · ${r.notes}` : ''}</p>
              {r.imageUrl && <a href={r.imageUrl} target="_blank" rel="noreferrer">الصورة</a>}
              <div className="q-actions">
                <button onClick={() => setReportForm(r)}>تعديل</button>
                <button onClick={() => confirmDelete('هذا التقرير', () => update({ ...store, reports: store.reports.filter((x) => x.id !== r.id) }))}>حذف</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="q-section">
        <div className="q-head"><h2>ملاحظات وإصلاحات</h2>
          <button onClick={() => setIssueForm(emptyIssue(defaultBranch))}>إضافة ملاحظة</button></div>
        {issueForm && (
          <form className="q-form" onSubmit={(e) => { e.preventDefault(); saveIssue() }}>
            <label className="wide">الوصف<input required value={issueForm.description} onChange={(e) => setIssueForm({ ...issueForm, description: e.target.value })} /></label>
            <label>الفرع<select value={issueForm.branch} onChange={(e) => setIssueForm({ ...issueForm, branch: e.target.value as BranchId })}>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label>المسؤول<input value={issueForm.responsible} onChange={(e) => setIssueForm({ ...issueForm, responsible: e.target.value })} /></label>
            <label>الحالة<select value={issueForm.status} onChange={(e) => setIssueForm({ ...issueForm, status: e.target.value as IssueStatus })}>
              {Object.entries(ISSUE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>موعد الإصلاح<input type="date" value={issueForm.dueDate} onChange={(e) => setIssueForm({ ...issueForm, dueDate: e.target.value })} /></label>
            <label>تاريخ الإنجاز<input type="date" value={issueForm.doneDate} onChange={(e) => setIssueForm({ ...issueForm, doneDate: e.target.value })} /></label>
            <div className="q-actions"><button type="submit">حفظ</button><button type="button" onClick={() => setIssueForm(null)}>إلغاء</button></div>
          </form>
        )}
        <div className="q-list">
          {issues.length === 0 && <p className="q-empty">لا ملاحظات مسجلة.</p>}
          {issues.map((i) => (
            <article key={i.id} className="q-card">
              <strong>{i.description}</strong>
              <span className={`q-badge ${i.status}`}>{ISSUE_LABEL[i.status]}</span>
              <p>{branchLabel(i.branch)}{i.responsible ? ` · المسؤول: ${i.responsible}` : ''}{i.dueDate ? ` · موعد الإصلاح: ${i.dueDate}` : ''}{i.doneDate ? ` · أُنجزت: ${i.doneDate}` : ''}</p>
              <div className="q-actions">
                <button onClick={() => setIssueForm(i)}>تعديل</button>
                <button onClick={() => confirmDelete('هذه الملاحظة', () => update({ ...store, issues: store.issues.filter((x) => x.id !== i.id) }))}>حذف</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="q-section">
        <div className="q-head"><h2>عهدة المعدات</h2>
          <button onClick={() => setEqForm(emptyEquipment(defaultBranch))}>إضافة معدة</button></div>
        {eqForm && (
          <form className="q-form" onSubmit={(e) => { e.preventDefault(); saveEquipment() }}>
            <label>اسم المعدة<input required value={eqForm.name} onChange={(e) => setEqForm({ ...eqForm, name: e.target.value })} /></label>
            <label>النوع<input value={eqForm.type} onChange={(e) => setEqForm({ ...eqForm, type: e.target.value })} /></label>
            <label>الرقم التسلسلي<input dir="ltr" value={eqForm.serial} onChange={(e) => setEqForm({ ...eqForm, serial: e.target.value })} /></label>
            <label>الفرع<select value={eqForm.branch} onChange={(e) => setEqForm({ ...eqForm, branch: e.target.value as BranchId })}>
              {BRANCHES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
            <label>العهدة باسم<input value={eqForm.custody} onChange={(e) => setEqForm({ ...eqForm, custody: e.target.value })} /></label>
            <label>تاريخ الوصول<input type="date" value={eqForm.arrivalDate} onChange={(e) => setEqForm({ ...eqForm, arrivalDate: e.target.value })} /></label>
            <label>تاريخ بدء الاستخدام<input type="date" value={eqForm.startUseDate} onChange={(e) => setEqForm({ ...eqForm, startUseDate: e.target.value })} /></label>
            <label>السعر<input type="number" min="0" step="0.01" value={eqForm.price || ''} onChange={(e) => setEqForm({ ...eqForm, price: Number(e.target.value) || 0 })} /></label>
            <label>المورد<input value={eqForm.supplier} onChange={(e) => setEqForm({ ...eqForm, supplier: e.target.value })} /></label>
            <label>رقم الفاتورة<input value={eqForm.invoiceNumber} onChange={(e) => setEqForm({ ...eqForm, invoiceNumber: e.target.value })} /></label>
            <label>رابط/ملاحظة الفاتورة<input value={eqForm.invoiceNote} onChange={(e) => setEqForm({ ...eqForm, invoiceNote: e.target.value })} /></label>
            <label>مدة الضمان (شهر)<input type="number" min="0" value={eqForm.warrantyMonths || ''} onChange={(e) => setEqForm({ ...eqForm, warrantyMonths: Number(e.target.value) || 0 })} /></label>
            <label>انتهاء الضمان<input type="date" value={eqForm.warrantyEnd} onChange={(e) => setEqForm({ ...eqForm, warrantyEnd: e.target.value })} /></label>
            <label>الحالة<select value={eqForm.status} onChange={(e) => setEqForm({ ...eqForm, status: e.target.value as EquipmentStatus })}>
              {Object.entries(EQ_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>صيانة/استبدال قادم<input type="date" value={eqForm.nextMaintenance} onChange={(e) => setEqForm({ ...eqForm, nextMaintenance: e.target.value })} /></label>
            <label className="wide">ملاحظات<textarea value={eqForm.notes} onChange={(e) => setEqForm({ ...eqForm, notes: e.target.value })} /></label>
            <div className="q-actions"><button type="submit">حفظ</button><button type="button" onClick={() => setEqForm(null)}>إلغاء</button></div>
          </form>
        )}
        <div className="q-list">
          {equipment.length === 0 && <p className="q-empty">لا معدات مسجلة في العهدة.</p>}
          {equipment.map((eq) => {
            const days = warrantyDaysLeft(eq)
            return (
              <article key={eq.id} className="q-card">
                <strong>{eq.name}</strong>
                <span className={`q-badge ${eq.status}`}>{EQ_LABEL[eq.status]}</span>
                <p>
                  {branchLabel(eq.branch)}{eq.custody ? ` · العهدة: ${eq.custody}` : ''}{eq.type ? ` · ${eq.type}` : ''}
                  {eq.serial ? ` · تسلسلي: ${eq.serial}` : ''}{eq.arrivalDate ? ` · وصلت: ${eq.arrivalDate}` : ''}
                  {eq.price ? ` · ${eq.price.toLocaleString('ar-SA')} ر.س` : ''}{eq.supplier ? ` · ${eq.supplier}` : ''}
                  {eq.invoiceNumber ? ` · فاتورة: ${eq.invoiceNumber}` : ''}
                </p>
                {eq.warrantyEnd && (
                  <p className={days !== null && days <= 30 ? 'q-warn' : ''}>
                    الضمان حتى {eq.warrantyEnd}{days !== null ? (days < 0 ? ' (منتهٍ)' : ` (باقي ${days} يومًا)`) : ''}
                    {eq.nextMaintenance ? ` · صيانة/استبدال قادم: ${eq.nextMaintenance}` : ''}
                  </p>
                )}
                {eq.notes && <p>{eq.notes}</p>}
                <div className="q-actions">
                  <button onClick={() => setEqForm(eq)}>تعديل</button>
                  <button onClick={() => setOpenEq(openEq === eq.id ? null : eq.id)}>النقل والصيانة ({eq.transfers.length + eq.maintenance.length})</button>
                  <button onClick={() => confirmDelete('هذه المعدة', () => update({ ...store, equipment: store.equipment.filter((x) => x.id !== eq.id) }))}>حذف</button>
                </div>
                {openEq === eq.id && <EquipmentLogs eq={eq} patch={(p) => patchEquipment(eq.id, p)} />}
              </article>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function EquipmentLogs({ eq, patch }: { eq: Equipment; patch: (p: Partial<Equipment>) => void }) {
  const [transfer, setTransfer] = useState({ date: todayIso(), handedBy: '', receivedBy: '' })
  const [maint, setMaint] = useState({ date: todayIso(), description: '', cost: 0, technician: '' })
  const other: BranchId = eq.branch === 'wasita' ? 'beirut' : 'wasita'
  return (
    <div className="q-logs">
      <h3>سجل النقل بين الفرعين</h3>
      {eq.transfers.length === 0 && <p className="q-empty">لا نقل مسجل.</p>}
      {eq.transfers.map((t) => (
        <p key={t.id}>{t.date}: من {branchLabel(t.from)} إلى {branchLabel(t.to)}{t.handedBy ? ` · سلّم: ${t.handedBy}` : ''}{t.receivedBy ? ` · استلم: ${t.receivedBy}` : ''}
          <button onClick={() => patch({ transfers: eq.transfers.filter((x) => x.id !== t.id) })}>حذف</button></p>
      ))}
      <form className="q-form inline" onSubmit={(e) => {
        e.preventDefault()
        patch({
          branch: other,
          custody: transfer.receivedBy || eq.custody,
          transfers: [...eq.transfers, { id: newId('tr'), date: transfer.date, from: eq.branch, to: other, handedBy: transfer.handedBy, receivedBy: transfer.receivedBy }],
        })
      }}>
        <label>تاريخ النقل إلى {branchLabel(other)}<input type="date" required value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })} /></label>
        <label>سلّم<input value={transfer.handedBy} onChange={(e) => setTransfer({ ...transfer, handedBy: e.target.value })} /></label>
        <label>استلم<input value={transfer.receivedBy} onChange={(e) => setTransfer({ ...transfer, receivedBy: e.target.value })} /></label>
        <button type="submit">تسجيل النقل</button>
      </form>

      <h3>سجل الصيانة</h3>
      {eq.maintenance.length === 0 && <p className="q-empty">لا صيانة مسجلة.</p>}
      {eq.maintenance.map((m) => (
        <p key={m.id}>{m.date}: {m.description}{m.cost ? ` · ${m.cost.toLocaleString('ar-SA')} ر.س` : ''}{m.technician ? ` · الفني: ${m.technician}` : ''}
          <button onClick={() => patch({ maintenance: eq.maintenance.filter((x) => x.id !== m.id) })}>حذف</button></p>
      ))}
      <form className="q-form inline" onSubmit={(e) => {
        e.preventDefault()
        if (!maint.description.trim()) return
        patch({ maintenance: [...eq.maintenance, { id: newId('mt'), ...maint }] })
        setMaint({ date: todayIso(), description: '', cost: 0, technician: '' })
      }}>
        <label>التاريخ<input type="date" required value={maint.date} onChange={(e) => setMaint({ ...maint, date: e.target.value })} /></label>
        <label>الوصف<input required value={maint.description} onChange={(e) => setMaint({ ...maint, description: e.target.value })} /></label>
        <label>التكلفة<input type="number" min="0" step="0.01" value={maint.cost || ''} onChange={(e) => setMaint({ ...maint, cost: Number(e.target.value) || 0 })} /></label>
        <label>الفني<input value={maint.technician} onChange={(e) => setMaint({ ...maint, technician: e.target.value })} /></label>
        <button type="submit">إضافة صيانة</button>
      </form>
    </div>
  )
}
