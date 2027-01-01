import { DOC_FIELDS, daysUntil, monthAdvances, earnedSalary, type Employee } from './types'

export type TxKind = 'advance' | 'deduction'
export type HrTransaction = {
  id: string; employeeId: string; employeeName: string; branch: string
  kind: TxKind; amount: number; date: string; reason: string
  repaymentMethod: string; status: string; months: number
}
export type LeaveRecord = {
  id: string; employeeId: string; employeeName: string
  from: string; to: string; type: string; status: string; days: number
}
export type PayrollPosting = { amount: number; postedAt: string; branch: string; monthKey: string }

export function branchLabel(branch?: string): string {
  if (branch === 'wasita') return 'الوسيطاء'
  if (branch === 'beirut') return 'بيروت (الخزامى)'
  return 'غير محدد'
}
export function workLocationOf(emp: Employee): string {
  return (emp.workLocation || '').trim() || branchLabel(emp.branch)
}
export type DocAlert = { employee: Employee; doc: string; date: string; daysLeft: number; level: 'expired'|'7'|'30'|'60' }
export function docAlerts(employees: Employee[]): DocAlert[] {
  const out: DocAlert[] = []
  for (const employee of employees) {
    for (const field of DOC_FIELDS) {
      const date = String(employee[field.key] ?? '')
      const daysLeft = daysUntil(date)
      if (daysLeft === null || daysLeft > 60) continue
      const level = daysLeft < 0 ? 'expired' : daysLeft <= 7 ? '7' : daysLeft <= 30 ? '30' : '60'
      out.push({ employee, doc: field.label, date, daysLeft, level })
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}
export function txForMonth(txs: HrTransaction[], employeeId: string, kind: TxKind, key: string): number {
  return txs.filter(t => t.employeeId === employeeId && t.kind === kind && t.date.startsWith(key)
    && (kind === 'deduction' || (t.months || 1) <= 1))
    .reduce((s, t) => s + (Number(t.amount) || 0), 0)
}
export function payrollRow(emp: Employee, txs: HrTransaction[], year: number, month: number, key: string) {
  const basic = earnedSalary(emp, year, month)
  const allowances = emp.allowances || 0
  const overtime = emp.overtime || 0
  const advances = monthAdvances(emp, key) + txForMonth(txs, emp.id, 'advance', key)
  const deductions = (emp.deductions || 0) + txForMonth(txs, emp.id, 'deduction', key)
  const net = Math.round((basic + allowances + overtime - advances - deductions) * 100) / 100
  return { employee: emp, basic, allowances, overtime, advances, deductions, net }
}
export function leaveDays(from: string, to: string): number {
  if (!from || !to) return 0
  const a = new Date(`${from}T00:00:00`).getTime(), b = new Date(`${to}T00:00:00`).getTime()
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 0
  return Math.round((b - a) / 86400000) + 1
}
export function usedLeaveDays(leaves: LeaveRecord[], employeeId: string, year: number): number {
  return leaves.filter(l => l.employeeId === employeeId && l.status !== 'مرفوضة' && l.from.startsWith(String(year)))
    .reduce((s, l) => s + (l.days || leaveDays(l.from, l.to)), 0)
}
/** مكافأة نهاية خدمة تقريبية: نصف شهر عن كل سنة لأول 5 سنوات، وشهر عن كل سنة بعدها، تناسبيًا */
export function endOfServiceApprox(emp: Employee, asOf = new Date()): number {
  if (!emp.hireDate) return 0
  const hire = new Date(`${emp.hireDate}T00:00:00`)
  if (Number.isNaN(hire.getTime()) || hire > asOf) return 0
  const years = (asOf.getTime() - hire.getTime()) / (365.25 * 86400000)
  const monthly = (emp.salary || 0) + (emp.allowances || 0)
  const first = Math.min(years, 5) * 0.5
  const rest = Math.max(0, years - 5) * 1
  return Math.round(monthly * (first + rest) * 100) / 100
}
export function serviceYears(emp: Employee, asOf = new Date()): number {
  if (!emp.hireDate) return 0
  const hire = new Date(`${emp.hireDate}T00:00:00`)
  if (Number.isNaN(hire.getTime())) return 0
  return Math.max(0, Math.round(((asOf.getTime() - hire.getTime()) / (365.25 * 86400000)) * 10) / 10)
}
