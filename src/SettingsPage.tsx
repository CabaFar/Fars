import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  createAuthUser, deleteAccess, listAccessRows, setAccessActive, upsertAccess, type AccessRow,
} from './access'
import {
  FARS_ACCESS_SQL, FARS_PAGES, branchLabel, defaultPages, pageLabel, roleLabel,
  type FarsBranch, type FarsPage, type FarsRole,
} from './accessLogic'
import './SettingsPage.css'

type Props = { ownerEmail: string; setupRequired: boolean; onClose: () => void }
type Form = {
  displayName: string; email: string; password: string
  role: Exclude<FarsRole, 'owner'>; branch: FarsBranch; pages: FarsPage[]
}
const blankForm = (): Form => ({
  displayName: '', email: '', password: '', role: 'cashier', branch: 'all', pages: ['offers'],
})

export default function SettingsPage({ ownerEmail, setupRequired, onClose }: Props) {
  const [rows, setRows] = useState<AccessRow[]>([])
  const [needsSetup, setNeedsSetup] = useState(setupRequired)
  const [form, setForm] = useState<Form>(blankForm)
  const [editing, setEditing] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const feedbackRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => { if (error || notice) feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [error, notice])

  async function reload() {
    try {
      const result = await listAccessRows()
      setRows(result.rows)
      setNeedsSetup(result.setupRequired)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة قائمة الحسابات.')
    }
  }
  useEffect(() => { void reload() }, [])

  function setRole(role: Form['role']) {
    setForm((f) => ({ ...f, role, pages: defaultPages(role) }))
  }
  function togglePage(page: FarsPage) {
    setForm((f) => ({
      ...f,
      pages: f.pages.includes(page) ? f.pages.filter((p) => p !== page) : [...f.pages, page],
    }))
  }
  function startEdit(row: AccessRow) {
    if (row.role === 'owner') return
    setEditing(row.email)
    setForm({
      displayName: row.displayName, email: row.email, password: '',
      role: row.role, branch: row.branch, pages: row.pages,
    })
    setError(null); setNotice(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = form.email.trim().toLowerCase()
    if (!email || email === ownerEmail.trim().toLowerCase()) {
      setError('أدخل بريد الموظف، ولا تستخدم بريد المالك.'); return
    }
    if (!form.pages.length) { setError('اختر صفحة مسموحة واحدة على الأقل.'); return }
    if (!editing && form.password.length < 6) {
      setError('لإنشاء حساب جديد أدخل كلمة مرور 6 أحرف على الأقل. بدونها تُحفظ الصلاحية فقط ولا يُنشأ حساب دخول.'); return
    }
    if (form.password && form.password.length < 6) {
      setError('كلمة المرور 6 أحرف على الأقل.'); return
    }
    setBusy(true); setError(null); setNotice(null)
    try {
      await upsertAccess({
        email, displayName: form.displayName, role: form.role,
        branch: form.branch, pages: form.pages, active: true,
      })
      let message = editing
        ? `تم تحديث صلاحية ${email}.`
        : `تم حفظ صلاحية ${roleLabel(form.role)} ${email} — ${branchLabel(form.branch)}.`
      if (form.password) message += ` ${await createAuthUser(email, form.password)}`
      else if (!editing) {
        message += ' أنشئ حساب دخوله من Supabase ← Authentication ← Add user بنفس البريد، أو ليُنشئه بنفسه من «إنشاء حساب» في شاشة الدخول.'
      }
      if (form.role === 'cashier') {
        message += ' الكاشير يرى تحقق الأكواد فقط في صفحة العروض، ولا تنزل له بيانات المحاسبة أو كل الأكواد.'
      }
      setNotice(message)
      setForm(blankForm()); setEditing('')
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الحساب.')
    } finally { setBusy(false) }
  }

  async function handleToggle(row: AccessRow) {
    setBusy(true); setError(null); setNotice(null)
    try {
      await setAccessActive(row.email, !row.active)
      setNotice(row.active ? `تم إيقاف ${row.email} وقطع وصوله للبيانات.` : `تم تفعيل ${row.email}.`)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الحساب.')
    } finally { setBusy(false) }
  }
  async function handleDelete(row: AccessRow) {
    if (!window.confirm(`حذف صلاحية ${row.email}؟ لن يرى أي بيانات. حساب الدخول نفسه يبقى في Supabase.`)) return
    setBusy(true); setError(null); setNotice(null)
    try {
      await deleteAccess(row.email)
      setNotice(`حُذفت صلاحية ${row.email}.`)
      if (editing === row.email) { setEditing(''); setForm(blankForm()) }
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف الصلاحية.')
    } finally { setBusy(false) }
  }
  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(FARS_ACCESS_SQL)
      setCopied(true); window.setTimeout(() => setCopied(false), 2500)
    } catch { setError('تعذر النسخ التلقائي. انسخ SQL يدويًا من المربع.') }
  }

  return (
    <main className="settings-page" dir="rtl" lang="ar">
      <header className="settings-head">
        <div>
          <h1>إدارة الحسابات والصلاحيات</h1>
          <p>المالك: <span dir="ltr">{ownerEmail}</span> — صلاحية كاملة وإدارة كل الحسابات.</p>
        </div>
        <button type="button" className="settings-close" onClick={onClose}>رجوع للداشبورد</button>
      </header>

      {needsSetup && (
        <section className="settings-card" aria-label="إعداد الصلاحيات">
          <h2>خطوة إعداد واحدة في Supabase</h2>
          <p>
            لفصل بيانات الكاشير والمحاسب فعليًا (لا واجهة فقط)، شغّل SQL التالي مرة واحدة في
            Supabase ← SQL Editor ← Run. يضيف الكاشير والفرع والصفحات، ويفصل البيانات حسب
            الصفحات المسموحة، ولا يحذف أي بيانات. إن كان بريد المالك في آخر SQL مختلفًا عن
            بريدك، استبدله قبل التشغيل.
          </p>
          <div className="settings-actions">
            <button type="button" onClick={() => void handleCopySql()}>
              {copied ? 'تم نسخ SQL' : 'نسخ SQL إدارة الحسابات'}
            </button>
          </div>
          <details>
            <summary>عرض SQL</summary>
            <pre className="settings-sql" dir="ltr">{FARS_ACCESS_SQL}</pre>
          </details>
        </section>
      )}

      <section className="settings-card" aria-label="إنشاء حساب موظف">
        <h2>{editing ? 'تعديل حساب موظف' : 'إنشاء كاشير / محاسب'}</h2>
        <p>
          الكاشير افتراضيًا: صفحة العروض فقط، تحقق واستخدام كود واحد بفرعه، دون إنشاء عروض
          أو رؤية المحاسبة والرواتب وبقية الأكواد. المحاسب افتراضيًا: المحاسبة والكاش
          والتوصيل والفواتير والتقارير. عدّل الصفحات والفرع كما تريد.
        </p>
        <form className="settings-form" onSubmit={(e) => void handleSave(e)}>
          <label>الاسم
            <input value={form.displayName} disabled={busy} placeholder="كاشير الوسيطاء"
              onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          </label>
          <label>البريد الإلكتروني
            <input type="email" dir="ltr" required disabled={busy || Boolean(editing)}
              placeholder="cashier@example.com" value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label>كلمة مرور أولية (مطلوبة لحساب جديد)
            <input type="password" dir="ltr" autoComplete="new-password" disabled={busy}
              placeholder="6 أحرف على الأقل" value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <label>الدور
            <select value={form.role} disabled={busy}
              onChange={(e) => setRole(e.target.value as Form['role'])}>
              <option value="cashier">كاشير</option>
              <option value="accountant">محاسب</option>
            </select>
          </label>
          <label>الفرع
            <select value={form.branch} disabled={busy}
              onChange={(e) => setForm({ ...form, branch: e.target.value as FarsBranch })}>
              <option value="all">الكل (أي فرع)</option>
              <option value="wasita">الوسيطاء</option>
              <option value="beirut">بيروت (الخزامى)</option>
            </select>
          </label>
          <fieldset className="settings-pages">
            <legend>الصفحات المسموحة</legend>
            {FARS_PAGES.map((page) => (
              <label key={page.id} className="settings-check">
                <input type="checkbox" disabled={busy} checked={form.pages.includes(page.id)}
                  onChange={() => togglePage(page.id)} />
                {page.label}
              </label>
            ))}
          </fieldset>
          <div className="settings-actions">
            <button type="submit" disabled={busy}>
              {busy ? 'جارٍ الحفظ…' : editing ? 'حفظ التعديل' : 'إنشاء الحساب وحفظ الصلاحية'}
            </button>
            {editing && (
              <button type="button" disabled={busy}
                onClick={() => { setEditing(''); setForm(blankForm()) }}>إلغاء التعديل</button>
            )}
          </div>
          {notice && <p ref={feedbackRef} className="settings-notice" role="status">{notice}</p>}
          {error && <p ref={feedbackRef} className="settings-error" role="alert">{error}</p>}
        </form>
        <p className="settings-note">
          كلمة المرور لا تُحفظ في الداشبورد. الفرع يُلزم الكاشير عند استخدام الأكواد؛
          صفحات البيانات الأخرى تعرض الفرعين لمن منحته إياها. منح «التقارير» يتيح بيانات
          المحاسبة والفواتير التي تُبنى منها. الإيقاف يقطع الوصول للبيانات السحابية.
        </p>
      </section>

      <section className="settings-card" aria-label="الحسابات">
        <h2>الحسابات</h2>
        {!rows.length ? <p>لا حسابات ظاهرة بعد.</p> : (
          <div className="settings-table-wrap">
            <table className="settings-table">
              <thead><tr>
                <th>الاسم / البريد</th><th>الدور</th><th>الفرع</th>
                <th>الصفحات</th><th>الحالة</th><th>إجراء</th>
              </tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.email}>
                    <td>{row.displayName && <strong>{row.displayName}<br /></strong>}
                      <span dir="ltr">{row.email}</span></td>
                    <td>{roleLabel(row.role)}</td>
                    <td>{branchLabel(row.branch)}</td>
                    <td>{row.role === 'owner' ? 'كل الصفحات'
                      : row.pages.map(pageLabel).join('، ')}</td>
                    <td>{row.active ? 'مفعّل' : 'موقوف'}</td>
                    <td>
                      {row.role === 'owner' ? '—' : (
                        <div className="settings-row-actions">
                          <button type="button" disabled={busy} onClick={() => startEdit(row)}>تعديل</button>
                          <button type="button" disabled={busy} onClick={() => void handleToggle(row)}>
                            {row.active ? 'إيقاف' : 'تفعيل'}
                          </button>
                          <button type="button" disabled={busy} onClick={() => void handleDelete(row)}>حذف</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </main>
  )
}
