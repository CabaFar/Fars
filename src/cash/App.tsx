import { useEffect, useState } from 'react'
import {
  ARABIC_DAYS,
  dateKeyFromParts,
  daysInMonth,
  formatMoney,
  normalizeCashDay,
  sumField,
  type BranchId,
  type CashAppData,
  type CashDay,
  type CashMoneyField,
} from './types'
import { BackupBar } from '../BackupBar'
import { getBrand, isSingleBranch, visibleBranches } from '../brand'
import { loadCashData, saveCashData } from './storage'

function todayParts() {
  const d = new Date()
  return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() }
}

function CashApp() {
  const now = todayParts()
  const [data, setData] = useState<CashAppData>(() => loadCashData())
  const [year, setYear] = useState(now.year)
  const [month, setMonth] = useState(now.month)
  const [selectedDay, setSelectedDay] = useState(
    Math.min(now.day, daysInMonth(now.year, now.month)),
  )
  const [savedFlash, setSavedFlash] = useState(false)

  const totalDays = daysInMonth(year, month)
  const key = dateKeyFromParts(year, month, selectedDay)
  const weekday = ARABIC_DAYS[new Date(year, month, selectedDay).getDay()]
  const monthLabel = new Intl.DateTimeFormat('ar-SA', { month: 'long', year: 'numeric' }).format(
    new Date(year, month, 1),
  )

  useEffect(() => {
    saveCashData(data)
    setSavedFlash(true)
    const t = window.setTimeout(() => setSavedFlash(false), 1200)
    return () => window.clearTimeout(t)
  }, [data])

  useEffect(() => {
    const max = daysInMonth(year, month)
    if (selectedDay > max) setSelectedDay(max)
  }, [year, month, selectedDay])

  const updateDay = (branchId: BranchId, field: CashMoneyField, value: number) => {
    setData((prev) => ({
      ...prev,
      [branchId]: {
        ...prev[branchId],
        [key]: {
          ...normalizeCashDay(prev[branchId][key]),
          [field]: value,
        },
      },
    }))
  }

  const updateExpenseNote = (branchId: BranchId, value: string) => {
    setData((prev) => ({
      ...prev,
      [branchId]: {
        ...prev[branchId],
        [key]: {
          ...normalizeCashDay(prev[branchId][key]),
          expenseNote: value,
        },
      },
    }))
  }

  const parseNum = (raw: string) => {
    const n = Number(raw.replace(/,/g, ''))
    return Number.isFinite(n) ? n : 0
  }

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1)
    setYear(next.getFullYear())
    setMonth(next.getMonth())
  }

  const goToday = () => {
    const t = todayParts()
    setYear(t.year)
    setMonth(t.month)
    setSelectedDay(t.day)
  }

  const wasitaDay = normalizeCashDay(data.wasita[key])
  const beirutDay = normalizeCashDay(data.beirut[key])

  const wasitaCashTotal = sumField(data.wasita, 'cash', year, month)
  const beirutCashTotal = sumField(data.beirut, 'cash', year, month)
  const wasitaExpenseTotal = sumField(data.wasita, 'cashExpense', year, month)
  const beirutExpenseTotal = sumField(data.beirut, 'cashExpense', year, month)
  const grandCash = wasitaCashTotal + beirutCashTotal
  const grandExpense = wasitaExpenseTotal + beirutExpenseTotal

  const singleBranch = isSingleBranch()
  const branches = visibleBranches()
  const dayCash = singleBranch ? wasitaDay.cash : wasitaDay.cash + beirutDay.cash
  const dayExpense = singleBranch
    ? wasitaDay.cashExpense
    : wasitaDay.cashExpense + beirutDay.cashExpense
  const dayNet = dayCash - dayExpense
  const monthCash = singleBranch ? wasitaCashTotal : grandCash
  const monthExpense = singleBranch ? wasitaExpenseTotal : grandExpense
  const monthNet = monthCash - monthExpense

  const hasDayData = (day: number) => {
    const k = dateKeyFromParts(year, month, day)
    const w = normalizeCashDay(data.wasita[k])
    const b = normalizeCashDay(data.beirut[k])
    const wasitaFilled =
      w.cash !== 0 || w.cashExpense !== 0 || w.expenseNote.trim()
    if (singleBranch) return Boolean(wasitaFilled)
    return Boolean(
      wasitaFilled || b.cash !== 0 || b.cashExpense !== 0 || b.expenseNote.trim(),
    )
  }

  return (
    <div className="cash-app">
      <div className="cash-bg" aria-hidden />
      <div className="cash-orb" aria-hidden />

      <header className="cash-top">
        <div className="cash-brand">
          <span className="cash-mark" aria-hidden />
          <div>
            <h1>{getBrand().titles.cash}</h1>
            <p>
              {singleBranch
                ? `كل الأشهر · ${getBrand().name} · ${monthLabel}`
                : `كل الأشهر · فرع الوسيطاء وفرع بيروت · ${monthLabel}`}
            </p>
          </div>
        </div>
        <nav className="cash-links" aria-label="صفحات النظام">
          <a href="./">المحاسبة</a>
          <a className="current" href="./cash.html">
            الكاش
          </a>
          <a href="./inventory.html">المخزون</a>
          <a href="./hr.html">الموارد البشرية</a>
          {!singleBranch && <a href="./invoices.html">الفواتير</a>}
          <a href="./delivery.html">تطبيقات التوصيل</a>
          <a href="./quality.html">الجودة والصيانة</a>
          <a href="./offers.html">العروض والأكواد</a>
        </nav>
        <div className={`cash-save ${savedFlash ? 'on' : ''}`}>
          {savedFlash ? 'تم الحفظ' : 'حفظ تلقائي'}
        </div>
      </header>

      <BackupBar />

      <section className="cash-kpis" aria-label="ملخص الكاش">
        <article>
          <span>{singleBranch ? `الكاش — ${monthLabel}` : `كاش الوسيطاء — ${monthLabel}`}</span>
          <strong className="in">{formatMoney(wasitaCashTotal)}</strong>
        </article>
        {!singleBranch && (
        <article>
          <span>كاش بيروت — {monthLabel}</span>
          <strong className="in">{formatMoney(beirutCashTotal)}</strong>
        </article>
        )}
        <article>
          <span>مصروفات الكاش</span>
          <strong className="out">{formatMoney(monthExpense)}</strong>
        </article>
        <article className="accent">
          <span>صافي الكاش</span>
          <strong className={monthNet >= 0 ? 'in' : 'out'}>{formatMoney(monthNet)}</strong>
        </article>
      </section>

      <section className="cash-day-panel">
        <div className="cash-day-head">
          <div>
            <h2>
              يوم {selectedDay} — {weekday} · {monthLabel}
            </h2>
            <p>صافي اليوم: {formatMoney(dayNet)}</p>
          </div>
          <div className="cash-month-nav">
            <button type="button" onClick={() => shiftMonth(-1)} aria-label="الشهر السابق">
              ›
            </button>
            <strong>{monthLabel}</strong>
            <button type="button" onClick={() => shiftMonth(1)} aria-label="الشهر التالي">
              ‹
            </button>
            <button type="button" className="ghost" onClick={goToday}>
              اليوم
            </button>
          </div>
        </div>
        <div className="cash-day-grid" role="listbox" aria-label="أيام الشهر">
          {Array.from({ length: totalDays }, (_, i) => i + 1).map((day) => {
            const isToday = day === now.day && month === now.month && year === now.year
            return (
              <button
                key={day}
                type="button"
                role="option"
                aria-selected={selectedDay === day}
                className={[
                  'cash-day-btn',
                  selectedDay === day ? 'selected' : '',
                  hasDayData(day) ? 'filled' : '',
                  isToday ? 'today' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setSelectedDay(day)}
              >
                {day}
              </button>
            )
          })}
        </div>
      </section>

      <section className="cash-entry">
        <h3>تسجيل اليوم — الكاش ومصروفات الكاش</h3>
        <div className={`cash-cards${singleBranch ? ' single' : ''}`}>
          {branches.map((branch) => {
            const day: CashDay = branch.id === 'wasita' ? wasitaDay : beirutDay
            const net = day.cash - day.cashExpense
            return (
              <article key={branch.id} className="cash-card">
                {!singleBranch && <h4>{branch.name}</h4>}
                <label className="cash-field">
                  <span>الكاش</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={day.cash || ''}
                    placeholder="0"
                    onChange={(e) => updateDay(branch.id, 'cash', parseNum(e.target.value))}
                  />
                </label>
                <label className="cash-field expense">
                  <span>مصروفات من الكاش</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={day.cashExpense || ''}
                    placeholder="0"
                    onChange={(e) =>
                      updateDay(branch.id, 'cashExpense', parseNum(e.target.value))
                    }
                  />
                </label>
                <label className="cash-field note">
                  <span>ملاحظات المصروف — فيما صُرفت</span>
                  <textarea
                    rows={3}
                    value={day.expenseNote}
                    placeholder="مثال: شراء خضار، غاز، صيانة..."
                    onChange={(e) => updateExpenseNote(branch.id, e.target.value)}
                  />
                </label>
                <div className="cash-net">
                  <span>{singleBranch ? 'صافي اليوم' : 'صافي الفرع اليوم'}</span>
                  <strong className={net >= 0 ? 'in' : 'out'}>{formatMoney(net)}</strong>
                </div>
              </article>
            )
          })}
        </div>

        {!singleBranch && (
        <div className="cash-day-sum">
          <div>
            <span>كاش الفرعين</span>
            <strong className="in">{formatMoney(dayCash)}</strong>
          </div>
          <div>
            <span>مصروف الفرعين</span>
            <strong className="out">{formatMoney(dayExpense)}</strong>
          </div>
          <div>
            <span>صافي الفرعين</span>
            <strong className={dayNet >= 0 ? 'in' : 'out'}>{formatMoney(dayNet)}</strong>
          </div>
        </div>
        )}
      </section>

      <section className="cash-ledger">
        <h3>سجل الشهر — {monthLabel}</h3>
        <div className="cash-table-wrap">
          <table>
            <thead>
              <tr>
                <th>اليوم</th>
                <th>اليوم الأسبوعي</th>
                {singleBranch ? (
                  <>
                    <th>الكاش</th>
                    <th>المصروف</th>
                    <th>الملاحظات</th>
                    <th>الصافي</th>
                  </>
                ) : (
                  <>
                    <th>كاش الوسيطاء</th>
                    <th>مصروف الوسيطاء</th>
                    <th>ملاحظات الوسيطاء</th>
                    <th>كاش بيروت</th>
                    <th>مصروف بيروت</th>
                    <th>ملاحظات بيروت</th>
                    <th>صافي الفرعين</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: totalDays }, (_, i) => i + 1).map((day) => {
                const k = dateKeyFromParts(year, month, day)
                const w = normalizeCashDay(data.wasita[k])
                const b = normalizeCashDay(data.beirut[k])
                const net = singleBranch
                  ? w.cash - w.cashExpense
                  : w.cash + b.cash - w.cashExpense - b.cashExpense
                const wd = ARABIC_DAYS[new Date(year, month, day).getDay()]
                return (
                  <tr
                    key={day}
                    className={selectedDay === day ? 'selected' : ''}
                    onClick={() => setSelectedDay(day)}
                  >
                    <td>{day}</td>
                    <td>{wd}</td>
                    <td className={w.cash > 0 ? 'in' : ''}>{formatMoney(w.cash)}</td>
                    <td className={w.cashExpense > 0 ? 'out' : ''}>
                      {formatMoney(w.cashExpense)}
                    </td>
                    <td className="note-cell">{w.expenseNote || '—'}</td>
                    {!singleBranch && (
                      <>
                        <td className={b.cash > 0 ? 'in' : ''}>{formatMoney(b.cash)}</td>
                        <td className={b.cashExpense > 0 ? 'out' : ''}>
                          {formatMoney(b.cashExpense)}
                        </td>
                        <td className="note-cell">{b.expenseNote || '—'}</td>
                      </>
                    )}
                    <td className={net >= 0 ? 'in' : 'out'}>{formatMoney(net)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>المجموع</td>
                <td>{formatMoney(wasitaCashTotal)}</td>
                <td>{formatMoney(wasitaExpenseTotal)}</td>
                <td />
                {!singleBranch && (
                  <>
                    <td>{formatMoney(beirutCashTotal)}</td>
                    <td>{formatMoney(beirutExpenseTotal)}</td>
                    <td />
                  </>
                )}
                <td className={monthNet >= 0 ? 'in' : 'out'}>{formatMoney(monthNet)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <footer className="cash-footer">
        صفحة مستقلة لسجل الكاش لكل الأشهر · البيانات تُحفظ على هذا الجهاز فقط
      </footer>
    </div>
  )
}

export default CashApp
