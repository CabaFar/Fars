export type BranchId = 'wasita' | 'beirut'
export const BRANCHES: { id: BranchId; label: string }[] = [
  { id: 'wasita', label: 'الوسيطاء' },
  { id: 'beirut', label: 'بيروت (الخزامى)' },
]
export function branchLabel(id: BranchId): string {
  return id === 'wasita' ? 'الوسيطاء' : 'بيروت (الخزامى)'
}

export type ReportStatus = 'received' | 'late' | 'missing'
export type QualityReport = {
  id: string
  date: string
  branch: BranchId
  sender: string
  time: string
  status: ReportStatus
  notes: string
  imageUrl: string
}

export type IssueStatus = 'open' | 'in-progress' | 'done'
export type QualityIssue = {
  id: string
  description: string
  branch: BranchId
  responsible: string
  status: IssueStatus
  dueDate: string
  doneDate: string
}

export type EquipmentStatus = 'working' | 'needs-maintenance' | 'broken' | 'replaced'
export type TransferLog = {
  id: string
  date: string
  from: BranchId
  to: BranchId
  handedBy: string
  receivedBy: string
}
export type MaintenanceLog = {
  id: string
  date: string
  description: string
  cost: number
  technician: string
}
export type Equipment = {
  id: string
  name: string
  type: string
  serial: string
  branch: BranchId
  custody: string
  arrivalDate: string
  startUseDate: string
  price: number
  supplier: string
  invoiceNumber: string
  invoiceNote: string
  warrantyMonths: number
  warrantyEnd: string
  status: EquipmentStatus
  nextMaintenance: string
  notes: string
  transfers: TransferLog[]
  maintenance: MaintenanceLog[]
}

export type QualityStore = {
  version: 1
  reports: QualityReport[]
  issues: QualityIssue[]
  equipment: Equipment[]
}

export function emptyStore(): QualityStore {
  return { version: 1, reports: [], issues: [], equipment: [] }
}
export function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** أيام متبقية على انتهاء الضمان؛ null إذا لا يوجد تاريخ */
export function warrantyDaysLeft(eq: Equipment): number | null {
  if (!eq.warrantyEnd) return null
  const end = new Date(`${eq.warrantyEnd}T00:00:00`).getTime()
  const today = new Date(`${todayIso()}T00:00:00`).getTime()
  if (Number.isNaN(end)) return null
  return Math.round((end - today) / 86400000)
}
