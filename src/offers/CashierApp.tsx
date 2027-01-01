import { useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { cloudAccess } from '../cloudSync'
import { getSupabase } from '../supabaseClient'
import { branchLabel, type BranchId } from './types'

type Result = {
  status: string; code?: string; title?: string; description?: string
  itemName?: string; itemPrice?: string; benefitType?: string
  discountValue?: number; discountUnit?: string; advertiser?: string; campaign?: string
  branch?: string; expires?: string; usedAt?: string; usedBranch?: string; cashierBranch?: string
}
const extractCode = (text: string) => {
  try { const u = new URL(text); return (u.searchParams.get('code') || text).trim().toUpperCase() }
  catch { return text.trim().toUpperCase() }
}
const benefit = (r: Result) =>
  r.benefitType === 'free' && r.itemName ? `${r.itemName} مجانًا`
  : r.benefitType === 'discount'
    ? `خصم ${r.discountValue || 0}${r.discountUnit === 'sar' ? ' ريال' : '%'}${r.itemName ? ` على ${r.itemName}` : ''}`
    : r.title || 'عرض خاص'
const statusText = (r: Result) => ({
  available: 'الكود صالح — أكّد الاستخدام عند تقديم العرض',
  redeemed: 'تم استخدام الكود بنجاح',
  used: 'الكود مستخدم سابقًا',
  inactive: 'العرض موقوف',
  expired: 'العرض منتهي',
  wrong_branch: 'الكود مخصص لفرع آخر',
  wrong_cashier_branch: 'حسابك مخصص لفرع آخر',
  not_found: 'الكود غير موجود',
  forbidden: 'لا توجد صلاحية لاستخدام الأكواد',
  bad_branch: 'اختر الفرع',
}[r.status] || 'تعذر التحقق من الكود')

export default function CashierApp() {
  const access = cloudAccess()
  const lockedBranch = access && access.branch !== 'all' ? access.branch : null
  const [branch, setBranch] = useState<BranchId>(lockedBranch ?? 'wasita')
  const [input, setInput] = useState(() =>
    extractCode(new URLSearchParams(location.search).get('code') || ''))
  const [result, setResult] = useState<Result | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const scanner = useRef<Html5Qrcode | null>(null)

  async function action(redeem: boolean, codeText = input) {
    const code = extractCode(codeText)
    if (!code) { setMsg('امسح الكود أو أدخله يدويًا'); return }
    const supabase = getSupabase()
    if (!supabase) { setMsg('تعذر الاتصال بالخادم'); return }
    setBusy(true); setMsg('')
    try {
      const { data, error } = await supabase.rpc('fars_offer_action', {
        p_code: code, p_branch: branch, p_redeem: redeem,
      })
      if (error) {
        setResult(null)
        setMsg(error.message.toLowerCase().includes('fars_offer_action') ||
          error.message.toLowerCase().includes('schema cache')
          ? 'يلزم تشغيل SQL إدارة الحسابات في Supabase لتفعيل استبدال الكاشير.'
          : 'تعذر التحقق من الكود. حاول مرة أخرى.')
        return
      }
      const next = data as Result
      setResult(next)
      setMsg(statusText(next))
    } finally { setBusy(false) }
  }
  async function scan() {
    if (scanning) { await scanner.current?.stop().catch(() => undefined); setScanning(false); return }
    try {
      const s = new Html5Qrcode('o-reader'); scanner.current = s; setScanning(true)
      await s.start({ facingMode: 'environment' }, { fps: 10, qrbox: 240 }, async (text) => {
        const code = extractCode(text); setInput(code)
        await s.stop().catch(() => undefined); setScanning(false)
        void action(false, code)
      }, () => undefined)
    } catch { setScanning(false); setMsg('تعذر فتح الكاميرا — أدخل الرقم يدويًا') }
  }

  return (
    <div className="q-app">
      <header className="q-top">
        <div>
          <h1>تحقق أكواد العروض — شاورما بسيط</h1>
          <p>امسح كود العميل أو أدخله، ثم أكّد الاستخدام مرة واحدة.</p>
        </div>
      </header>
      {msg && <p className="o-msg">{msg}</p>}
      <section className="q-section o-redeem">
        <div className="q-head"><h2>الكاشير</h2></div>
        <div className="q-form inline">
          <label>الفرع
            <select value={branch} disabled={Boolean(lockedBranch)}
              onChange={(e) => setBranch(e.target.value as BranchId)}>
              <option value="wasita">الوسيطاء</option>
              <option value="beirut">بيروت (الخزامى)</option>
            </select>
          </label>
          <label>الكود
            <input value={input} dir="ltr" placeholder="BASET-XXXX-XXXX"
              onChange={(e) => { setInput(e.target.value.toUpperCase()); setResult(null) }} />
          </label>
          <button type="button" onClick={() => void scan()}>
            {scanning ? 'إيقاف الكاميرا' : 'مسح بالكاميرا'}
          </button>
          <button type="button" className="o-use" disabled={busy}
            onClick={() => void action(false)}>{busy ? 'جارٍ التحقق…' : 'تحقق'}</button>
        </div>
        <div id="o-reader" className={scanning ? 'o-reader on' : 'o-reader'} />
        {result && result.status !== 'not_found' && result.status !== 'forbidden' && (
          <div className="q-card">
            <strong>{benefit(result)}</strong>
            <span className="q-badge">{statusText(result)}</span>
            {result.description && <p>{result.description}</p>}
            {result.itemName && <p>الصنف: {result.itemName} · سعره {result.itemPrice} ريال</p>}
            <p>
              المعلن: {result.advertiser || '—'} · الحملة: {result.campaign || '—'} ·
              الفرع المسموح: {branchLabel((result.branch as 'all' | BranchId) || 'all')}
              {result.expires ? ` · ينتهي ${result.expires}` : ''}
            </p>
            <p><span dir="ltr">{result.code}</span></p>
            {result.usedAt && (
              <p>استُخدم {new Date(result.usedAt).toLocaleString('ar-SA')} في{' '}
                {branchLabel((result.usedBranch as BranchId) || 'all')}</p>
            )}
            {result.status === 'available' && (
              <button type="button" className="o-use" disabled={busy}
                onClick={() => void action(true)}>تأكيد استخدام العرض</button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
