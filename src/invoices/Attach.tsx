import { useRef, useState } from 'react'
import { fileUrl, prepareFile, removeStoredFile, storeFile } from './files'
import { effectiveStatus, formatBytes, missingFields } from './logic'
import { loadStore, saveStore } from './storage'
import { TAX_LABEL, entryKeyOf, newId, type BranchId, type InvoiceRecord } from './types'

export function invoicesForEntry(branch: BranchId, date: string, categoryKey: string): InvoiceRecord[] {
  const key = entryKeyOf(branch, date, categoryKey)
  return loadStore().invoices.filter((i) => i.entryKey === key)
}

export function InvoiceViewer({ inv, onClose }: { inv: InvoiceRecord; onClose: () => void }) {
  const [url, setUrl] = useState(inv.dataUrl || '')
  const [err, setErr] = useState('')
  if (!url && !err) {
    fileUrl(inv).then(setUrl).catch(() => setErr('تعذر فتح ملف الفاتورة'))
  }
  const missing = missingFields(inv)
  return (
    <div className="inv-modal-backdrop" role="presentation" onClick={onClose}>
      <div className="inv-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="inv-modal-head">
          <h3>فاتورة {inv.supplier || inv.category || ''} — {inv.date}</h3>
          <button type="button" className="ghost" onClick={onClose}>إغلاق</button>
        </div>
        <p className="inv-meta">
          الحالة: {TAX_LABEL[effectiveStatus(inv)]}
          {missing.length > 0 && <> · الناقص: {missing.join('، ')}</>}
          {' '}· الإجمالي: {inv.total} · الحجم: {formatBytes(inv.sizeBytes)}
          {inv.originalSizeBytes > inv.sizeBytes && <> (ضُغطت من {formatBytes(inv.originalSizeBytes)})</>}
        </p>
        {err && <p className="inv-warn">{err}</p>}
        {url && (inv.mime === 'application/pdf'
          ? <iframe title="فاتورة" src={url} className="inv-frame" />
          : <img src={url} alt="صورة الفاتورة" className="inv-img" />)}
        {url && <a className="inv-download" href={url} download={inv.fileName || 'invoice'}>تنزيل الفاتورة</a>}
      </div>
    </div>
  )
}

/** خانة رفع فاتورة بجانب قيد مشتريات/مصروفات يومي (فرع + يوم + بند) */
export function InvoiceAttach({ branch, date, categoryKey, categoryLabel, entryAmount, onChanged }: {
  branch: BranchId; date: string; categoryKey: string; categoryLabel: string; entryAmount: number
  onChanged?: () => void
}) {
  const [list, setList] = useState<InvoiceRecord[]>(() => invoicesForEntry(branch, date, categoryKey))
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<InvoiceRecord | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const replacing = useRef<InvoiceRecord | null>(null)

  function refresh() {
    setList(invoicesForEntry(branch, date, categoryKey))
    onChanged?.()
  }
  async function handleFile(file: File, replace?: InvoiceRecord) {
    setBusy(true)
    try {
      const prepared = await prepareFile(file)
      const id = replace?.id ?? newId()
      const stored = await storeFile(id, date, prepared)
      const now = new Date().toISOString()
      const store = loadStore()
      if (replace) {
        if (replace.storagePath && replace.storagePath !== stored.storagePath) await removeStoredFile(replace)
        store.invoices = store.invoices.map((i) => i.id === replace.id
          ? { ...i, ...stored, fileName: file.name, originalSizeBytes: prepared.originalSizeBytes, updatedAt: now }
          : i)
      } else {
        // لا تخمين: المورد ورقم الفاتورة والضريبة فارغة وتُعلَّم ناقصة حتى تُدخل في صفحة الفواتير
        store.invoices.push({
          id, supplier: '', branch, date, invoiceNo: '', amountExVat: 0, vat: 0,
          total: entryAmount || 0, category: categoryLabel, categoryKey,
          entryKey: entryKeyOf(branch, date, categoryKey), entryAmount: entryAmount || 0,
          taxStatus: 'incomplete', notes: '', fileName: file.name,
          originalSizeBytes: prepared.originalSizeBytes, createdAt: now, updatedAt: now, ...stored,
        })
      }
      saveStore(store)
      refresh()
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'تعذر رفع الفاتورة')
    } finally { setBusy(false) }
  }
  async function remove(inv: InvoiceRecord) {
    if (!window.confirm(`حذف فاتورة «${inv.fileName || inv.category}» نهائيًا؟`)) return
    await removeStoredFile(inv)
    const store = loadStore()
    store.invoices = store.invoices.filter((i) => i.id !== inv.id)
    try { saveStore(store); refresh() } catch { window.alert('تعذر حذف الفاتورة') }
  }

  return (
    <span className="inv-attach" onClick={(e) => e.preventDefault()}>
      <span className={list.length ? 'inv-badge ok' : 'inv-badge missing'}>
        {list.length ? `فاتورة مرفقة (${list.length})` : 'بدون فاتورة'}
      </span>
      {list.map((inv) => (
        <span key={inv.id} className="inv-chip">
          <button type="button" onClick={() => setView(inv)}>عرض</button>
          <button type="button" disabled={busy} onClick={() => { replacing.current = inv; replaceRef.current?.click() }}>استبدال</button>
          <button type="button" disabled={busy} onClick={() => void remove(inv)}>حذف</button>
          {effectiveStatus(inv) === 'incomplete' && <em className="inv-warn">ناقصة</em>}
        </span>
      ))}
      <button type="button" className="inv-upload" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? 'جارٍ الضغط والرفع…' : 'رفع فاتورة'}
      </button>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleFile(f) }} />
      <input ref={replaceRef} type="file" accept="image/*,application/pdf" hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && replacing.current) void handleFile(f, replacing.current) }} />
      {view && <InvoiceViewer inv={view} onClose={() => setView(null)} />}
    </span>
  )
}
