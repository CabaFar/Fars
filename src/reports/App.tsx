import { useMemo, useState } from 'react'
import { loadData } from '../storage'
import { loadStore } from '../invoices/storage'
import { formatMoney } from '../types'
import { TAX_LABEL } from '../invoices/types'
import { effectiveStatus } from '../invoices/logic'
import { branchName, buildReport, type Report, type ReportBranch } from './logic'
import { makeXlsx, type Sheet } from './xlsx'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function sheetsOf(r: Report): Sheet[] {
  return [
    { name: 'ملخص', rows: [
      ['تقرير شاورما بسيط', `من ${r.from} إلى ${r.to}`],
      ['الفرع', 'المبيعات', 'المصروفات', 'الصافي', 'التطبيقات', 'الكاش'],
      ...r.summaries.map((s) => [branchName(s.branch), s.sales, s.expenses, s.net, s.apps, s.cash]),
      ['الإجمالي', r.totalSales, r.totalExpenses, r.net, '', ''],
      [], ['أكبر المصروفات', 'القسم', 'المبلغ'],
      ...r.topExpenses.map((t) => [t.item, t.section, t.amount]),
    ] },
    { name: 'يومي', rows: [
      ['التاريخ', 'الفرع', 'الجهاز', 'المبيعات', 'التطبيقات', 'الكاش', 'المصروفات', 'الصافي'],
      ...r.daily.map((d) => [d.date, branchName(d.branch), d.device, d.sales, d.apps, d.cash, d.expenses, d.net]),
    ] },
    { name: 'بنود المصروفات', rows: [
      ['التاريخ', 'الفرع', 'القسم', 'البند', 'المبلغ'],
      ...r.expenseRows.map((e) => [e.date, branchName(e.branch), e.section, e.item, e.amount]),
    ] },
    { name: 'ضريبة', rows: [
      ['الحالة', 'العدد', 'قبل الضريبة', 'الضريبة', 'الإجمالي'],
      ...r.taxGroups.map((g) => [TAX_LABEL[g.status], g.count, g.exVat, g.vat, g.total]),
      ['ضريبة المدخلات الصالحة', '', '', r.inputVat, ''],
      [], ['التاريخ', 'الفرع', 'المورد', 'رقم الفاتورة', 'قبل الضريبة', 'الضريبة', 'الإجمالي', 'الحالة'],
      ...r.invoices.map((i) => [i.date, branchName(i.branch), i.supplier, i.invoiceNo, i.amountExVat, i.vat, i.total, TAX_LABEL[effectiveStatus(i)]]),
    ] },
  ]
}

function printPdf(r: Report) {
  const m = (n: number) => formatMoney(n)
  const table = (head: string[], rows: string[][]) =>
    `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير شاورما بسيط ${r.from} ${r.to}</title>
<style>body{font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;margin:24px;color:#111}h1{font-size:20px}h2{font-size:15px;margin:20px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #bbb;padding:5px 7px;text-align:right}th{background:#eee}.kpis{display:flex;gap:16px;font-size:14px}</style></head><body>
<h1>تقرير شاورما بسيط — من ${r.from} إلى ${r.to}</h1>
<div class="kpis"><span>المبيعات: <b>${m(r.totalSales)}</b></span><span>المصروفات: <b>${m(r.totalExpenses)}</b></span><span>الصافي: <b>${m(r.net)}</b></span><span>ضريبة المدخلات: <b>${m(r.inputVat)}</b></span></div>
<h2>ملخص الفروع</h2>${table(['الفرع', 'المبيعات', 'المصروفات', 'الصافي', 'التطبيقات', 'الكاش'], r.summaries.map((s) => [branchName(s.branch), m(s.sales), m(s.expenses), m(s.net), m(s.apps), m(s.cash)]))}
<h2>أكبر المصروفات</h2>${table(['البند', 'القسم', 'المبلغ'], r.topExpenses.map((t) => [t.item, t.section, m(t.amount)]))}
<h2>التفصيل اليومي</h2>${table(['التاريخ', 'الفرع', 'الجهاز', 'المبيعات', 'التطبيقات', 'الكاش', 'المصروفات', 'الصافي'], r.daily.map((d) => [d.date, branchName(d.branch), m(d.device), m(d.sales), m(d.apps), m(d.cash), m(d.expenses), m(d.net)]))}
<h2>بنود المصروفات</h2>${table(['التاريخ', 'الفرع', 'القسم', 'البند', 'المبلغ'], r.expenseRows.map((e) => [e.date, branchName(e.branch), e.section, e.item, m(e.amount)]))}
<h2>الضريبة</h2>${table(['الحالة', 'العدد', 'قبل الضريبة', 'الضريبة', 'الإجمالي'], r.taxGroups.map((g) => [TAX_LABEL[g.status], String(g.count), m(g.exVat), m(g.vat), m(g.total)]))}
</body></html>`
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'; frame.style.width = '0'; frame.style.height = '0'; frame.style.border = '0'
  document.body.appendChild(frame)
  const doc = frame.contentWindow!.document
  doc.open(); doc.write(html); doc.close()
  frame.contentWindow!.focus()
  setTimeout(() => { frame.contentWindow!.print(); setTimeout(() => frame.remove(), 1000) }, 300)
}

export default function App() {
  const now = new Date()
  const [from, setFrom] = useState(iso(new Date(now.getFullYear(), now.getMonth(), 1)))
  const [to, setTo] = useState(iso(now))
  const [branch, setBranch] = useState<ReportBranch>('all')
  const report = useMemo(() => buildReport(loadData(), loadStore().invoices, from, to, branch), [from, to, branch])
  const invalid = !from || !to || from > to

  const downloadXlsx = () => {
    const blob = makeXlsx(sheetsOf(report))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `تقرير-بسيط-${from}-${to}.xlsx`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-mark" aria-hidden /><div>
          <h1>شاورما بسيط — التقارير</h1><p>PDF وإكسل لأي فترة</p>
        </div></div>
        <nav className="site-nav" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a><a href="./cash.html">الكاش</a>
          <a href="./invoices.html">الفواتير</a><a href="./delivery.html">تطبيقات التوصيل</a>
          <a className="current" href="./reports.html">التقارير</a>
        </nav>
      </header>

      <section className="reports-controls">
        <label>من تاريخ<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>إلى تاريخ<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>الفرع
          <select value={branch} onChange={(e) => setBranch(e.target.value as ReportBranch)}>
            <option value="all">الكل</option>
            <option value="wasita">الوسيطاء</option>
            <option value="beirut">بيروت (الخزامى)</option>
          </select>
        </label>
        <button type="button" className="ghost" onClick={() => { setFrom(iso(new Date(now.getFullYear(), now.getMonth(), 1))); setTo(iso(new Date())) }}>من أول الشهر حتى اليوم</button>
        <button type="button" className="ghost" onClick={() => { setFrom(iso(new Date())); setTo(iso(new Date())) }}>اليوم فقط</button>
        <button type="button" disabled={invalid} onClick={() => printPdf(report)}>تنزيل PDF</button>
        <button type="button" disabled={invalid} onClick={downloadXlsx}>تنزيل إكسل</button>
      </section>
      {invalid && <p className="reports-error">اختر فترة صحيحة: تاريخ البداية قبل النهاية أو يساويها.</p>}

      {!invalid && <>
        <section className="kpi-row four" aria-label="ملخص الفترة">
          <article className="kpi"><span>المبيعات</span><strong className="pos">{formatMoney(report.totalSales)}</strong></article>
          <article className="kpi"><span>المصروفات</span><strong className="neg">{formatMoney(report.totalExpenses)}</strong></article>
          <article className="kpi accent"><span>الصافي</span><strong>{formatMoney(report.net)}</strong></article>
          <article className="kpi"><span>ضريبة المدخلات الصالحة</span><strong>{formatMoney(report.inputVat)}</strong></article>
        </section>

        <section className="reports-table"><h2>ملخص الفروع</h2>
          <table><thead><tr><th>الفرع</th><th>المبيعات</th><th>المصروفات</th><th>الصافي</th><th>التطبيقات</th><th>الكاش</th></tr></thead>
          <tbody>{report.summaries.map((s) => <tr key={s.branch}><td>{branchName(s.branch)}</td><td>{formatMoney(s.sales)}</td><td>{formatMoney(s.expenses)}</td><td>{formatMoney(s.net)}</td><td>{formatMoney(s.apps)}</td><td>{formatMoney(s.cash)}</td></tr>)}</tbody></table>
        </section>

        <section className="reports-table"><h2>أكبر المصروفات</h2>
          <table><thead><tr><th>البند</th><th>القسم</th><th>المبلغ</th></tr></thead>
          <tbody>{report.topExpenses.map((t) => <tr key={`${t.section}-${t.item}`}><td>{t.item}</td><td>{t.section}</td><td>{formatMoney(t.amount)}</td></tr>)}</tbody></table>
        </section>

        <section className="reports-table"><h2>الضريبة ({report.invoices.length} فاتورة)</h2>
          <table><thead><tr><th>الحالة</th><th>العدد</th><th>قبل الضريبة</th><th>الضريبة</th><th>الإجمالي</th></tr></thead>
          <tbody>{report.taxGroups.map((g) => <tr key={g.status}><td>{TAX_LABEL[g.status]}</td><td>{g.count}</td><td>{formatMoney(g.exVat)}</td><td>{formatMoney(g.vat)}</td><td>{formatMoney(g.total)}</td></tr>)}</tbody></table>
        </section>
      </>}
    </div>
  )
}
