import { useEffect, useMemo, useState } from 'react'
import { BackupBar } from '../BackupBar'
import { getBrand, getBrandId } from '../brand'
import { loadData, saveData } from '../storage'
import { branchLabel, docAlerts, endOfServiceApprox, leaveDays, payrollAlerts, payrollRow, serviceYears, usedLeaveDays, workLocationOf, type HrTransaction, type LeaveRecord } from './logic'
import { makeXlsx } from '../reports/xlsx'
import {
  employeesForMonth,
  ensureMonth,
  loadStore,
  saveStore,
  setMonthEmployees,
  type HrStore,
} from './storage'
import {
  DOC_FIELDS,
  PAYMENT_METHODS,
  activeAdvancePlans,
  byPaymentMethod,
  daysInMonth,
  earnedSalary,
  earnedSalaryTotal,
  emptyEmployee,
  expiryInfo,
  formatDateAr,
  formatMoney,
  grossSalaryTotal,
  monthAdvances,
  monthKey,
  monthLabel,
  netSalary,
  parseNum,
  paymentMethodLabel,
  planInstallment,
  planRemaining,
  planState,
  remainingAdvances,
  shiftMonth,
  type AdvancePlan,
  type DocKey,
  type Employee,
  type ExpiryTone,
  type SalaryPaymentMethod,
} from './types'

type FormState = Omit<Employee, 'id'> & { id?: string }

function todayParts() {
  const d = new Date()
  return { year: d.getFullYear(), month: d.getMonth() }
}

function HrApp() {
  const now = todayParts()
  const [store, setStore] = useState<HrStore>(() => {
    const t = todayParts()
    return ensureMonth(loadStore(), monthKey(t.year, t.month))
  })
  const [year, setYear] = useState(now.year)
  const [month, setMonth] = useState(now.month)
  const [query, setQuery] = useState('')
  const [branchFilter, setBranchFilter] = useState<'all'|'wasita'|'beirut'|'unset'>('all')
  const isFars = getBrandId() === 'fars'
  const [editing, setEditing] = useState<FormState | null>(null)
  const [savedFlash, setSavedFlash] = useState(false)

  const key = monthKey(year, month)
  const viewStore = store.months[key] ? store : ensureMonth(store, key)
  const employees = employeesForMonth(viewStore, key)

  useEffect(() => {
    saveStore(store)
    setSavedFlash(true)
    const t = window.setTimeout(() => setSavedFlash(false), 1200)
    return () => window.clearTimeout(t)
  }, [store])

  useEffect(() => {
    setStore((prev) => ensureMonth(prev, key))
  }, [key])

  const setEmployees = (updater: Employee[] | ((prev: Employee[]) => Employee[])) => {
    setStore((prev) => {
      const current = employeesForMonth(ensureMonth(prev, key), key)
      const next = typeof updater === 'function' ? updater(current) : updater
      return setMonthEmployees(prev, key, next)
    })
  }

  const visible = useMemo(() => {
    const q = query.trim()
    return employees.filter((emp) => {
      if (branchFilter === 'wasita' && emp.branch !== 'wasita') return false
      if (branchFilter === 'beirut' && emp.branch !== 'beirut') return false
      if (branchFilter === 'unset' && emp.branch) return false
      return !q || emp.name.includes(q) || emp.jobTitle.includes(q) || workLocationOf(emp).includes(q)
    })
  }, [employees, query, branchFilter])
  const alerts = useMemo(() => docAlerts(employees), [employees])
  const payroll = useMemo(() => visible.map((emp) => payrollRow(emp, store.transactions ?? [], year, month, key)), [visible, store.transactions, year, month, key])
  const payrollAll = useMemo(() => employees.map((emp) => payrollRow(emp, store.transactions ?? [], year, month, key)), [employees, store.transactions, year, month, key])
  const payrollById = useMemo(() => new Map(payrollAll.map((r) => [r.employee.id, r])), [payrollAll])
  const hrAlerts = useMemo(() => payrollAlerts(payrollAll, store.transactions ?? [], key), [payrollAll, store.transactions, key])
  const branchPayroll = (b: string) => employees.filter(e => (e.branch||'')===b).map(e => payrollRow(e, store.transactions ?? [], year, month, key)).reduce((sum,r)=>sum+r.net,0)

  const alertCounts = useMemo(() => {
    const counts = { expired: 0, urgent: 0, warn: 0, ok: 0 }
    for (const emp of employees) {
      for (const field of DOC_FIELDS) {
        const tone = expiryInfo(emp[field.key] ?? '').tone
        if (tone === 'expired') counts.expired += 1
        else if (tone === 'urgent') counts.urgent += 1
        else if (tone === 'warn') counts.warn += 1
        else if (tone === 'ok') counts.ok += 1
      }
    }
    return counts
  }, [employees])

  const monthDays = daysInMonth(year, month)
  const grossTotal = useMemo(() => payrollAll.reduce((sum, r) => sum + r.basic, 0), [payrollAll])
  const deductTotal = useMemo(() => payrollAll.reduce((sum, r) => sum + r.deductions, 0), [payrollAll])
  const advanceTotal = useMemo(() => payrollAll.reduce((sum, r) => sum + r.advances, 0), [payrollAll])
  const payrollNet = useMemo(() => payrollAll.reduce((sum, r) => sum + r.net, 0), [payrollAll])
  const cashEmployees = useMemo(() => byPaymentMethod(employees, 'cash'), [employees])
  const transferEmployees = useMemo(() => byPaymentMethod(employees, 'transfer'), [employees])
  const cashGross = useMemo(
    () => earnedSalaryTotal(cashEmployees, year, month),
    [cashEmployees, year, month],
  )
  const cashNet = useMemo(
    () => payrollAll.filter((r) => (r.employee.paymentMethod ?? 'cash') === 'cash').reduce((sum, r) => sum + r.net, 0),
    [payrollAll],
  )
  const transferGross = useMemo(
    () => earnedSalaryTotal(transferEmployees, year, month),
    [transferEmployees, year, month],
  )
  const transferNet = useMemo(
    () => payrollAll.filter((r) => r.employee.paymentMethod === 'transfer').reduce((sum, r) => sum + r.net, 0),
    [payrollAll],
  )

  const goMonth = (delta: number) => {
    const next = shiftMonth(year, month, delta)
    setYear(next.year)
    setMonth(next.month)
  }

  const goToday = () => {
    const t = todayParts()
    setYear(t.year)
    setMonth(t.month)
  }

  const openAdd = () => setEditing(emptyEmployee())

  const openEdit = (emp: Employee) => {
    setEditing({
      ...emptyEmployee(), ...emp,
      id: emp.id,
      name: emp.name,
      jobTitle: emp.jobTitle,
      salary: emp.salary,
      paymentMethod: emp.paymentMethod ?? 'cash',
      deductions: emp.deductions,
      deductionNote: emp.deductionNote ?? '',
      advances: emp.advances,
      advancePlans:
        emp.advancePlans && emp.advancePlans.length > 0
          ? emp.advancePlans
          : emp.advances > 0
            ? [
                {
                  id: `adv-legacy-${emp.id}`,
                  amount: emp.advances,
                  months: 1,
                  startKey: key,
                  note: 'سلفة هذا الشهر',
                },
              ]
            : [],
      daysWorked: emp.daysWorked || 0,
      iqamaExpiry: emp.iqamaExpiry,
      healthCertExpiry: emp.healthCertExpiry,
      medicalInsuranceExpiry: emp.medicalInsuranceExpiry,
    })
  }

  const removeEmployee = (emp: Employee) => {
    const ok = window.confirm(`حذف الموظف «${emp.name || 'بدون اسم'}»؟`)
    if (!ok) return
    setEmployees((prev) => prev.filter((row) => row.id !== emp.id))
  }

  const saveEmployee = (form: FormState) => {
    const name = form.name.trim()
    if (!name) {
      window.alert('أدخل اسم الموظف')
      return
    }
    const payload: Employee = {
      ...emptyEmployee(), ...form,
      workLocation: branchLabel(form.branch),
      id: form.id || `emp-${Date.now()}`,
      name,
      jobTitle: form.jobTitle.trim(),
      salary: form.salary || 0,
      paymentMethod: form.paymentMethod === 'transfer' ? 'transfer' : 'cash',
      deductions: form.deductions || 0,
      deductionNote: form.deductionNote.trim(),
      advancePlans: form.advancePlans ?? [],
      advances: monthAdvances(form, key),
      daysWorked: form.daysWorked || 0,
      iqamaExpiry: form.iqamaExpiry,
      healthCertExpiry: form.healthCertExpiry,
      medicalInsuranceExpiry: form.medicalInsuranceExpiry,
    }
    setEmployees((prev) => {
      const exists = prev.some((row) => row.id === payload.id)
      if (exists) return prev.map((row) => (row.id === payload.id ? payload : row))
      return [...prev, payload]
    })
    setEditing(null)
  }


  const updateEmp = (id: string, patch: Partial<Employee>) =>
    setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)))
  const branchScopeLabel = branchFilter === 'wasita' ? 'الوسيطاء' : branchFilter === 'beirut' ? 'بيروت-الخزامى' : branchFilter === 'unset' ? 'غير-محدد' : 'الكل'
  const downloadBlob = (blob: Blob, name: string) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const payrollHeaders = ['الموظف','الفرع','المسمى','الأساسي المستحق','الخصومات','قسط السلفة','متبقي السلف بعد القسط','الصافي','طريقة الصرف','حالة الدفع','تاريخ الدفع']
  const payrollLine = (r: (typeof payroll)[number]) => [r.employee.name, workLocationOf(r.employee), r.employee.jobTitle || '', r.basic, r.deductions, r.advances, remainingAdvances(r.employee, key), r.net, paymentMethodLabel(r.employee.paymentMethod), r.employee.payStatus === 'paid' ? 'مدفوع' : 'غير مدفوع', r.employee.payDate || '']
  const txRowsFor = (empId?: string) => (store.transactions ?? []).filter((t) => !empId || t.employeeId === empId)
  const deductionSheetRows = (empId?: string) => [['الموظف','الفرع','المبلغ','التاريخ','السبب','اعتمده','الحالة'],
    ...txRowsFor(empId).filter((t) => t.kind === 'deduction').map((t) => [t.employeeName, branchLabel(t.branch), t.amount, t.date, t.reason || '', t.approvedBy || '', t.status])]
  const advanceSheetRows = (empId?: string) => [['الموظف','الفرع','مبلغ السلفة','الأشهر','القسط الشهري','قسط هذا الشهر','المتبقي بعد القسط','تاريخ البدء','السبب','اعتمدها','الحالة','سجل السداد الإضافي'],
    ...employees.filter((e) => !empId || e.id === empId).flatMap((e) => (e.advancePlans ?? []).map((plan) => {
      const st = planState(plan, key)
      return [e.name, workLocationOf(e), plan.amount, plan.months, Math.round((plan.amount / Math.max(1, plan.months)) * 100) / 100, st.installment, st.remainingAfter, plan.startKey, plan.note || '', plan.approvedBy || '', plan.status === 'cancelled' ? 'ملغاة' : plan.status === 'settled' ? 'مسددة' : 'نشطة', (plan.payments ?? []).map((x) => `${x.date}: ${x.amount}`).join(' | ')]
    }))]
  const exportCsv = (rows = payroll, suffix = branchScopeLabel) => {
    const data = [payrollHeaders, ...rows.map(payrollLine),
      ['الإجمالي','','', rows.reduce((sum,r)=>sum+r.basic,0), rows.reduce((sum,r)=>sum+r.deductions,0), rows.reduce((sum,r)=>sum+r.advances,0), '', rows.reduce((sum,r)=>sum+r.net,0), '', '', '']]
    const csv = '\uFEFF' + data.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(',')).join('\n')
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `رواتب-${key}-${suffix}.csv`)
  }
  const exportExcel = (rows = payroll, suffix = branchScopeLabel, empId?: string) => {
    const sheets = [
      { name: 'مسير الرواتب', rows: [[`مسير رواتب ${monthLabel(year, month)} — ${suffix}`, 'الصافي = الأساسي − الخصومات − قسط السلفة'], payrollHeaders, ...rows.map(payrollLine),
        ['الإجمالي','','', rows.reduce((sum,r)=>sum+r.basic,0), rows.reduce((sum,r)=>sum+r.deductions,0), rows.reduce((sum,r)=>sum+r.advances,0), '', rows.reduce((sum,r)=>sum+r.net,0), '', '', '']] },
      { name: 'الخصومات', rows: deductionSheetRows(empId) },
      { name: 'السلفيات', rows: advanceSheetRows(empId) },
    ]
    downloadBlob(makeXlsx(sheets), `رواتب-${key}-${suffix}.xlsx`)
  }
  const escHtml = (v: string) => v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  const exportPdf = (rows = payroll, suffix = branchScopeLabel, empId?: string) => {
    const table = (head: string[], body: (string|number)[][]) => `<table><thead><tr>${head.map(h=>`<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${body.map(row=>`<tr>${row.map(c=>`<td>${escHtml(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    const moneyRows = rows.map((r) => [r.employee.name, workLocationOf(r.employee), formatMoney(r.basic), formatMoney(r.deductions), formatMoney(r.advances), formatMoney(remainingAdvances(r.employee, key)), formatMoney(r.net), paymentMethodLabel(r.employee.paymentMethod), r.employee.payStatus === 'paid' ? 'مدفوع' : 'غير مدفوع'])
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>رواتب ${key} ${escHtml(suffix)}</title><style>body{font-family:Tahoma,sans-serif;margin:24px;color:#111}h1{font-size:19px}h2{font-size:15px;margin:18px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #bbb;padding:5px 7px;text-align:right}th{background:#eee}</style></head><body>
<h1>مسير رواتب ${escHtml(monthLabel(year, month))} — ${escHtml(suffix)}</h1><p>الصافي = الأساسي − الخصومات − قسط السلفة (بدون بدلات) · إجمالي الصافي: <b>${formatMoney(rows.reduce((sum,r)=>sum+r.net,0))} ر.س</b></p>
${table(['الموظف','الفرع','الأساسي','الخصومات','قسط السلفة','متبقي السلف','الصافي','الصرف','الحالة'], moneyRows)}
<h2>الخصومات</h2>${table(deductionSheetRows(empId)[0] as string[], deductionSheetRows(empId).slice(1))}
<h2>السلفيات</h2>${table(advanceSheetRows(empId)[0] as string[], advanceSheetRows(empId).slice(1))}
</body></html>`
    const frame = document.createElement('iframe')
    frame.style.position = 'fixed'; frame.style.width = '0'; frame.style.height = '0'; frame.style.border = '0'
    document.body.appendChild(frame)
    const doc = frame.contentWindow!.document
    doc.open(); doc.write(html); doc.close()
    frame.contentWindow!.focus()
    setTimeout(() => { frame.contentWindow!.print(); setTimeout(() => frame.remove(), 1000) }, 300)
  }
  const updateAdvancePlan = (empId: string, planId: string, patch: (plan: AdvancePlan) => AdvancePlan) => {
    setStore((prev) => {
      const months: Record<string, Employee[]> = {}
      for (const [mk, list] of Object.entries(prev.months)) {
        months[mk] = mk >= key ? list.map((e) => e.id === empId ? { ...e, advancePlans: (e.advancePlans ?? []).map((pl) => pl.id === planId ? patch(pl) : pl) } : e) : list
      }
      return { ...prev, months }
    })
  }
  const postPayroll = (branch: 'wasita' | 'beirut') => {
    const postingKey = `${key}:${branch}`
    if (store.payrollPostings?.[postingKey]) { window.alert('رُحّل مسير هذا الفرع لهذا الشهر مسبقًا، منعًا للتكرار.'); return }
    const amount = Math.round(branchPayroll(branch) * 100) / 100
    if (amount <= 0) { window.alert('لا يوجد مبلغ رواتب لهذا الفرع في هذا الشهر.'); return }
    if (!window.confirm(`ترحيل صافي رواتب ${branchLabel(branch)} لشهر ${monthLabel(year, month)} بمبلغ ${formatMoney(amount)} ر.س إلى المحاسبة في فئة الرواتب؟`)) return
    const data = loadData()
    const lastDay = daysInMonth(year, month)
    const dateKey = `${key}-${String(lastDay).padStart(2,'0')}`
    const branchData = data[branch]
    const day = { ...(branchData.expenses[dateKey] ?? {}) }
    day.salaries = Math.round(((Number(day.salaries) || 0) + amount) * 100) / 100
    saveData({ ...data, [branch]: { ...branchData, expenses: { ...branchData.expenses, [dateKey]: day } } })
    setStore(prev => ({ ...prev, payrollPostings: { ...(prev.payrollPostings ?? {}), [postingKey]: { amount, postedAt: new Date().toISOString(), branch, monthKey: key } } }))
    window.alert('تم ترحيل الرواتب إلى المحاسبة.')
  }
  return (
    <div className="hr-app">
      <header className="hr-top">
        <div className="hr-brand">
          <span className="hr-mark" aria-hidden />
          <div>
            <h1>الموارد البشرية</h1>
            <p>
              {getBrand().name} · إجمالي الرواتب بدون الخصومات والسلف · سجل شهري محفوظ
            </p>
          </div>
        </div>
        <nav className="hr-links" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a>
          <a href="./cash.html">الكاش</a>
          <a href="./inventory.html">المخزون</a>
          <a className="current" href="./hr.html">
            الموارد البشرية
          </a>
          {isFars && <a href="./invoices.html">الفواتير</a>}
          <a href="./delivery.html">تطبيقات التوصيل</a>
          <a href="./quality.html">الجودة والصيانة</a>
          <a href="./offers.html">العروض والأكواد</a>
        </nav>
        <div className={`hr-save ${savedFlash ? 'on' : ''}`}>
          {savedFlash ? 'تم الحفظ' : 'حفظ تلقائي'}
        </div>
      </header>

      <BackupBar />

      <section className="hr-month" aria-label="الشهر">
        <button type="button" onClick={() => goMonth(-1)} aria-label="الشهر السابق">
          ›
        </button>
        <div>
          <h2>{monthLabel(year, month)}</h2>
          <p>كل شهر له سجل رواتب وخصومات وسلف مستقل، والموظفون يُنقلون تلقائياً للشهر الجديد</p>
        </div>
        <button type="button" onClick={() => goMonth(1)} aria-label="الشهر التالي">
          ‹
        </button>
        <button type="button" className="ghost" onClick={goToday}>
          هذا الشهر
        </button>
      </section>


      <section className="hr-sheet" aria-label="تنبيهات انتهاء الوثائق">
        <div className="hr-sheet-head"><h2>تنبيهات انتهاء الوثائق</h2><p>منتهية أو تنتهي خلال 60 يومًا (تنبيه عند 60 و30 و7 أيام)</p></div>
        {alerts.length === 0 ? <p className="hr-empty">لا وثائق منتهية أو قرب الانتهاء خلال 60 يومًا.</p> : (
          <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>الفرع</th><th>الوثيقة</th><th>تاريخ الانتهاء</th><th>المتبقي</th></tr></thead>
          <tbody>{alerts.map((a,i)=>(<tr key={i}><td><strong>{a.employee.name}</strong></td><td>{workLocationOf(a.employee)}</td><td>{a.doc}</td><td>{formatDateAr(a.date)}</td><td>{a.daysLeft < 0 ? `منتهية منذ ${Math.abs(a.daysLeft)} يوم` : `${a.daysLeft} يوم`}</td></tr>))}</tbody></table></div>)}
      </section>
      <section className="hr-sheet" aria-label="تنبيهات الرواتب والسلف">
        <div className="hr-sheet-head"><h2>تنبيهات الرواتب والخصومات والسلف</h2><p>قسط يتجاوز 50% من الأساسي، خصم بدون سبب، خصم قيد الاعتماد، أو صافي سالب</p></div>
        {hrAlerts.length === 0 ? <p className="hr-empty">لا تنبيهات رواتب هذا الشهر.</p> : (
          <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>التنبيه</th></tr></thead>
          <tbody>{hrAlerts.map((a,i)=>(<tr key={i}><td><strong>{a.employeeName}</strong></td><td>{a.text}</td></tr>))}</tbody></table></div>)}
      </section>
      <section className="hr-pay-split" aria-label="إجمالي الرواتب حسب طريقة الصرف">
        <article className="pay-cash-card">
          <h3>رواتب الكاش</h3>
          <p>{cashEmployees.length} موظف</p>
          <dl>
            <div>
              <dt>كامل</dt>
              <dd>{formatMoney(cashGross)} ر.س</dd>
            </div>
            <div>
              <dt>صافي</dt>
              <dd>{formatMoney(cashNet)} ر.س</dd>
            </div>
          </dl>
        </article>
        <article className="pay-transfer-card">
          <h3>رواتب التحويل</h3>
          <p>{transferEmployees.length} موظف</p>
          <dl>
            <div>
              <dt>كامل</dt>
              <dd>{formatMoney(transferGross)} ر.س</dd>
            </div>
            <div>
              <dt>صافي</dt>
              <dd>{formatMoney(transferNet)} ر.س</dd>
            </div>
          </dl>
        </article>
      </section>

      <section className="hr-legend" aria-label="مفتاح ألوان التنبيه">
        <span className="tone ok">أخضر: أكثر من 60 يوم</span>
        <span className="tone warn">أصفر: أقل من 60 يوم</span>
        <span className="tone urgent">برتقالي: أقل من 30 يوم</span>
        <span className="tone expired">أحمر: منتهي</span>
      </section>

      <section className="hr-kpis" aria-label="ملخص الموارد البشرية">
        <article>
          <span>عدد الموظفين</span>
          <strong>{employees.length}</strong>
        </article>
        <article className="accent">
          <span>إجمالي الرواتب</span>
          <strong>{formatMoney(grossTotal)} ر.س</strong>
          <small>حسب أيام الدوام · قبل الخصم والسلف</small>
        </article>
        <article>
          <span>إجمالي الخصومات</span>
          <strong>{formatMoney(deductTotal)} ر.س</strong>
        </article>
        <article>
          <span>إجمالي السلف</span>
          <strong>{formatMoney(advanceTotal)} ر.س</strong>
        </article>
        <article>
          <span>صافي الرواتب</span>
          <strong>{formatMoney(payrollNet)} ر.س</strong>
        </article>
        <article className={alertCounts.warn ? 'warn' : ''}>
          <span>تنبيه أقل من 60 يوم</span>
          <strong>{alertCounts.warn}</strong>
        </article>
        <article className={alertCounts.urgent ? 'urgent' : ''}>
          <span>تنبيه أقل من 30 يوم</span>
          <strong>{alertCounts.urgent}</strong>
        </article>
        <article className={alertCounts.expired ? 'expired' : ''}>
          <span>وثائق منتهية</span>
          <strong>{alertCounts.expired}</strong>
        </article>
      </section>

      <section className="hr-toolbar">
        <input
          className="hr-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="بحث بالاسم أو المسمى الوظيفي..."
          aria-label="بحث عن موظف"
        />
        {isFars && (<select value={branchFilter} onChange={(e)=>setBranchFilter(e.target.value as typeof branchFilter)} aria-label="فلترة الفرع">
          <option value="all">الفرع: الكل</option><option value="wasita">الوسيطاء</option><option value="beirut">بيروت (الخزامى)</option><option value="unset">غير محدد</option>
        </select>)}
        <button type="button" className="hr-add" onClick={openAdd}>
          إضافة موظف
        </button>
      </section>

      <section className="hr-sheet">
        <div className="hr-sheet-head">
          <h2>سجل الموظفين — {monthLabel(year, month)}</h2>
          <p>
            الراتب المستحق = الراتب الشهري ÷ {monthDays} × أيام الدوام · قسط السلفة يُخصم من المستحق
            حسب عدد الأشهر
          </p>
        </div>
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th>اسم الموظف</th>
                <th>الفرع</th>
                <th>المسمى الوظيفي</th>
                <th>الراتب الشهري</th>
                <th>أيام الدوام</th>
                <th>المستحق</th>
                <th>طريقة الصرف</th>
                <th>الخصومات</th>
                <th>سبب الخصم</th>
                <th>قسط السلفة</th>
                <th>متبقي السلف</th>
                <th>صافي الراتب</th>
                <th>انتهاء الإقامة</th>
                <th>انتهاء الشهادة الصحية</th>
                <th>انتهاء التأمين الطبي</th>
                <th>انتهاء جواز السفر</th>
                <th>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((emp) => (
                <tr key={emp.id}>
                  <td>
                    <strong>{emp.name}</strong>
                  </td>
                  <td>{workLocationOf(emp)}</td>
                  <td>{emp.jobTitle || '—'}</td>
                  <td>{formatMoney(emp.salary)}</td>
                  <td>{emp.daysWorked > 0 ? emp.daysWorked : monthDays}</td>
                  <td>{formatMoney(earnedSalary(emp, year, month))}</td>
                  <td>
                    <span className={`pay-badge pay-${emp.paymentMethod ?? 'cash'}`}>
                      {paymentMethodLabel(emp.paymentMethod)}
                    </span>
                  </td>
                  <td>{formatMoney(payrollById.get(emp.id)?.deductions ?? emp.deductions)}</td>
                  <td className="note-cell">{emp.deductionNote || '—'}</td>
                  <td>{formatMoney(payrollById.get(emp.id)?.advances ?? monthAdvances(emp, key))}</td>
                  <td>{formatMoney(remainingAdvances(emp, key))}</td>
                  <td>
                    <strong>{formatMoney(payrollById.get(emp.id)?.net ?? netSalary(emp, year, month, key))}</strong>
                  </td>
                  {DOC_FIELDS.map((field) => (
                    <td key={field.key}>
                      <ExpiryBadge dateValue={emp[field.key] ?? ''} />
                    </td>
                  ))}
                  <td>
                    <div className="hr-actions">
                      <button type="button" className="tiny" onClick={() => openEdit(emp)}>
                        تعديل
                      </button>
                      <button
                        type="button"
                        className="tiny danger"
                        onClick={() => removeEmployee(emp)}
                      >
                        حذف
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            {visible.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3}>المجموع</td>
                  <td>{formatMoney(grossSalaryTotal(visible))} ر.س</td>
                  <td />
                  <td>{formatMoney(earnedSalaryTotal(visible, year, month))} ر.س</td>
                  <td />
                  <td>{formatMoney(payroll.reduce((sum,r)=>sum+r.deductions,0))} ر.س</td>
                  <td />
                  <td>{formatMoney(payroll.reduce((sum,r)=>sum+r.advances,0))} ر.س</td>
                  <td />
                  <td>{formatMoney(payroll.reduce((sum,r)=>sum+r.net,0))} ر.س</td>
                  <td colSpan={5} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {visible.length === 0 && (
          <p className="hr-empty">
            {employees.length === 0
              ? 'لا يوجد موظفون بعد — اضغط «إضافة موظف» للبدء.'
              : 'لا توجد نتائج مطابقة للبحث.'}
          </p>
        )}
      </section>

      <section className="hr-sheet" aria-label="مسير الرواتب">
        <div className="hr-sheet-head"><h2>مسير رواتب {monthLabel(year, month)}</h2>
        <p>الصافي = الأساسي − الخصومات − قسط السلفة (بدون بدلات) · التصدير حسب الشهر والفرع المختار أعلاه ({branchScopeLabel}) · تكلفة العمالة: الوسيطاء {formatMoney(branchPayroll('wasita'))} ر.س · بيروت {formatMoney(branchPayroll('beirut'))} ر.س</p></div>
        <div className="hr-toolbar">
          <button type="button" onClick={() => exportExcel()}>تصدير Excel</button>
          <button type="button" onClick={() => exportPdf()}>تصدير PDF</button>
          <button type="button" onClick={() => exportCsv()}>تصدير CSV</button>
          {isFars && <button type="button" onClick={() => postPayroll('wasita')}>ترحيل رواتب الوسيطاء للمحاسبة</button>}
          {isFars && <button type="button" onClick={() => postPayroll('beirut')}>ترحيل رواتب بيروت للمحاسبة</button>}
        </div>
        <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>الفرع</th><th>الأساسي</th><th>الخصومات</th><th>قسط السلفة</th><th>متبقي السلف</th><th>الصافي</th><th>حالة الدفع</th><th>تاريخ الدفع</th><th>كشف فردي</th></tr></thead>
        <tbody>{payroll.map(r=>(<tr key={r.employee.id}><td><strong>{r.employee.name}</strong></td><td>{workLocationOf(r.employee)}</td><td>{formatMoney(r.basic)}</td>
          <td>{formatMoney(r.deductions)}</td><td>{formatMoney(r.advances)}</td><td>{formatMoney(remainingAdvances(r.employee, key))}</td><td><strong>{formatMoney(r.net)}</strong></td>
          <td><select value={r.employee.payStatus || 'unpaid'} onChange={e=>updateEmp(r.employee.id,{payStatus:e.target.value as 'paid'|'unpaid'})}><option value="unpaid">غير مدفوع</option><option value="paid">مدفوع</option></select></td>
          <td><input type="date" value={r.employee.payDate || ''} onChange={e=>updateEmp(r.employee.id,{payDate:e.target.value})} /></td>
          <td><div className="hr-actions">
            <button type="button" className="tiny" onClick={() => exportExcel([r], r.employee.name, r.employee.id)}>Excel</button>
            <button type="button" className="tiny" onClick={() => exportPdf([r], r.employee.name, r.employee.id)}>PDF</button>
            <button type="button" className="tiny" onClick={() => exportCsv([r], r.employee.name)}>CSV</button>
          </div></td></tr>))}</tbody>
        <tfoot><tr><td colSpan={6}>إجمالي الصافي</td><td>{formatMoney(payroll.reduce((s,r)=>s+r.net,0))} ر.س</td><td colSpan={3} /></tr></tfoot></table></div>
      </section>

      <TransactionsSection employees={employees} transactions={store.transactions ?? []} monthKeyValue={key}
        onChange={(transactions)=>setStore(prev=>({...prev,transactions}))}
        onAdvancePlan={(empId, plan)=>setStore(prev=>{const months: Record<string, Employee[]> = {}; for (const [mk,list] of Object.entries(prev.months)) { months[mk] = mk >= plan.startKey ? list.map(e=>e.id===empId && !(e.advancePlans??[]).some(pl=>pl.id===plan.id) ? {...e,advancePlans:[...(e.advancePlans??[]),plan]} : e) : list } return {...prev,months}})}
        onUpdatePlan={updateAdvancePlan} />
      <LeavesSection employees={employees} leaves={store.leaves ?? []} year={year}
        onChange={(leaves)=>setStore(prev=>({...prev,leaves}))} />

      <section className="hr-sheet" aria-label="تقارير الموارد البشرية">
        <div className="hr-sheet-head"><h2>تقارير</h2><p>تكلفة عمالة الشهر من المسير، ومستحقات نهاية الخدمة تقريبية فقط</p></div>
        <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>الفرع</th><th>سنوات الخدمة</th><th>نهاية خدمة تقريبية</th><th>رصيد الإجازة</th><th>المستخدم</th><th>المتبقي</th><th>العهدة</th></tr></thead>
        <tbody>{visible.map(emp=>{const used=usedLeaveDays(store.leaves??[],emp.id,year);return(<tr key={emp.id}><td><strong>{emp.name}</strong></td><td>{workLocationOf(emp)}</td><td>{serviceYears(emp)}</td><td>{formatMoney(endOfServiceApprox(emp))} ر.س</td><td>{emp.annualLeaveDays ?? 21}</td><td>{used}</td><td>{(emp.annualLeaveDays ?? 21)-used}</td><td className="note-cell">{emp.custody || '—'}</td></tr>)})}</tbody></table></div>
      </section>

      {editing && (
        <EmployeeDialog
          initial={editing}
          year={year}
          month={month}
          monthKeyValue={key}
          onCancel={() => setEditing(null)}
          onSave={saveEmployee}
        />
      )}
    </div>
  )
}

function ExpiryBadge({ dateValue }: { dateValue: string }) {
  const info = expiryInfo(dateValue)
  return (
    <div className={`expiry-badge tone-${info.tone}`}>
      <strong>{formatDateAr(dateValue)}</strong>
      <span>{info.label}</span>
    </div>
  )
}

function EmployeeDialog({
  initial,
  year,
  month,
  monthKeyValue,
  onCancel,
  onSave,
}: {
  initial: FormState
  year: number
  month: number
  monthKeyValue: string
  onCancel: () => void
  onSave: (form: FormState) => void
}) {
  const [form, setForm] = useState<FormState>({
    ...initial,
    advancePlans: initial.advancePlans ?? [],
    daysWorked: initial.daysWorked || 0,
  })
  const [draftAdvance, setDraftAdvance] = useState({ amount: 0, months: 1, note: '', approvedBy: '' })
  const monthDays = daysInMonth(year, month)
  const earned = earnedSalary(form, year, month)
  const installment = monthAdvances(form, monthKeyValue)
  const remaining = remainingAdvances(form, monthKeyValue)
  const net = netSalary(form, year, month, monthKeyValue)
  const isEdit = Boolean(initial.id)
  const plans = activeAdvancePlans(form, monthKeyValue)

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const addAdvance = () => {
    const amount = draftAdvance.amount
    const months = Math.max(1, Math.round(draftAdvance.months) || 1)
    if (amount <= 0) {
      window.alert('أدخل مبلغ السلفة')
      return
    }
    const plan: AdvancePlan = {
      id: `adv-${Date.now()}`,
      amount,
      months,
      startKey: monthKeyValue,
      note: draftAdvance.note.trim(),
      approvedBy: draftAdvance.approvedBy.trim(),
      status: 'active',
      pausedMonths: [],
      installmentOverrides: {},
      payments: [],
    }
    setField('advancePlans', [...(form.advancePlans ?? []), plan])
    setDraftAdvance({ amount: 0, months: 1, note: '', approvedBy: '' })
  }

  const removeAdvance = (id: string) => {
    setField(
      'advancePlans',
      (form.advancePlans ?? []).filter((plan) => plan.id !== id),
    )
  }

  return (
    <div className="hr-modal-backdrop" role="presentation" onClick={onCancel}>
      <form
        className="hr-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="hr-emp-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          onSave(form)
        }}
      >
        <h3 id="hr-emp-title">{isEdit ? 'تعديل موظف' : 'إضافة موظف'}</h3>

        <div className="hr-form-grid">
          <label>
            <span>اسم الموظف</span>
            <input
              value={form.name}
              onChange={(e) => setField('name', e.target.value)}
              required
              autoFocus
            />
          </label>
          <label>
            <span>المسمى الوظيفي</span>
            <input
              value={form.jobTitle}
              onChange={(e) => setField('jobTitle', e.target.value)}
              placeholder="مثال: شيف شاورما"
            />
          </label>
          <label>
            <span>الراتب الشهري الكامل</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.salary || ''}
              onChange={(e) => setField('salary', parseNum(e.target.value))}
            />
          </label>
          <label>
            <span>أيام الدوام هذا الشهر</span>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max={monthDays}
              step="1"
              value={form.daysWorked || ''}
              placeholder={`${monthDays} = الشهر كامل`}
              onChange={(e) => setField('daysWorked', parseNum(e.target.value))}
            />
            <small>
              فارغ أو 0 = الشهر كامل ({monthDays} يوم) · المستحق = الراتب ÷ {monthDays} × أيام الدوام
            </small>
          </label>
          <div className="hr-net-box">
            <span>الراتب المستحق</span>
            <strong>{formatMoney(earned)} ر.س</strong>
          </div>
          <label>
            <span>طريقة صرف الراتب</span>
            <select
              value={form.paymentMethod}
              onChange={(e) => setField('paymentMethod', e.target.value as SalaryPaymentMethod)}
              aria-label="طريقة صرف الراتب"
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method.id} value={method.id}>
                  {method.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>الخصومات</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={form.deductions || ''}
              onChange={(e) => setField('deductions', parseNum(e.target.value))}
            />
          </label>
          <label className="span-2">
            <span>ملاحظة سبب الخصم</span>
            <textarea
              rows={2}
              value={form.deductionNote}
              placeholder="مثال: غياب يومين، تأخير، خصم عهدة..."
              onChange={(e) => setField('deductionNote', e.target.value)}
            />
          </label>
          <label><span>الفرع</span>
            <select value={form.branch || ''} onChange={(e)=>setField('branch', e.target.value as Employee['branch'])}>
              <option value="">غير محدد</option><option value="wasita">فرع الوسيطاء</option><option value="beirut">فرع بيروت (الخزامى)</option>
            </select></label>
          <label><span>الجنسية</span><input value={form.nationality || ''} onChange={(e)=>setField('nationality', e.target.value)} /></label>
          <label><span>رقم الجوال</span><input dir="ltr" value={form.phone || ''} onChange={(e)=>setField('phone', e.target.value)} /></label>
          <label><span>تاريخ التعيين</span><input type="date" value={form.hireDate || ''} onChange={(e)=>setField('hireDate', e.target.value)} /></label>
          <label><span>رقم الإقامة</span><input dir="ltr" value={form.iqamaNumber || ''} onChange={(e)=>setField('iqamaNumber', e.target.value)} /></label>
          <label><span>رقم الشهادة الصحية</span><input dir="ltr" value={form.healthCertNumber || ''} onChange={(e)=>setField('healthCertNumber', e.target.value)} /></label>
          <label><span>رقم التأمين الطبي</span><input dir="ltr" value={form.insuranceNumber || ''} onChange={(e)=>setField('insuranceNumber', e.target.value)} /></label>
          <label><span>رقم جواز السفر</span><input dir="ltr" value={form.passportNumber || ''} onChange={(e)=>setField('passportNumber', e.target.value)} /></label>
          <label><span>انتهاء جواز السفر</span><input type="date" value={form.passportExpiry || ''} onChange={(e)=>setField('passportExpiry', e.target.value)} /></label>
          <label><span>نهاية العقد</span><input type="date" value={form.contractEnd || ''} onChange={(e)=>setField('contractEnd', e.target.value)} /></label>
          <label><span>نهاية فترة التجربة</span><input type="date" value={form.probationEnd || ''} onChange={(e)=>setField('probationEnd', e.target.value)} /></label>
          <label><span>رصيد الإجازة السنوية (يوم)</span><input type="number" min="0" step="1" value={form.annualLeaveDays ?? 21} onChange={(e)=>setField('annualLeaveDays', parseNum(e.target.value))} /></label>
          <label className="span-2"><span>عهدة الموظف (معدات/مفاتيح/زي)</span><textarea rows={2} value={form.custody || ''} onChange={(e)=>setField('custody', e.target.value)} /></label>
          <label className="span-2"><span>روابط المستندات (اختياري، رابط في كل سطر)</span><textarea rows={2} dir="ltr" value={form.docLinks || ''} onChange={(e)=>setField('docLinks', e.target.value)} /></label>
          <label className="span-2"><span>ملاحظات</span><textarea rows={2} value={form.notes || ''} onChange={(e)=>setField('notes', e.target.value)} /></label>
          <div className="hr-advance-box span-2">
            <h4>السلف والتقسيط</h4>
            <p>
              أدخل مبلغ السلفة وعدد الأشهر ليُخصم القسط من الراتب كل شهر. قسط هذا الشهر:{' '}
              <b>{formatMoney(installment)}</b> · المتبقي: <b>{formatMoney(remaining)}</b>
            </p>
            {plans.length > 0 && (
              <ul className="hr-advance-list">
                {plans.map((plan) => (
                  <li key={plan.id}>
                    <div>
                      <strong>{formatMoney(plan.amount)} ر.س</strong>
                      <span>
                        على {plan.months} شهر · قسط {formatMoney(planInstallment(plan, monthKeyValue))} ·
                        متبقي بعد قسط الشهر {formatMoney(planRemaining(plan, monthKeyValue))}
                        {plan.note ? ` · ${plan.note}` : ''}
                      </span>
                    </div>
                    <button type="button" className="tiny danger" onClick={() => removeAdvance(plan.id)}>
                      حذف
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="hr-advance-draft">
              <label>
                <span>مبلغ السلفة</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={draftAdvance.amount || ''}
                  onChange={(e) =>
                    setDraftAdvance((prev) => ({ ...prev, amount: parseNum(e.target.value) }))
                  }
                />
              </label>
              <label>
                <span>تقسيط على (شهر)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={draftAdvance.months || ''}
                  onChange={(e) =>
                    setDraftAdvance((prev) => ({
                      ...prev,
                      months: Math.max(1, parseNum(e.target.value) || 1),
                    }))
                  }
                />
              </label>
              <label>
                <span>اعتمدها</span>
                <input
                  value={draftAdvance.approvedBy}
                  placeholder="اسم المعتمد"
                  onChange={(e) => setDraftAdvance((prev) => ({ ...prev, approvedBy: e.target.value }))}
                />
              </label>
              <label>
                <span>ملاحظة</span>
                <input
                  value={draftAdvance.note}
                  placeholder="اختياري"
                  onChange={(e) => setDraftAdvance((prev) => ({ ...prev, note: e.target.value }))}
                />
              </label>
              <div className="hr-advance-preview">
                <span>
                  القسط الشهري:{' '}
                  <b>
                    {formatMoney(
                      draftAdvance.amount > 0
                        ? draftAdvance.amount / Math.max(1, draftAdvance.months)
                        : 0,
                    )}
                  </b>
                </span>
                <button type="button" onClick={addAdvance}>
                  إضافة السلفة
                </button>
              </div>
            </div>
          </div>
          <div className="hr-net-box">
            <span>صافي الراتب</span>
            <strong>{formatMoney(net)} ر.س</strong>
          </div>
          {(
            [
              ['iqamaExpiry', 'تاريخ انتهاء الإقامة'],
              ['healthCertExpiry', 'تاريخ انتهاء الشهادة الصحية'],
              ['medicalInsuranceExpiry', 'تاريخ انتهاء التأمين الطبي'],
            ] as [DocKey, string][]
          ).map(([key, label]) => (
            <label key={key}>
              <span>{label}</span>
              <input
                type="date"
                value={form[key] ?? ''}
                onChange={(e) => setField(key, e.target.value)}
              />
              <ExpiryPreview dateValue={form[key] ?? ''} />
            </label>
          ))}
        </div>

        <div className="hr-modal-actions">
          <button type="button" className="ghost" onClick={onCancel}>
            إلغاء
          </button>
          <button type="submit">{isEdit ? 'حفظ التعديل' : 'إضافة الموظف'}</button>
        </div>
      </form>
    </div>
  )
}

function ExpiryPreview({ dateValue }: { dateValue: string }) {
  const info = expiryInfo(dateValue)
  if (info.tone === 'empty') return null
  return <small className={`tone-${info.tone as ExpiryTone}`}>{info.label}</small>
}

export default HrApp

function TransactionsSection({ employees, transactions, monthKeyValue, onChange, onAdvancePlan, onUpdatePlan }: {
  employees: Employee[]; transactions: HrTransaction[]; monthKeyValue: string
  onChange: (t: HrTransaction[]) => void; onAdvancePlan: (empId: string, plan: AdvancePlan) => void
  onUpdatePlan: (empId: string, planId: string, patch: (plan: AdvancePlan) => AdvancePlan) => void
}) {
  const [draft, setDraft] = useState({ employeeId: '', kind: 'advance' as 'advance'|'deduction', amount: 0, date: `${monthKeyValue}-01`, reason: '', approvedBy: '', repaymentMethod: 'خصم من الراتب', status: 'نشطة', months: 1 })
  const planOf = (t: HrTransaction) => employees.find(e => e.id === t.employeeId)?.advancePlans?.find(pl => pl.id === `adv-${t.id}`)
  const add = () => {
    const emp = employees.find(e => e.id === draft.employeeId) || employees[0]
    if (!emp || draft.amount <= 0) { window.alert('اختر الموظف وأدخل المبلغ'); return }
    if (draft.kind === 'deduction' && !draft.reason.trim()) { window.alert('أدخل سبب الخصم — الخصم بدون سبب يظهر في التنبيهات'); return }
    const status = draft.kind === 'deduction' ? (draft.status === 'قيد الاعتماد' ? 'قيد الاعتماد' : 'معتمد') : 'نشطة'
    const tx: HrTransaction = { ...draft, status, id: `tx-${Date.now()}`, employeeId: emp.id, employeeName: emp.name, branch: emp.branch || '' }
    if (draft.kind === 'advance') {
      onAdvancePlan(emp.id, { id: `adv-${tx.id}`, amount: draft.amount, months: Math.max(1, draft.months), startKey: draft.date.slice(0,7), note: draft.reason, approvedBy: draft.approvedBy, status: 'active', pausedMonths: [], installmentOverrides: {}, payments: [] })
    }
    onChange([tx, ...transactions])
    setDraft(d => ({ ...d, amount: 0, reason: '' }))
  }
  const setStatus = (t: HrTransaction, status: string) => {
    onChange(transactions.map(x => x.id === t.id ? { ...x, status } : x))
    if (t.kind === 'advance') {
      onUpdatePlan(t.employeeId, `adv-${t.id}`, (pl) => ({ ...pl, status: status === 'ملغاة' ? 'cancelled' : status === 'مسددة' ? 'settled' : 'active' }))
    }
  }
  const removeTx = (t: HrTransaction) => {
    if (!window.confirm('حذف هذا السجل؟ سيتوقف احتسابه في الرواتب.')) return
    onChange(transactions.filter(x => x.id !== t.id))
    if (t.kind === 'advance') onUpdatePlan(t.employeeId, `adv-${t.id}`, (pl) => ({ ...pl, status: 'cancelled' }))
  }
  const togglePause = (t: HrTransaction) => {
    onUpdatePlan(t.employeeId, `adv-${t.id}`, (pl) => {
      const paused = pl.pausedMonths ?? []
      return { ...pl, pausedMonths: paused.includes(monthKeyValue) ? paused.filter(k => k !== monthKeyValue) : [...paused, monthKeyValue] }
    })
  }
  const adjustInstallment = (t: HrTransaction) => {
    const plan = planOf(t)
    const current = plan ? planState(plan, monthKeyValue).installment : 0
    const raw = window.prompt(`قسط شهر ${monthKeyValue} الجديد (الحالي ${current}) — يمدّد أو يقصّر مدة السداد تلقائيًا`, String(current))
    if (raw === null) return
    const value = parseNum(raw)
    if (value < 0) { window.alert('أدخل مبلغًا صحيحًا'); return }
    onUpdatePlan(t.employeeId, `adv-${t.id}`, (pl) => ({ ...pl, installmentOverrides: { ...(pl.installmentOverrides ?? {}), [monthKeyValue]: value }, pausedMonths: (pl.pausedMonths ?? []).filter(k => k !== monthKeyValue) }))
  }
  const recordPayment = (t: HrTransaction) => {
    const raw = window.prompt('مبلغ سداد إضافي اليوم (فوق قسط الشهر)', '')
    if (raw === null) return
    const value = parseNum(raw)
    if (value <= 0) { window.alert('أدخل مبلغًا صحيحًا'); return }
    const today = new Date()
    const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`
    onUpdatePlan(t.employeeId, `adv-${t.id}`, (pl) => ({ ...pl, payments: [...(pl.payments ?? []), { id: `pay-${Date.now()}`, date, amount: value, note: 'سداد إضافي' }] }))
  }
  return (
    <section className="hr-sheet" aria-label="السلف والخصومات الموثقة">
      <div className="hr-sheet-head"><h2>الخصومات والسلفيات</h2><p>كل خصم بسجل مستقل (تاريخ وسبب ومن اعتمده وحالة) ويُخصم من راتب شهره · السلفة تُقسّط شهريًا ويظهر قسط الشهر والمتبقي بعد القسط، مع إيقاف أو تعديل قسط شهر وسجل سداد إضافي</p></div>
      <div className="hr-toolbar">
        <select value={draft.employeeId} onChange={e=>setDraft({...draft,employeeId:e.target.value})} aria-label="الموظف"><option value="">اختر الموظف</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name} — {workLocationOf(e)}</option>)}</select>
        <select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value as 'advance'|'deduction'})}><option value="advance">سلفة</option><option value="deduction">خصم</option></select>
        <input type="number" min="0" step="0.01" placeholder="المبلغ" value={draft.amount||''} onChange={e=>setDraft({...draft,amount:parseNum(e.target.value)})} />
        <input type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})} />
        <input placeholder={draft.kind === 'deduction' ? 'سبب الخصم (إلزامي)' : 'السبب / ملاحظة'} value={draft.reason} onChange={e=>setDraft({...draft,reason:e.target.value})} />
        <input placeholder="اعتمده" value={draft.approvedBy} onChange={e=>setDraft({...draft,approvedBy:e.target.value})} />
        {draft.kind === 'advance' && <input placeholder="طريقة السداد" value={draft.repaymentMethod} onChange={e=>setDraft({...draft,repaymentMethod:e.target.value})} />}
        {draft.kind === 'advance' && <input type="number" min="1" step="1" title="عدد أشهر التقسيط" value={draft.months||''} onChange={e=>setDraft({...draft,months:Math.max(1,parseNum(e.target.value)||1)})} />}
        {draft.kind === 'deduction' && <select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}><option>معتمد</option><option>قيد الاعتماد</option></select>}
        <button type="button" onClick={add}>إضافة</button>
      </div>
      {draft.kind === 'advance' && draft.amount > 0 && <p className="hr-empty">القسط الشهري: {formatMoney(draft.amount / Math.max(1, draft.months))} ر.س على {Math.max(1, draft.months)} شهر</p>}
      <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>النوع</th><th>المبلغ</th><th>قسط هذا الشهر</th><th>المتبقي بعد القسط</th><th>التاريخ</th><th>السبب</th><th>اعتمده</th><th>الحالة</th><th>إجراءات</th></tr></thead>
      <tbody>{transactions.map(t=>{const plan = t.kind === 'advance' ? planOf(t) : undefined; const st = plan ? planState(plan, monthKeyValue) : null; const paused = plan?.pausedMonths?.includes(monthKeyValue); return (
        <tr key={t.id}><td>{t.employeeName}</td><td>{t.kind==='advance'?`سلفة على ${t.months || 1} شهر`:'خصم'}</td><td>{formatMoney(t.amount)}</td>
        <td>{st ? formatMoney(st.installment) : '—'}</td><td>{st ? formatMoney(st.remainingAfter) : '—'}</td>
        <td>{formatDateAr(t.date)}</td><td className="note-cell">{t.reason||'—'}{plan && (plan.payments ?? []).length > 0 ? <div>سداد إضافي: {(plan.payments ?? []).map(x=>`${x.date}: ${formatMoney(x.amount)}`).join(' · ')}</div> : null}</td><td>{t.approvedBy || '—'}</td>
        <td><select value={t.status} onChange={e=>setStatus(t,e.target.value)}>
          {t.kind === 'advance' ? <><option>نشطة</option><option>مسددة</option><option>ملغاة</option></> : <><option>معتمد</option><option>قيد الاعتماد</option><option>ملغي</option><option>نشطة</option></>}
        </select></td>
        <td><div className="hr-actions">
          {t.kind === 'advance' && plan && <>
            <button type="button" className="tiny" onClick={()=>togglePause(t)}>{paused ? 'استئناف قسط الشهر' : 'إيقاف قسط الشهر'}</button>
            <button type="button" className="tiny" onClick={()=>adjustInstallment(t)}>تعديل قسط الشهر</button>
            <button type="button" className="tiny" onClick={()=>recordPayment(t)}>سداد إضافي</button>
          </>}
          <button type="button" className="tiny danger" onClick={()=>removeTx(t)}>حذف</button>
        </div></td></tr>)})}</tbody></table></div>
      {transactions.length===0 && <p className="hr-empty">لا خصومات أو سلفيات موثقة بعد.</p>}
    </section>
  )
}

function LeavesSection({ employees, leaves, year, onChange }: {
  employees: Employee[]; leaves: LeaveRecord[]; year: number; onChange: (l: LeaveRecord[]) => void
}) {
  const [draft, setDraft] = useState({ employeeId: '', from: '', to: '', type: 'سنوية', status: 'معتمدة' })
  const add = () => {
    const emp = employees.find(e => e.id === draft.employeeId) || employees[0]
    const days = leaveDays(draft.from, draft.to)
    if (!emp || days <= 0) { window.alert('اختر الموظف وتاريخي الإجازة'); return }
    onChange([{ ...draft, id: `leave-${Date.now()}`, employeeId: emp.id, employeeName: emp.name, days }, ...leaves])
  }
  return (
    <section className="hr-sheet" aria-label="الإجازات">
      <div className="hr-sheet-head"><h2>الإجازات {year}</h2><p>رصيد ومستخدم ومتبقٍ في قسم التقارير، دون حضور وانصراف</p></div>
      <div className="hr-toolbar">
        <select value={draft.employeeId} onChange={e=>setDraft({...draft,employeeId:e.target.value})} aria-label="الموظف"><option value="">اختر الموظف</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name} — {workLocationOf(e)}</option>)}</select>
        <input type="date" value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})} aria-label="من" />
        <input type="date" value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})} aria-label="إلى" />
        <select value={draft.type} onChange={e=>setDraft({...draft,type:e.target.value})}><option>سنوية</option><option>مرضية</option><option>بدون راتب</option><option>أخرى</option></select>
        <select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}><option>معتمدة</option><option>قيد الطلب</option><option>مرفوضة</option></select>
        <button type="button" onClick={add}>إضافة إجازة</button>
      </div>
      <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>الموظف</th><th>من</th><th>إلى</th><th>الأيام</th><th>النوع</th><th>الحالة</th><th>إجراءات</th></tr></thead>
      <tbody>{leaves.map(l=>(<tr key={l.id}><td>{l.employeeName}</td><td>{formatDateAr(l.from)}</td><td>{formatDateAr(l.to)}</td><td>{l.days}</td><td>{l.type}</td><td>{l.status}</td>
        <td><button type="button" className="tiny danger" onClick={()=>{if(window.confirm('حذف الإجازة؟'))onChange(leaves.filter(x=>x.id!==l.id))}}>حذف</button></td></tr>))}</tbody></table></div>
      {leaves.length===0 && <p className="hr-empty">لا إجازات مسجلة بعد.</p>}
    </section>
  )
}
