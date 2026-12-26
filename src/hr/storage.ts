import { storageKey } from '../brand'
import { notifyLocalChange } from '../notifyChange'
import type { Employee } from './types'
import type { HrTransaction, LeaveRecord, PayrollPosting } from './logic'
import {
  cloneForNewMonth,
  emptyEmployee,
  monthKey,
  normalizeAdvancePlan,
  normalizePaymentMethod,
} from './types'

const STORAGE_KEY = 'shawarma-hr-employees-v1'
export function hrStorageKey() {
  return storageKey(STORAGE_KEY)
}

export type HrStore = {
  version: 3
  months: Record<string, Employee[]>
  transactions: HrTransaction[]
  leaves: LeaveRecord[]
  payrollPostings: Record<string, PayrollPosting>
}

function normalizeEmployee(row: Partial<Employee> & { id?: string }): Employee {
  return {
    ...emptyEmployee(),
    ...row,
    id: row.id || `emp-${Date.now()}`,
    name: row.name ?? '',
    jobTitle: row.jobTitle ?? '',
    salary: Number(row.salary) || 0,
    paymentMethod: normalizePaymentMethod(row.paymentMethod),
    deductions: Number(row.deductions) || 0,
    deductionNote: row.deductionNote ?? '',
    advances: Number(row.advances) || 0,
    advancePlans: Array.isArray(row.advancePlans)
      ? row.advancePlans
          .map((plan) => normalizeAdvancePlan(plan, monthKey(new Date().getFullYear(), new Date().getMonth())))
          .filter((plan): plan is NonNullable<typeof plan> => Boolean(plan))
      : [],
    daysWorked: Number(row.daysWorked) || 0,
    nationality: row.nationality ?? '', branch: row.branch === 'wasita' || row.branch === 'beirut' ? row.branch : '',
    workLocation: row.workLocation ?? '', hireDate: row.hireDate ?? '',
    allowances: Number(row.allowances) || 0, phone: row.phone ?? '',
    iqamaNumber: row.iqamaNumber ?? '', healthCertNumber: row.healthCertNumber ?? '',
    insuranceNumber: row.insuranceNumber ?? '', passportNumber: row.passportNumber ?? '',
    passportExpiry: row.passportExpiry ?? '', contractEnd: row.contractEnd ?? '',
    probationEnd: row.probationEnd ?? '', notes: row.notes ?? '', docLinks: row.docLinks ?? '',
    custody: row.custody ?? '', annualLeaveDays: Number(row.annualLeaveDays) || 21,
    overtime: Number(row.overtime) || 0, payStatus: row.payStatus === 'paid' ? 'paid' : 'unpaid',
    payDate: row.payDate ?? '',
    iqamaExpiry: row.iqamaExpiry ?? '',
    healthCertExpiry: row.healthCertExpiry ?? '',
    medicalInsuranceExpiry: row.medicalInsuranceExpiry ?? '',
  }
}

function normalizeList(rows: unknown): Employee[] {
  if (!Array.isArray(rows)) return []
  return rows.map((row) => normalizeEmployee(row as Partial<Employee>))
}

function emptyStore(): HrStore {
  return { version: 3, months: {}, transactions: [], leaves: [], payrollPostings: {} }
}

export function loadStore(): HrStore {
  try {
    const raw = localStorage.getItem(hrStorageKey())
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw) as HrStore | Employee[]
    if (Array.isArray(parsed)) {
      const now = new Date()
      const key = monthKey(now.getFullYear(), now.getMonth())
      return { version: 3, months: { [key]: normalizeList(parsed) }, transactions: [], leaves: [], payrollPostings: {} }
    }
    if (parsed && typeof parsed === 'object' && parsed.months) {
      const months: Record<string, Employee[]> = {}
      for (const [key, list] of Object.entries(parsed.months)) {
        months[key] = normalizeList(list)
      }
      const rec = parsed as Partial<HrStore>
      return { version: 3, months,
        transactions: Array.isArray(rec.transactions) ? rec.transactions : [],
        leaves: Array.isArray(rec.leaves) ? rec.leaves : [],
        payrollPostings: rec.payrollPostings && typeof rec.payrollPostings === 'object' ? rec.payrollPostings : {} }
    }
    return emptyStore()
  } catch {
    return emptyStore()
  }
}

export function saveStore(store: HrStore): void {
  localStorage.setItem(hrStorageKey(), JSON.stringify(store))
  notifyLocalChange()
}

function nearestSourceKey(store: HrStore, targetKey: string): string | null {
  const keys = Object.keys(store.months).sort()
  const prev = keys.filter((key) => key < targetKey).at(-1)
  if (prev) return prev
  const next = keys.find((key) => key > targetKey)
  return next ?? null
}

export function employeesForMonth(store: HrStore, key: string): Employee[] {
  return store.months[key] ?? []
}

export function ensureMonth(store: HrStore, key: string): HrStore {
  if (store.months[key]) return store
  const sourceKey = nearestSourceKey(store, key)
  const source = sourceKey ? store.months[sourceKey] : []
  const cloned =
    sourceKey && sourceKey < key ? cloneForNewMonth(source, key) : source.map((emp) => ({ ...emp }))
  return {
    ...store,
    months: { ...store.months, [key]: cloned },
  }
}

export function setMonthEmployees(store: HrStore, key: string, employees: Employee[]): HrStore {
  return {
    ...store,
    months: { ...store.months, [key]: employees },
  }
}
