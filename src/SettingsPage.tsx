import { useEffect, useState, type FormEvent } from 'react'
import { listAccessRows, setAccessActive, upsertAccountant, type AccessRow } from './access'
import { FARS_ACCESS_SQL } from './accessLogic'
import './SettingsPage.css'

type Props = {
  ownerEmail: string
  setupRequired: boolean
  onClose: () => void
}

export default function SettingsPage({ ownerEmail, setupRequired, onClose }: Props) {
  const [rows, setRows] = useState<AccessRow[]>([])
  const [needsSetup, setNeedsSetup] = useState(setupRequired)
  const [accountantEmail, setAccountantEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function reload() {
    try {
      const result = await listAccessRows()
      setRows(result.rows)
      setNeedsSetup(result.setupRequired)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة قائمة الصلاحيات.')
    }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = accountantEmail.trim().toLowerCase()
    if (!email || email === ownerEmail.trim().toLowerCase()) {
      setError('أدخل بريد المحاسب، ولا تستخدم بريد المالك.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await upsertAccountant(email)
      setAccountantEmail('')
      setNotice(
        'تم تفعيل بريد المحاسب. يرى المحاسبة والكاش وتطبيقات التوصيل والفواتير فقط. أنشئ حسابه من Supabase ← Authentication ← Add user بنفس البريد، أو ليُنشئه بنفسه من «إنشاء حساب» في شاشة الدخول إن كان التسجيل مفعّلًا.',
      )
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تفعيل المحاسب.')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggle(row: AccessRow) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await setAccessActive(row.email, !row.active)
      setNotice(row.active ? `تم إيقاف ${row.email}.` : `تم تفعيل ${row.email}.`)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحديث الصلاحية.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopySql() {
    try {
      await navigator.clipboard.writeText(FARS_ACCESS_SQL)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('تعذر النسخ التلقائي. انسخ SQL يدويًا من المربع.')
    }
  }

  return (
    <main className="settings-page" dir="rtl" lang="ar">
      <header className="settings-head">
        <div>
          <h1>إعدادات الحساب الرئيسي</h1>
          <p>
            المالك: <span dir="ltr">{ownerEmail}</span> — صلاحية كاملة: المحاسبة، الكاش،
            المخزون، الموارد البشرية، والإعدادات.
          </p>
        </div>
        <button type="button" className="settings-close" onClick={onClose}>
          رجوع للداشبورد
        </button>
      </header>

      {needsSetup ? (
        <section className="settings-card" aria-label="إعداد الصلاحيات">
          <h2>خطوة إعداد واحدة في Supabase</h2>
          <p>
            جدول الصلاحيات غير موجود بعد، لذلك تظهر لك الصلاحية الكاملة مؤقتًا حتى لا
            تُحبس خارج الداشبورد. بعد التأكد أن تسجيل دخولك يعمل والبيانات ظاهرة مع
            «محفوظ على الرابط»:
          </p>
          <ol>
            <li>انسخ SQL التالي واستبدل «ضع-بريد-المالك-هنا» ببريد دخولك.</li>
            <li>شغّله في Supabase ← SQL Editor ← Run.</li>
            <li>أعد تحميل الداشبورد وسجّل الدخول، ثم ارجع هنا لتفعيل المحاسب.</li>
          </ol>
          <p>
            SQL إضافي وتقييدي فقط: ينشئ جدول الصلاحيات ويقيّد الوصول، ولا يحذف
            بياناتك السحابية ولا يغيّر بنيتها. لا تشغّله ببريد خاطئ.
          </p>
          <div className="settings-actions">
            <button type="button" onClick={() => void handleCopySql()}>
              {copied ? 'تم نسخ SQL' : 'نسخ SQL الإعداد'}
            </button>
          </div>
          <details>
            <summary>عرض SQL</summary>
            <pre className="settings-sql" dir="ltr">
              {FARS_ACCESS_SQL}
            </pre>
          </details>
        </section>
      ) : (
        <section className="settings-card" aria-label="مستخدم المحاسب">
          <h2>مستخدم المحاسب</h2>
          <p>
            المحاسب المفعّل يرى <strong>المحاسبة والكاش وتطبيقات التوصيل والفواتير فقط</strong>؛ المخزون والموارد
            البشرية والإعدادات محجوبة عنه، ولو فتح رابطهما مباشرة تظهر له شاشة عدم
            صلاحية دون بيانات. إيقافه هنا يقطع وصوله للبيانات السحابية أيضًا.
          </p>
          <form className="settings-form" onSubmit={(event) => void handleAdd(event)}>
            <label>
              بريد المحاسب
              <input
                type="email"
                dir="ltr"
                required
                placeholder="accountant@example.com"
                value={accountantEmail}
                onChange={(event) => setAccountantEmail(event.target.value)}
                disabled={busy}
              />
            </label>
            <button type="submit" disabled={busy}>
              {busy ? 'جارٍ الحفظ…' : 'إضافة / تفعيل المحاسب'}
            </button>
          </form>
          <p className="settings-note">
            تفعيل البريد هنا يمنح الصلاحية، وإنشاء كلمة مرور المحاسب يكون إما منك في
            Supabase ← Authentication ← Add user بنفس البريد، أو من المحاسب نفسه عبر
            «إنشاء حساب» في شاشة الدخول إن كان التسجيل مفعّلًا في Supabase. حساب غير
            مفعّل هنا لا يرى أي بيانات.
          </p>

          {rows.length > 0 && (
            <table className="settings-table">
              <thead>
                <tr>
                  <th>البريد</th>
                  <th>الدور</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.email}>
                    <td dir="ltr">{row.email}</td>
                    <td>{row.role === 'owner' ? 'المالك' : 'محاسب'}</td>
                    <td>{row.active ? 'مفعّل' : 'موقوف'}</td>
                    <td>
                      {row.role === 'accountant' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggle(row)}
                        >
                          {row.active ? 'إيقاف' : 'تفعيل'}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {notice && (
        <p className="settings-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
    </main>
  )
}
