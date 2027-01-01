import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getBrandId } from './brand'
import { fetchAccess } from './access'
import { FARS_PAGES, branchLabel, canAccessPage, roleLabel, type FarsAccess, type FarsPage } from './accessLogic'
import {
  cloudConfigured,
  loadCloudFileConfig,
  prepareCloud,
  readSavedCloudConfig,
  saveCloudConfig,
  setCloudAccessToken,
  setCloudAuthorized,
  setCloudAccess,
} from './cloudSync'
import { getSupabase, resetSupabaseClient } from './supabaseClient'
import SettingsPage from './SettingsPage'
import './AuthGate.css'

type AuthStatus =
  | 'checking'
  | 'no-config'
  | 'signed-out'
  | 'preparing'
  | 'signed-in'
  | 'no-access'
  | 'forbidden'
  | 'otp'

type SignedInUser = FarsAccess & { setupRequired: boolean }

const EMAIL_OTP_ENABLED = true
const OTP_TRUST_MS = 30 * 24 * 60 * 60 * 1000
function deviceVerified(email: string): boolean {
  try {
    const at = Number(localStorage.getItem(`fars-email-verified:${email.toLowerCase()}`) || 0)
    return at > 0 && Date.now() - at < OTP_TRUST_MS
  } catch { return false }
}
function markDeviceVerified(email: string) {
  try { localStorage.setItem(`fars-email-verified:${email.toLowerCase()}`, String(Date.now())) } catch { /* ignore */ }
}

function arabicAuthError(message: string): string {
  const text = message.toLowerCase()
  if (text.includes('invalid login credentials')) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق منهما وحاول مرة أخرى.'
  }
  if (text.includes('email not confirmed')) {
    return 'هذا البريد غير مؤكد بعد. أكّد البريد من رسالة التأكيد أو من Supabase ثم حاول مرة أخرى.'
  }
  if (text.includes('already registered') || text.includes('already exists')) {
    return 'هذا البريد مسجل مسبقًا. سجّل الدخول بدل إنشاء حساب.'
  }
  if (text.includes('signups not allowed') || text.includes('signup is disabled')) {
    return 'إنشاء الحساب من هنا غير مفعّل. اطلب من المالك إنشاء حسابك من Supabase.'
  }
  if (text.includes('password')) {
    return 'كلمة المرور غير مقبولة. اختر كلمة مرور أقوى (6 أحرف على الأقل).'
  }
  if (text.includes('rate limit') || text.includes('too many')) {
    return 'محاولات كثيرة في وقت قصير. انتظر قليلًا ثم حاول مرة أخرى.'
  }
  if (text.includes('fetch') || text.includes('network')) {
    return 'تعذر الاتصال بالخادم. تحقق من الإنترنت ثم حاول مرة أخرى.'
  }
  return 'تعذر إتمام العملية. تحقق من البيانات وحاول مرة أخرى.'
}

export default function AuthGate({
  children,
  page = 'accounting',
}: {
  children: ReactNode
  page?: FarsPage
}) {
  const isFars = getBrandId() === 'fars'
  const [status, setStatus] = useState<AuthStatus>('checking')
  const [user, setUser] = useState<SignedInUser | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')
  const [recovering, setRecovering] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [otpEmail, setOtpEmail] = useState('')
  const otpSentRef = useRef(false)
  const saved = readSavedCloudConfig()
  const [configUrl, setConfigUrl] = useState(saved.url)
  const [configKey, setConfigKey] = useState(saved.anonKey)
  const preparedRef = useRef(false)
  const statusRef = useRef<AuthStatus>('checking')
  statusRef.current = status

  useEffect(() => {
    if (!isFars) return
    document.body.classList.toggle('fars-accountant', user?.role === 'accountant')
    document.body.classList.toggle('fars-cashier', user?.role === 'cashier')
    document.body.classList.toggle('fars-owner', user?.role === 'owner')
    document.body.classList.toggle('fars-restricted', Boolean(user && user.role !== 'owner'))
    for (const page of FARS_PAGES) {
      document.body.classList.toggle(`fars-allow-${page.id}`, Boolean(user && canAccessPage(user, page.id)))
    }
    return () => {
      document.body.classList.remove('fars-accountant', 'fars-cashier', 'fars-owner', 'fars-restricted',
        ...FARS_PAGES.map((page) => `fars-allow-${page.id}`))
    }
  }, [isFars, user])

  useEffect(() => {
    if (!isFars) {
      void prepareCloud()
      return
    }
    let cancelled = false
    let unsubscribe: (() => void) | null = null

    async function enter(session: Session) {
      const sessionEmail = session.user.email ?? ''
      setCloudAccessToken(session.access_token)
      if (!cancelled) setStatus('preparing')
      const access = await fetchAccess(sessionEmail)
      if (cancelled) return
      if (access.kind !== 'granted') {
        setCloudAuthorized(false)
        setCloudAccess(null)
        setUser(null)
        setError(access.kind === 'error' ? access.message : null)
        setStatus('no-access')
        return
      }
      // كود الإيميل للمالك والمحاسب؛ الكاشير بكلمة المرور فقط لجهاز الفرع
      if (EMAIL_OTP_ENABLED && access.access.role !== 'cashier' && sessionEmail && !deviceVerified(sessionEmail)) {
        setCloudAuthorized(false)
        setOtpEmail(sessionEmail)
        if (!cancelled) setStatus('otp')
        if (!otpSentRef.current) {
          otpSentRef.current = true
          const supabase = getSupabase()
          const { error: otpError } = supabase
            ? await supabase.auth.signInWithOtp({ email: sessionEmail, options: { shouldCreateUser: false } })
            : { error: new Error('no client') }
          if (otpError && !cancelled) setError(arabicAuthError(otpError.message))
          else if (!cancelled) setNotice(`أرسلنا كود تحقق إلى ${sessionEmail}. أدخله لإكمال الدخول.`)
        }
        return
      }
      setUser({ ...access.access, setupRequired: access.setupRequired })
      setCloudAccess(access.access)
      setCloudAuthorized(true)
      if (!canAccessPage(access.access, page)) {
        setStatus('forbidden')
        return
      }
      if (!preparedRef.current) {
        preparedRef.current = true
        await prepareCloud()
      }
      if (!cancelled) setStatus('signed-in')
    }

    async function init() {
      await loadCloudFileConfig()
      if (cancelled) return
      if (!cloudConfigured()) {
        setStatus('no-config')
        return
      }
      const supabase = getSupabase()
      if (!supabase) {
        setStatus('no-config')
        return
      }
      const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (event === 'PASSWORD_RECOVERY') { setRecovering(true); setStatus('signed-out'); return }
        if (cancelled) return
        if (nextSession) {
          setCloudAccessToken(nextSession.access_token)
          if (
            statusRef.current === 'signed-out' ||
            statusRef.current === 'checking' ||
            statusRef.current === 'no-access' ||
            statusRef.current === 'otp'
          ) {
            void enter(nextSession)
          }
        } else if (statusRef.current === 'signed-in' || statusRef.current === 'forbidden') {
          setCloudAccessToken(null)
          setCloudAuthorized(false)
          setCloudAccess(null)
          setUser(null)
          setShowSettings(false)
          setStatus('signed-out')
        }
      })
      unsubscribe = () => listener.subscription.unsubscribe()
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (cancelled) return
      if (sessionError || !data.session) {
        setStatus('signed-out')
        return
      }
      await enter(data.session)
    }

    void init()
    return () => {
      cancelled = true
      unsubscribe?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFars, page])

  if (!isFars) return <>{children}</>

  async function handleSaveConfig(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!configUrl.trim() || !configKey.trim()) {
      setError('أدخل رابط مشروع Supabase ومفتاح anon.')
      return
    }
    setError(null)
    saveCloudConfig(configUrl, configKey)
    resetSupabaseClient()
    window.location.reload()
  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const supabase = getSupabase()
    if (!supabase) {
      setStatus('no-config')
      return
    }
    setSubmitting(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'sign-up') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        })
        if (signUpError) {
          setError(arabicAuthError(signUpError.message))
          return
        }
        setPassword('')
        if (!data.session) {
          setMode('sign-in')
          setNotice(
            'تم إنشاء الحساب. أكّد بريدك من رسالة التأكيد إن وصلتك، ثم سجّل الدخول. الوصول للبيانات يتطلب تفعيل بريدك من المالك في الإعدادات.',
          )
          setStatus('signed-out')
        }
        return
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) {
        setError(arabicAuthError(signInError.message))
        return
      }
      setPassword('')
    } catch (err) {
      setError(arabicAuthError(err instanceof Error ? err.message : ''))
    } finally {
      setSubmitting(false)
    }
  }


  async function handleResetRequest() {
    const supabase = getSupabase()
    if (!supabase) { setStatus('no-config'); return }
    if (!email.trim()) { setError('أدخل بريدك الإلكتروني أولًا ثم اضغط نسيت كلمة المرور.'); return }
    setSubmitting(true); setError(null); setNotice(null)
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/Fars/`,
      })
      if (resetError) { setError(arabicAuthError(resetError.message)); return }
      setNotice('أرسلنا رابط إعادة تعيين كلمة المرور إلى بريدك إن كان مسجلًا. افتح الرابط وعيّن كلمة مرور جديدة.')
    } finally { setSubmitting(false) }
  }

  async function handleNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const supabase = getSupabase()
    if (!supabase) return
    setSubmitting(true); setError(null)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
      if (updateError) { setError(arabicAuthError(updateError.message)); return }
      setNewPassword(''); setRecovering(false)
      setNotice('تم تعيين كلمة المرور الجديدة. سجّل الدخول بها الآن.')
      await supabase.auth.signOut()
      setStatus('signed-out')
    } finally { setSubmitting(false) }
  }

  async function handleOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const supabase = getSupabase()
    if (!supabase || !otpEmail) return
    setSubmitting(true); setError(null)
    try {
      const { data, error: otpError } = await supabase.auth.verifyOtp({
        email: otpEmail, token: otpCode.trim(), type: 'email',
      })
      if (otpError || !data.session) {
        setError('الكود غير صحيح أو منتهي. تحقق منه أو اطلب كودًا جديدًا.')
        return
      }
      markDeviceVerified(otpEmail)
      setOtpCode('')
      window.location.reload()
    } finally { setSubmitting(false) }
  }

  async function handleResendOtp() {
    const supabase = getSupabase()
    if (!supabase || !otpEmail) return
    setSubmitting(true); setError(null)
    try {
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: otpEmail, options: { shouldCreateUser: false },
      })
      if (otpError) { setError(arabicAuthError(otpError.message)); return }
      setNotice(`أرسلنا كودًا جديدًا إلى ${otpEmail}.`)
    } finally { setSubmitting(false) }
  }

  async function handleSignOut() {
    const supabase = getSupabase()
    if (!supabase) return
    setSigningOut(true)
    try {
      await supabase.auth.signOut()
      setCloudAccessToken(null)
      setCloudAuthorized(false)
      setCloudAccess(null)
      setUser(null)
      setShowSettings(false)
      preparedRef.current = false
      otpSentRef.current = false
      setStatus('signed-out')
    } finally {
      setSigningOut(false)
    }
  }

  const toolbar = (
    <div className="auth-toolbar">
      {user && (
        <span className="auth-role">
          {user.displayName || roleLabel(user.role)} · {branchLabel(user.branch)} ·{' '}
          <span dir="ltr">{user.email}</span>
        </span>
      )}
      {user?.role === 'owner' && (
        <button
          type="button"
          className="auth-tool-btn"
          onClick={() => setShowSettings((value) => !value)}
        >
          {showSettings ? 'الداشبورد' : 'إدارة الحسابات'}
        </button>
      )}
      <button
        type="button"
        className="auth-tool-btn"
        onClick={() => void handleSignOut()}
        disabled={signingOut}
      >
        {signingOut ? 'جارٍ تسجيل الخروج…' : 'تسجيل الخروج'}
      </button>
    </div>
  )

  if (status === 'signed-in' && user) {
    if (showSettings && user.role === 'owner') {
      return (
        <>
          <SettingsPage
            ownerEmail={user.email}
            setupRequired={user.setupRequired}
            onClose={() => setShowSettings(false)}
          />
          {toolbar}
        </>
      )
    }
    return (
      <>
        {children}
        {toolbar}
      </>
    )
  }

  if (status === 'checking' || status === 'preparing') {
    return (
      <main className="auth-gate" dir="rtl" lang="ar">
        <section className="auth-card" aria-live="polite">
          <h1 className="auth-title">شاورما بسيط</h1>
          <p className="auth-subtitle">
            {status === 'checking'
              ? 'جارٍ التحقق من تسجيل الدخول…'
              : 'جارٍ التحقق من الصلاحيات وتحميل البيانات…'}
          </p>
        </section>
      </main>
    )
  }

  if (status === 'forbidden') {
    return (
      <>
        <main className="auth-gate" dir="rtl" lang="ar">
          <section className="auth-card">
            <h1 className="auth-title">لا توجد صلاحية</h1>
            <p className="auth-subtitle">
              هذه الصفحة غير متاحة لحسابك. الصفحات المسموحة لك ظاهرة أسفل.
            </p>
            <div className="auth-links">
              {user && FARS_PAGES.filter((p) => canAccessPage(user, p.id)).map((p) => (
                <a key={p.id} href={p.href}>{p.label}</a>
              ))}
            </div>
          </section>
        </main>
        {toolbar}
      </>
    )
  }

  if (status === 'no-access') {
    return (
      <>
        <main className="auth-gate" dir="rtl" lang="ar">
          <section className="auth-card">
            <h1 className="auth-title">الحساب غير مفعّل</h1>
            <p className="auth-subtitle">
              سجّلت الدخول بنجاح، لكن بريدك غير مفعّل في صلاحيات الداشبورد، لذلك لا
              تظهر أي بيانات. اطلب من المالك تفعيل بريدك من إدارة الحسابات.
            </p>
            {error && (
              <p className="auth-form-error" role="alert">
                {error}
              </p>
            )}
          </section>
        </main>
        {toolbar}
      </>
    )
  }

  if (status === 'no-config') {
    return (
      <main className="auth-gate" dir="rtl" lang="ar">
        <section className="auth-card">
          <h1 className="auth-title">شاورما بسيط</h1>
          <p className="auth-subtitle">
            هذا الجهاز غير مربوط بمشروع Supabase بعد. أدخل رابط المشروع ومفتاح anon
            (يُحفظان على هذا الجهاز فقط) ثم سجّل الدخول.
          </p>
          <form className="auth-form" onSubmit={(event) => void handleSaveConfig(event)}>
            <label className="auth-label">
              رابط مشروع Supabase
              <input
                className="auth-input"
                type="url"
                dir="ltr"
                placeholder="https://xxxx.supabase.co"
                required
                value={configUrl}
                onChange={(event) => setConfigUrl(event.target.value)}
              />
            </label>
            <label className="auth-label">
              مفتاح anon / publishable
              <input
                className="auth-input"
                type="text"
                dir="ltr"
                placeholder="eyJ... أو sb_publishable_..."
                autoComplete="off"
                required
                value={configKey}
                onChange={(event) => setConfigKey(event.target.value)}
              />
            </label>
            {error && (
              <p className="auth-form-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="auth-submit">
              حفظ الربط والمتابعة
            </button>
          </form>
        </section>
      </main>
    )
  }

  if (status === 'otp') {
    return (
      <main className="auth-gate" dir="rtl" lang="ar">
        <section className="auth-card">
          <h1 className="auth-title">كود التحقق</h1>
          <p className="auth-subtitle">
            كلمة المرور صحيحة. أدخل الكود المرسل إلى <span dir="ltr">{otpEmail}</span> لإكمال الدخول.
            يُطلب الكود مرة كل 30 يومًا على هذا الجهاز.
          </p>
          <form className="auth-form" onSubmit={(event) => void handleOtp(event)}>
            <label className="auth-label">
              كود التحقق
              <input className="auth-input" type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr" required minLength={6} maxLength={10} value={otpCode} onChange={(event) => setOtpCode(event.target.value)} disabled={submitting} />
            </label>
            {notice && <p className="auth-form-notice" role="status">{notice}</p>}
            {error && <p className="auth-form-error" role="alert">{error}</p>}
            <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? 'جارٍ التحقق…' : 'تحقق ودخول'}</button>
            <button type="button" className="auth-switch" disabled={submitting} onClick={() => void handleResendOtp()}>إعادة إرسال الكود</button>
            <button type="button" className="auth-switch" disabled={signingOut} onClick={() => void handleSignOut()}>تسجيل الخروج</button>
          </form>
        </section>
      </main>
    )
  }

  if (recovering) {
    return (
      <main className="auth-gate" dir="rtl" lang="ar">
        <section className="auth-card">
          <h1 className="auth-title">تعيين كلمة مرور جديدة</h1>
          <p className="auth-subtitle">أدخل كلمة المرور الجديدة لحسابك في شاورما بسيط.</p>
          <form className="auth-form" onSubmit={(event) => void handleNewPassword(event)}>
            <label className="auth-label">
              كلمة المرور الجديدة
              <input className="auth-input" type="password" autoComplete="new-password" dir="ltr" required minLength={6} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={submitting} />
            </label>
            {error && <p className="auth-form-error" role="alert">{error}</p>}
            <button type="submit" className="auth-submit" disabled={submitting}>{submitting ? 'جارٍ التنفيذ…' : 'حفظ كلمة المرور الجديدة'}</button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="auth-gate" dir="rtl" lang="ar">
      <section className="auth-card">
        <h1 className="auth-title">شاورما بسيط</h1>
        <p className="auth-subtitle">
          {mode === 'sign-in'
            ? 'سجّل الدخول بحساب المالك أو المحاسب أو الكاشير المفعّل.'
            : 'إنشاء حساب لموظف فعّل المالك بريده في إدارة الحسابات. حساب غير مفعّل لا يرى أي بيانات.'}
        </p>
        <form className="auth-form" onSubmit={(event) => void handleAuth(event)}>
          <label className="auth-label">
            البريد الإلكتروني
            <input
              className="auth-input"
              type="email"
              name="email"
              autoComplete="username"
              dir="ltr"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting}
            />
          </label>
          <label className="auth-label">
            كلمة المرور
            <input
              className="auth-input"
              type="password"
              name="password"
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
              dir="ltr"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
            />
          </label>
          {notice && (
            <p className="auth-form-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="auth-form-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="auth-submit" disabled={submitting}>
            {submitting ? 'جارٍ التنفيذ…' : mode === 'sign-in' ? 'تسجيل الدخول' : 'إنشاء الحساب'}
          </button>
          <button
            type="button"
            className="auth-switch"
            disabled={submitting}
            onClick={() => {
              setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')
              setError(null)
              setNotice(null)
            }}
          >
            {mode === 'sign-in' ? 'موظف جديد؟ إنشاء حساب' : 'لديك حساب؟ تسجيل الدخول'}
          </button>
          {mode === 'sign-in' && (
            <button type="button" className="auth-switch" disabled={submitting} onClick={() => void handleResetRequest()}>
              نسيت كلمة المرور؟ إرسال رابط الاستعادة
            </button>
          )}
        </form>
      </section>
    </main>
  )
}
