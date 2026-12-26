import { getSupabase } from '../supabaseClient'
import type { InvoiceRecord } from './types'

export const BUCKET = 'fars-invoices'
const TARGET_BYTES = 400 * 1024
const MAX_PDF_INLINE = 1500 * 1024

export type PreparedFile = { blob: Blob; mime: string; ext: string; sizeBytes: number; originalSizeBytes: number }

function canvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('compress'))), 'image/jpeg', quality))
}

/** ضغط صورة في المتصفح: تصغير لأقصى 1600px وJPEG حتى ≤400KB تقريبًا */
export async function compressImage(file: File): Promise<PreparedFile> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('image-load'))
      i.src = url
    })
    let scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    let blob: Blob | null = null
    for (let attempt = 0; attempt < 6; attempt++) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      for (const q of [0.82, 0.7, 0.58, 0.46]) {
        blob = await canvasBlob(canvas, q)
        if (blob.size <= TARGET_BYTES) break
      }
      if (blob && blob.size <= TARGET_BYTES) break
      scale *= 0.75
    }
    if (!blob) throw new Error('compress')
    return { blob, mime: 'image/jpeg', ext: 'jpg', sizeBytes: blob.size, originalSizeBytes: file.size }
  } finally { URL.revokeObjectURL(url) }
}

export async function prepareFile(file: File): Promise<PreparedFile> {
  if (file.type.startsWith('image/')) return compressImage(file)
  if (file.type === 'application/pdf') {
    return { blob: file, mime: 'application/pdf', ext: 'pdf', sizeBytes: file.size, originalSizeBytes: file.size }
  }
  throw new Error('نوع الملف غير مدعوم: ارفع صورة أو PDF فقط')
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** هل بكت Supabase Storage الخاص متاح؟ لا نستخدم بكتًا عامًا أبدًا */
export async function privateBucketAvailable(): Promise<boolean> {
  const sb = getSupabase()
  if (!sb) return false
  try {
    // getBucket قد يُرفض لغير المشرفين رغم أن الرفع مسموح بالسياسات؛ نختبر الإدراج فعليًا
    const { error } = await sb.storage.from(BUCKET).list('', { limit: 1 })
    return !error
  } catch { return false }
}

/**
 * حفظ ملف الفاتورة: Supabase Storage الخاص إن توفر، وإلا مضغوط داخل store مستقل.
 * يرمي خطأ واضحًا بدل فقدان الملف بصمت.
 */
export async function storeFile(
  invId: string, date: string, prepared: PreparedFile, requireRemote = false,
): Promise<Pick<InvoiceRecord, 'storage' | 'storagePath' | 'dataUrl' | 'sizeBytes' | 'mime'>> {
  const sb = getSupabase()
  if (sb) {
    const path = `${date.slice(0, 7) || 'undated'}/${invId}.${prepared.ext}`
    const { error } = await sb.storage.from(BUCKET).upload(path, prepared.blob, {
      contentType: prepared.mime, upsert: true,
    })
    if (!error) return { storage: 'supabase', storagePath: path, dataUrl: '', sizeBytes: prepared.sizeBytes, mime: prepared.mime }
    if (requireRemote) throw new Error(`فشل الرفع للتخزين الخاص: ${error.message}`)
    // عند فشل الرفع نكمل للبديل المضغوط بدل ضياع الفاتورة
  } else if (requireRemote) {
    throw new Error('لا اتصال Supabase لحفظ ملف الفاتورة')
  }
  if (prepared.mime === 'application/pdf' && prepared.sizeBytes > MAX_PDF_INLINE) {
    throw new Error('PDF أكبر من 1.5 ميجا ولا يوجد تخزين ملفات سحابي خاص مفعّل بعد. فعّل بكت fars-invoices في Supabase أو ارفع صورة مضغوطة.')
  }
  const dataUrl = await blobToDataUrl(prepared.blob)
  return { storage: 'inline', storagePath: '', dataUrl, sizeBytes: prepared.sizeBytes, mime: prepared.mime }
}

export async function fileUrl(inv: InvoiceRecord): Promise<string> {
  if (inv.dataUrl) return inv.dataUrl
  const sb = getSupabase()
  if (sb && inv.storagePath) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(inv.storagePath, 3600)
    if (!error && data?.signedUrl) return data.signedUrl
  }
  throw new Error('تعذر فتح ملف الفاتورة')
}

export async function removeStoredFile(inv: InvoiceRecord): Promise<void> {
  const sb = getSupabase()
  if (sb && inv.storage === 'supabase' && inv.storagePath) {
    try { await sb.storage.from(BUCKET).remove([inv.storagePath]) } catch { /* يُبلَّغ في الواجهة عند الحاجة */ }
  }
}

export const INVOICES_BUCKET_SQL = `-- تفعيل تخزين ملفات الفواتير الخاص (مرة واحدة في Supabase SQL Editor)
-- بكت خاص: لا وصول عام، المالك والمحاسب المفعّلان في fars_access فقط.
insert into storage.buckets (id, name, public)
values ('fars-invoices', 'fars-invoices', false)
on conflict (id) do update set public = false;

drop policy if exists "fars_invoices_read" on storage.objects;
create policy "fars_invoices_read" on storage.objects for select to authenticated
using (bucket_id = 'fars-invoices' and public.fars_current_role() is not null);

drop policy if exists "fars_invoices_insert" on storage.objects;
create policy "fars_invoices_insert" on storage.objects for insert to authenticated
with check (bucket_id = 'fars-invoices' and public.fars_current_role() is not null);

drop policy if exists "fars_invoices_update" on storage.objects;
create policy "fars_invoices_update" on storage.objects for update to authenticated
using (bucket_id = 'fars-invoices' and public.fars_current_role() is not null)
with check (bucket_id = 'fars-invoices' and public.fars_current_role() is not null);

drop policy if exists "fars_invoices_delete" on storage.objects;
create policy "fars_invoices_delete" on storage.objects for delete to authenticated
using (bucket_id = 'fars-invoices' and public.fars_current_role() is not null);
`
