import type { AppData, BranchId } from '../types'
import { EXPENSE_SECTIONS, expenseFieldList, normalizeSalesDay, sumExpenseDay, totalWithApps } from '../types'
import type { InvoiceRecord, TaxStatus } from '../invoices/types'
import { effectiveStatus } from '../invoices/logic'

export type ReportBranch = 'all' | BranchId
export const r2 = (n: number) => Math.round(n * 100) / 100
export const branchName = (b: BranchId) => (b === 'wasita' ? 'الوسيطاء' : 'بيروت (الخزامى)')

export function datesInRange(from: string, to: string): string[] {
  if (!from || !to || from > to) return []
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  while (d <= end && out.length < 366) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

export type BranchSummary = { branch: BranchId; sales: number; expenses: number; net: number; apps: number; cash: number }
export type DailyRow = { date: string; branch: BranchId; sales: number; expenses: number; net: number; apps: number; cash: number; device: number }
export type ExpenseRow = { date: string; branch: BranchId; section: string; item: string; amount: number }
export type TaxGroup = { status: TaxStatus; count: number; exVat: number; vat: number; total: number }
export type Report = {
  from: string; to: string; branch: ReportBranch
  summaries: BranchSummary[]; totalSales: number; totalExpenses: number; net: number
  daily: DailyRow[]; expenseRows: ExpenseRow[]
  topExpenses: { item: string; section: string; amount: number }[]
  invoices: InvoiceRecord[]; taxGroups: TaxGroup[]; inputVat: number
}

export function buildReport(data: AppData, invoices: InvoiceRecord[], from: string, to: string, branch: ReportBranch): Report {
  const branches: BranchId[] = branch === 'all' ? ['wasita', 'beirut'] : [branch]
  const dates = datesInRange(from, to)
  const fields = expenseFieldList(data)
  const sectionLabel = (id: string) => EXPENSE_SECTIONS.find((s) => s.id === id)?.label ?? id
  const daily: DailyRow[] = []
  const expenseRows: ExpenseRow[] = []
  const summaries: BranchSummary[] = branches.map((b) => ({ branch: b, sales: 0, expenses: 0, net: 0, apps: 0, cash: 0 }))
  const top = new Map<string, { item: string; section: string; amount: number }>()

  for (const b of branches) {
    const sum = summaries.find((s) => s.branch === b)!
    for (const date of dates) {
      const s = normalizeSalesDay(data[b].sales[date])
      const sales = totalWithApps(s, false)
      const expenses = r2(sumExpenseDay(data[b].expenses[date], data.extraExpenses, data.hiddenExpenseKeys))
      daily.push({ date, branch: b, sales, expenses, net: r2(sales - expenses), apps: s.deliveryApps, cash: s.cash, device: s.device })
      sum.sales = r2(sum.sales + sales); sum.expenses = r2(sum.expenses + expenses)
      sum.apps = r2(sum.apps + s.deliveryApps); sum.cash = r2(sum.cash + s.cash)
      const dayExp = data[b].expenses[date] ?? {}
      for (const f of fields) {
        const amount = Number(dayExp[f.key]) || 0
        if (amount !== 0) {
          expenseRows.push({ date, branch: b, section: sectionLabel(f.section), item: f.label, amount: r2(amount) })
          const k = `${f.section}|${f.label}`
          const cur = top.get(k) ?? { item: f.label, section: sectionLabel(f.section), amount: 0 }
          cur.amount = r2(cur.amount + amount); top.set(k, cur)
        }
      }
    }
    sum.net = r2(sum.sales - sum.expenses)
  }
  daily.sort((a, b) => a.date.localeCompare(b.date) || a.branch.localeCompare(b.branch))
  expenseRows.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)

  const inv = invoices
    .filter((i) => i.date >= from && i.date <= to && (branch === 'all' || i.branch === branch))
    .sort((a, b) => a.date.localeCompare(b.date))
  const taxGroups: TaxGroup[] = (['valid', 'incomplete', 'invalid'] as TaxStatus[]).map((status) => {
    const list = inv.filter((i) => effectiveStatus(i) === status)
    return {
      status, count: list.length,
      exVat: r2(list.reduce((a, i) => a + i.amountExVat, 0)),
      vat: r2(list.reduce((a, i) => a + i.vat, 0)),
      total: r2(list.reduce((a, i) => a + i.total, 0)),
    }
  })

  const totalSales = r2(summaries.reduce((a, s) => a + s.sales, 0))
  const totalExpenses = r2(summaries.reduce((a, s) => a + s.expenses, 0))
  return {
    from, to, branch, summaries, totalSales, totalExpenses, net: r2(totalSales - totalExpenses),
    daily, expenseRows,
    topExpenses: [...top.values()].sort((a, b) => b.amount - a.amount).slice(0, 10),
    invoices: inv, taxGroups,
    inputVat: taxGroups.find((g) => g.status === 'valid')?.vat ?? 0,
  }
}
