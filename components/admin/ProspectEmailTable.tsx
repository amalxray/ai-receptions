'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Archive, Loader2, Mail, MessageCircle, MoreVertical, Pencil, RotateCcw, Send, Sparkles, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { DEFAULT_WHATSAPP_MESSAGE } from '@/lib/communications/whatsappTemplates';
import { synchronizeSelectedProspectIds } from '@/lib/services/prospecting/prospectSelection';
import {
  buildWhatsAppHref,
  getWhatsAppPhoneWarning,
  normalizePhoneToInternational,
} from '@/lib/utils/whatsapp';

type ProspectRow = {
  id: string;
  clinic_name: string;
  doctor_name: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string;
  country: string;
  status: string;
  source?: string;
  created_at: string;
  created_at_label: string;
  metadata: unknown;
};

type Props = {
  prospects: ProspectRow[];
  newProspectIds: string[];
  needsEnrichmentCount: number;
  statusLabels: Record<string, string>;
  archiveProspects: (ids: string[]) => Promise<number>;
  activateProspect: (formData: FormData) => Promise<void>;
};

type BatchResult = {
  sent: number;
  failed: number;
  results?: Array<{ id: string; ok: boolean; error?: string; code?: string }>;
};
type EnrichmentApiResponse = {
  enriched: number;
  failed: number;
  details: Array<{ prospectId: string; success: boolean }>;
  nextCursor?: string;
};
type BulkDeleteResult = { deleted?: unknown; emails_deleted?: unknown; error?: unknown };
type EmailDraft = { subject: string; body: string };

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('ar', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

const SHORT_ARABIC_MONTHS: Record<string, string> = {
  يناير: 'ينا',
  فبراير: 'فبر',
  مارس: 'مار',
  أبريل: 'أبر',
  مايو: 'ماي',
  يونيو: 'يون',
  يوليو: 'يول',
  أغسطس: 'أغس',
  سبتمبر: 'سبت',
  أكتوبر: 'أكت',
  نوفمبر: 'نوف',
  ديسمبر: 'ديس',
};

function isEmailDraft(value: unknown): value is EmailDraft {
  return typeof value === 'object'
    && value !== null
    && 'subject' in value
    && typeof value.subject === 'string'
    && 'body' in value
    && typeof value.body === 'string';
}

function responseError(payload: unknown, fallback: string): string {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'error' in payload &&
    typeof payload.error === 'string'
  ) {
    return payload.error;
  }
  return fallback;
}

function responseErrorCode(payload: unknown): string | null {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'code' in payload &&
    typeof payload.code === 'string'
  ) {
    return payload.code;
  }
  return null;
}

function isEnrichmentApiResponse(value: unknown): value is EnrichmentApiResponse {
  return typeof value === 'object'
    && value !== null
    && 'enriched' in value
    && typeof value.enriched === 'number'
    && Number.isInteger(value.enriched)
    && 'failed' in value
    && typeof value.failed === 'number'
    && Number.isInteger(value.failed)
    && 'details' in value
    && Array.isArray(value.details)
    && value.details.every((detail) => (
      typeof detail === 'object'
      && detail !== null
      && 'prospectId' in detail
      && typeof detail.prospectId === 'string'
      && 'success' in detail
      && typeof detail.success === 'boolean'
    ))
    && (!('nextCursor' in value) || typeof value.nextCursor === 'string');
}

async function postEnrichment(body: Record<string, unknown>): Promise<EnrichmentApiResponse> {
  const response = await fetch('/api/admin/prospects/enrich', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(responseError(payload, 'تعذّر إثراء بيانات العيادة.'));
  if (!isEnrichmentApiResponse(payload)) throw new Error('استجابة الإثراء غير صالحة.');
  return payload;
}

function normalizedProspectPhone(prospect: ProspectRow): string | null {
  return normalizePhoneToInternational(prospect.phone, prospect.country);
}

function whatsappSendCount(metadata: unknown): number {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return 0;
  const count = (metadata as Record<string, unknown>).whatsapp_sent;
  return typeof count === 'number' && Number.isFinite(count) && count > 0
    ? Math.floor(count)
    : 0;
}

function shortDate(createdAt: string, fallback: string): string {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return fallback;

  const parts = SHORT_DATE_FORMATTER.formatToParts(date);
  const day = parts.find((part) => part.type === 'day')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  if (!day || !month) return fallback;

  return `${day} ${SHORT_ARABIC_MONTHS[month] ?? month.slice(0, 3)}`;
}

function localProspectQuality(prospect: ProspectRow): { score: number; evidenceStatus: 'verified' | 'partial' | 'needs_review' } {
  const metadata = typeof prospect.metadata === 'object' && prospect.metadata !== null && !Array.isArray(prospect.metadata)
    ? prospect.metadata as Record<string, unknown>
    : {};
  const completeness = [
    Boolean(prospect.clinic_name?.trim()),
    Boolean(prospect.city?.trim()),
    Boolean(prospect.phone?.trim()),
    Boolean(prospect.email?.trim()),
  ].filter(Boolean).length * 25;
  const contactability = (prospect.phone ? 25 : 0) + (prospect.email ? 25 : 0);
  const dentalRelevance = /د.?نت|أسنان|dent|dental|panorama|radiology|imaging|أشعة/i.test(
    `${prospect.clinic_name} ${metadata.tags ? JSON.stringify(metadata.tags) : ''}`,
  ) ? 25 : 10;
  const verified = metadata.phone_verified === true || metadata.email_verified === true;
  return {
    score: Math.min(100, completeness + contactability + dentalRelevance),
    evidenceStatus: verified ? 'verified' : completeness + contactability + dentalRelevance >= 70 ? 'partial' : 'needs_review',
  };
}

function defaultBackupFilename(): string {
  const timestamp = new Date().toISOString()
    .replace('T', '-')
    .replace(/:/g, '')
    .replace(/\.\d{3}Z$/, '');
  return `prospects-backup-${timestamp}.csv`;
}

function backupFilename(contentDisposition: string | null): string {
  const encodedFilename = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encodedFilename) {
    try {
      return decodeURIComponent(encodedFilename);
    } catch {
      return defaultBackupFilename();
    }
  }

  const filename = contentDisposition?.match(/filename="?([^";]+)"?/i)?.[1];
  return filename || defaultBackupFilename();
}

function downloadBackup(blob: Blob, filename: string): void {
  const objectUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';

  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 0);
  }
}

type SelectedProspectActionsProps = {
  selectedCount: number;
  disabled: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
};

export function SelectedProspectActions({
  selectedCount,
  disabled,
  onEdit,
  onArchive,
  onDelete,
}: SelectedProspectActionsProps) {
  if (selectedCount < 1) return null;

  return (
    <details className="relative">
      <summary className="inline-flex cursor-pointer list-none items-center gap-2 whitespace-nowrap rounded-xl border border-slate-600 px-4 py-2.5 text-sm font-semibold text-slate-100 hover:bg-slate-800 [&::-webkit-details-marker]:hidden">
        <MoreVertical aria-hidden="true" className="h-4 w-4" />
        إجراءات للمحدد ({selectedCount})
      </summary>
      <div className="absolute right-0 z-40 mt-1 min-w-52 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl">
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            onEdit();
          }}
          disabled={disabled || selectedCount !== 1}
          className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-right text-sm text-amber-200 hover:bg-amber-400/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Pencil aria-hidden="true" className="h-4 w-4" />
          تعديل
          {selectedCount !== 1 && <span className="text-xs text-slate-400">(اختر عيادة واحدة)</span>}
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            onArchive();
          }}
          disabled={disabled}
          className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-right text-sm text-orange-200 hover:bg-orange-400/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Archive aria-hidden="true" className="h-4 w-4" />
          أرشفة المحدد ({selectedCount})
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.closest('details')?.removeAttribute('open');
            onDelete();
          }}
          disabled={disabled}
          className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2.5 text-right text-sm text-red-200 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          حذف المحدد ({selectedCount})
        </button>
      </div>
    </details>
  );
}

export default function ProspectEmailTable({
  prospects,
  newProspectIds,
  needsEnrichmentCount,
  statusLabels,
  archiveProspects,
  activateProspect,
}: Props) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [target, setTarget] = useState<ProspectRow | null>(null);
  const [editTarget, setEditTarget] = useState<ProspectRow | null>(null);
  const [editClinicName, setEditClinicName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCountry, setEditCountry] = useState('PS');
  const [editEmail, setEditEmail] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [whatsappTarget, setWhatsappTarget] = useState<ProspectRow | null>(null);
  const [whatsappMessage, setWhatsappMessage] = useState('');
  const [whatsappStep, setWhatsappStep] = useState<'compose' | 'follow-up'>('compose');
  const [whatsappBusy, setWhatsappBusy] = useState(false);
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);
  const [bulkArchiveBusy, setBulkArchiveBusy] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [batchPreview, setBatchPreview] = useState<EmailDraft | null>(null);
  const [batchPreviewBusy, setBatchPreviewBusy] = useState(false);
  const [regenerateInstructions, setRegenerateInstructions] = useState('');
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [busy, setBusy] = useState<'single' | 'ai' | 'batch' | null>(null);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [batchEnrichmentProgress, setBatchEnrichmentProgress] = useState<{ completed: number; total: number } | null>(null);
  const [batchStopRequested, setBatchStopRequested] = useState(false);
  const stopBatchRef = useRef(false);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleProspectIds = prospects.map((prospect) => prospect.id);
  const visibleProspectIdsKey = visibleProspectIds.join('\u0000');
  const previousVisibleProspectIds = useRef(visibleProspectIds);
  const visibleIdSet = new Set(visibleProspectIds);
  const selectedVisibleIds = selectedIds.filter((id) => visibleIdSet.has(id));
  const selectedProspects = prospects.filter((prospect) => selectedVisibleIds.includes(prospect.id));
  const selectedCount = selectedVisibleIds.length;
  const allSelected = prospects.length > 0 && selectedCount === prospects.length;
  const partiallySelected = selectedCount > 0 && !allSelected;
  const editInternationalPhone = normalizePhoneToInternational(editPhone, editCountry);

  useLayoutEffect(() => {
    setSelectedIds((current) => synchronizeSelectedProspectIds(
      current,
      previousVisibleProspectIds.current,
      visibleProspectIds,
    ));
    previousVisibleProspectIds.current = visibleProspectIds;
  }, [visibleProspectIdsKey]);

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = partiallySelected;
  }, [partiallySelected]);

  function toggleAll() {
    setSelectedIds(allSelected ? [] : visibleProspectIds);
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  async function enrichOne(prospect: ProspectRow) {
    if (busy || enrichingId || batchEnrichmentProgress) return;
    setEnrichingId(prospect.id);
    setNotice(null);
    setError(null);
    try {
      const result = await postEnrichment({ prospectId: prospect.id });
      if (result.enriched > 0) {
        setNotice('تم العثور على بيانات تواصل وتحديث العيادة.');
        router.refresh();
      } else {
        setNotice('لم نعثر على بيانات إضافية.');
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذّر إثراء بيانات العيادة.');
    } finally {
      setEnrichingId(null);
    }
  }

  async function enrichAll() {
    if (busy || enrichingId || batchEnrichmentProgress || needsEnrichmentCount === 0) return;
    const total = needsEnrichmentCount;
    let completed = 0;
    let enriched = 0;
    let failed = 0;
    let cursor: string | undefined;
    stopBatchRef.current = false;
    setBatchStopRequested(false);
    setBatchEnrichmentProgress({ completed, total });
    setNotice(null);
    setError(null);

    try {
      do {
        const result = await postEnrichment({
          batch: true,
          ...(cursor ? { cursor } : {}),
        });
        completed += result.details.length;
        enriched += result.enriched;
        failed += result.failed;
        setBatchEnrichmentProgress({ completed: Math.min(completed, total), total });
        cursor = result.nextCursor;
      } while (cursor && !stopBatchRef.current);

      const stopped = stopBatchRef.current && Boolean(cursor);
      setNotice(stopped
        ? `تم إيقاف الإثراء بعد معالجة ${completed} عيادة: ${enriched} ناجحة، ${failed} فاشلة.`
        : `اكتمل الإثراء: ${enriched} ناجحة، ${failed} لم يُعثر لها على بيانات.`);
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذّر إكمال إثراء العيادات.');
    } finally {
      setBatchEnrichmentProgress(null);
    }
  }

  function openEmail(prospect: ProspectRow) {
    setTarget(prospect);
    setSubject(`اقتراح لتحسين تواصل ${prospect.clinic_name} مع المرضى`);
    setBody('');
    setRegenerateInstructions('');
    setNotice(null);
    setError(null);
  }

  function openEdit(prospect: ProspectRow) {
    setEditTarget(prospect);
    setEditClinicName(prospect.clinic_name);
    setEditPhone(prospect.phone ?? '');
    setEditCountry(prospect.country || 'PS');
    setEditEmail(prospect.email ?? '');
    setEditWebsite(prospect.website ?? '');
    setEditError(null);
  }

  function closeEdit() {
    if (editBusy) return;
    setEditTarget(null);
    setEditError(null);
  }

  async function saveEdit() {
    if (!editTarget || editBusy) return;
    if (editPhone.trim() && !editInternationalPhone) {
      setEditError('رقم الهاتف غير صالح لهذا البلد.');
      return;
    }

    setEditBusy(true);
    setEditError(null);
    try {
      const response = await fetch(`/api/admin/prospects/${editTarget.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clinic_name: editClinicName.trim(),
          phone: editInternationalPhone,
          country: editCountry.trim().toUpperCase(),
          email: editEmail.trim() || null,
          website: editWebsite.trim() || null,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseError(payload, 'تعذّر حفظ بيانات العيادة.'));

      setEditTarget(null);
      setNotice('تم حفظ بيانات العيادة.');
      router.refresh();
    } catch (caughtError) {
      setEditError(caughtError instanceof Error ? caughtError.message : 'تعذّر حفظ بيانات العيادة.');
    } finally {
      setEditBusy(false);
    }
  }

  function closeEmail() {
    if (busy === 'single' || busy === 'ai') return;
    setTarget(null);
    setRegenerateInstructions('');
    setNotice(null);
    setError(null);
  }

  function openWhatsApp(prospect: ProspectRow) {
    setWhatsappTarget(prospect);
    setWhatsappMessage(DEFAULT_WHATSAPP_MESSAGE.replace('{clinic_name}', prospect.clinic_name));
    setWhatsappStep('compose');
    setWhatsappError(null);
  }

  function closeWhatsApp() {
    if (whatsappBusy) return;
    setWhatsappTarget(null);
    setWhatsappError(null);
  }

  async function updateWhatsAppAction(action: 'opened' | 'replied' | 'meeting' | 'no_reply' | 'rejected') {
    if (!whatsappTarget || whatsappBusy) return;
    setWhatsappBusy(true);
    setWhatsappError(null);
    try {
      const response = await fetch(`/api/admin/prospects/${whatsappTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'تعذر تحديث حالة التواصل.');

      router.refresh();
      if (action === 'opened') {
        setWhatsappStep('follow-up');
      } else {
        const messages = {
          replied: 'تم تسجيل الرد.',
          no_reply: 'تم تسجيل عدم الرد.',
          rejected: 'تم تسجيل أن العيادة غير مهتمة.',
        };
        setWhatsappTarget(null);
        setNotice(messages[action]);
      }
    } catch (caughtError) {
      setWhatsappError(caughtError instanceof Error ? caughtError.message : 'تعذر تحديث حالة التواصل.');
    } finally {
      setWhatsappBusy(false);
    }
  }

  function openWhatsAppChat() {
    if (!whatsappTarget || whatsappBusy) return;
    const phone = normalizedProspectPhone(whatsappTarget);
    if (!phone) {
      setWhatsappError('تعذر تنسيق الرقم. تحقق من الرقم وبلد العيادة.');
      return;
    }
    const href = buildWhatsAppHref(phone, whatsappMessage);
    if (!href) {
      setWhatsappError('تعذر إنشاء رابط WhatsApp لهذا الرقم.');
      return;
    }

    const whatsappWindow = window.open(href, '_blank');
    if (!whatsappWindow) {
      setWhatsappError('تعذر فتح نافذة WhatsApp. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.');
      return;
    }
    whatsappWindow.opener = null;
    void updateWhatsAppAction('opened');
  }

  async function generateDraft() {
    if (!target || busy) return;
    setBusy('ai');
    setError(null);
    try {
      const currentBody = body.trim() || `مسودة أولية لرسالة تسويقية إلى فريق ${target.clinic_name} عن منصة Dentairec.`;
      const response = await fetch(`/api/admin/prospects/${target.id}/send-email`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          currentSubject: subject.trim() || `اقتراح لتحسين تواصل ${target.clinic_name} مع المرضى`,
          currentBody,
          instructions: body.trim()
            ? 'حسّن صياغة هذه المسودة لتكون رسالة تسويقية عربية مهنية ومناسبة للتواصل الأول.'
            : 'اكتب رسالة تسويقية عربية أولية ومهنية للتعريف بالمنصة وخدماتها للعيادة.',
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(responseError(payload, 'تعذر توليد المسودة.'));
      if (!isEmailDraft(payload)) throw new Error('استجابة AI غير صالحة.');
      setSubject(payload.subject);
      setBody(payload.body);
      setNotice('تم توليد المسودة بالذكاء الاصطناعي، راجعها قبل الإرسال.');
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر توليد المسودة.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRegenerate() {
    const instructions = regenerateInstructions.trim();
    if (!target || !instructions || busy || isRegenerating) return;
    setIsRegenerating(true);
    setBusy('ai');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/prospects/${target.id}/send-email`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          instructions,
          currentSubject: subject.trim() || `اقتراح لتحسين تواصل ${target.clinic_name} مع المرضى`,
          currentBody: body.trim() || `مسودة أولية لرسالة تسويقية إلى فريق ${target.clinic_name} عن منصة Dentairec.`,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = responseError(payload, 'تعذّر إعادة التوليد — حاول مرة أخرى');
        const code = responseErrorCode(payload);
        setError(code ? `${message} (${code})` : message);
        return;
      }
      if (!isEmailDraft(payload)) throw new Error('استجابة AI غير صالحة.');
      setSubject(payload.subject);
      setBody(payload.body);
      setRegenerateInstructions('');
      setNotice('تم تعديل المسودة. راجعها قبل الإرسال.');
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذّر إعادة التوليد — حاول مرة أخرى.');
    } finally {
      setBusy(null);
      setIsRegenerating(false);
    }
  }

  async function sendSingle() {
    if (!target || !body.trim() || busy) return;
    setBusy('single');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/prospects/${target.id}/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, body }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'فشل إرسال البريد.');
      setTarget(null);
      setNotice(`تم إرسال البريد إلى ${target.email}.`);
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'فشل إرسال البريد.');
    } finally {
      setBusy(null);
    }
  }

  async function sendBatch(ids: string[]) {
    if (ids.length === 0 || busy) return;
    if (!window.confirm(`سيتم محاولة إرسال ${ids.length} إيميل؛ سيرسل الخادم فقط السجلات التي لا تزال بحالة «جديد». هل أنت متأكد؟`)) {
      return;
    }

    setBusy('batch');
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/prospects/batch-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const payload = await response.json().catch(() => ({})) as Partial<BatchResult> & { error?: string };
      if (!response.ok) throw new Error(payload.error || 'فشل الإرسال الجماعي.');
      setSelectedIds([]);
      setNotice(`تم إرسال ${payload.sent ?? 0}، وفشل ${payload.failed ?? 0}.`);
      const firstFailure = payload.results?.find((result) => !result.ok)?.error;
      if (firstFailure) setError(`تعذّر إرسال بعض الرسائل: ${firstFailure}`);
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'فشل الإرسال الجماعي.');
    } finally {
      setBusy(null);
    }
  }

  async function previewBatch() {
    if (busy || batchPreviewBusy) return;
    const firstNewProspectWithEmail = newProspectIds
      .map((id) => prospects.find((prospect) => prospect.id === id))
      .find((prospect) => Boolean(prospect?.email?.trim()));
    if (!firstNewProspectWithEmail) {
      setNotice(null);
      setError('لا توجد عيادات مؤهلة للمعاينة (تحتاج إلى بريد إلكتروني)');
      return;
    }

    setBatchPreviewBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/prospects/${firstNewProspectWithEmail.id}/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ generateDraft: true, preview: true }),
      });
      const payload = await response.json().catch(() => ({})) as { draft?: unknown; error?: string };
      if (!response.ok) throw new Error(payload.error || 'تعذّرت معاينة البريد.');
      if (!isEmailDraft(payload.draft)) throw new Error('استجابة المعاينة غير صالحة.');
      setBatchPreview(payload.draft);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذّرت معاينة البريد.');
    } finally {
      setBatchPreviewBusy(false);
    }
  }

  async function deleteSelected() {
    const ids = selectedVisibleIds;
    if (ids.length === 0 || busy !== null || bulkDeleteBusy) return;
    if (ids.length > 200) {
      setError('يمكن حذف 200 عيادة كحد أقصى في كل دفعة.');
      return;
    }

    setBulkDeleteBusy(true);
    setError(null);
    setNotice(null);
    try {
      try {
        const exportResponse = await fetch('/api/admin/prospects/export-csv', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids }),
        });
        if (!exportResponse.ok) throw new Error('Backup export failed.');

        const backupBlob = await exportResponse.blob();
        if (backupBlob.size === 0) throw new Error('Backup export was empty.');
        downloadBackup(backupBlob, backupFilename(exportResponse.headers.get('Content-Disposition')));
      } catch {
        setError('تعذّر إنشاء النسخة الاحتياطية — لم يُنفَّذ الحذف. حاول مرة أخرى.');
        return;
      }

      if (!window.confirm(`تم تنزيل النسخة الاحتياطية. سيُحذف ${ids.length} سجل نهائياً الآن. متابعة؟`)) {
        setBulkDeleteOpen(false);
        return;
      }

      let deleteResponse: Response;
      try {
        deleteResponse = await fetch('/api/admin/prospects/bulk-delete', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids }),
        });
      } catch {
        setError('تم تنزيل النسخة الاحتياطية بنجاح، لكن تعذّر الحذف: تعذّر الاتصال بخدمة الحذف.');
        return;
      }

      const payload = await deleteResponse.json().catch(() => null) as BulkDeleteResult | null;
      if (!deleteResponse.ok) {
        const reason = typeof payload?.error === 'string' && payload.error.trim()
          ? payload.error
          : 'تعذّر حذف العيادات المحددة.';
        setError(`تم تنزيل النسخة الاحتياطية بنجاح، لكن تعذّر الحذف: ${reason}`);
        return;
      }

      if (!payload
        || typeof payload.deleted !== 'number'
        || !Number.isInteger(payload.deleted)
        || payload.deleted < 0
        || typeof payload.emails_deleted !== 'number'
        || !Number.isInteger(payload.emails_deleted)
        || payload.emails_deleted < 0) {
        setError('تم تنزيل النسخة الاحتياطية بنجاح، لكن تعذّر الحذف: استجابة الحذف غير صالحة.');
        return;
      }

      setSelectedIds([]);
      setBulkDeleteOpen(false);
      setNotice(`تم حذف ${payload.deleted} عيادة نهائياً و${payload.emails_deleted} سجل بريد.`);
      router.refresh();
    } finally {
      setBulkDeleteBusy(false);
    }
  }

  async function archiveSelected() {
    const ids = selectedVisibleIds;
    if (ids.length === 0 || busy !== null || bulkDeleteBusy || bulkArchiveBusy) return;
    if (!window.confirm(`هل تريد أرشفة ${ids.length} عيادة محددة؟ يمكنك إعادة تنشيطها لاحقاً.`)) return;

    setBulkArchiveBusy(true);
    setError(null);
    setNotice(null);
    try {
      const archivedCount = await archiveProspects(ids);
      setSelectedIds([]);
      setNotice(`تمت أرشفة ${archivedCount} من ${ids.length} عيادة محددة.`);
      router.refresh();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذّرت أرشفة العيادات المحددة.');
    } finally {
      setBulkArchiveBusy(false);
    }
  }

  return (
    <>
      <div className="sticky top-0 z-30 flex flex-wrap items-center gap-3 border-b border-slate-800 bg-slate-950/95 p-4 backdrop-blur">
        <label className="inline-flex items-center gap-2 text-sm text-slate-300">
          <input
            ref={selectAllRef}
            type="checkbox"
            checked={allSelected}
            aria-checked={partiallySelected ? 'mixed' : allSelected}
            onChange={toggleAll}
            className="h-4 w-4 accent-amber-400"
          />
          تحديد الكل
        </label>
        {selectedCount >= 1 && (
          <>
            <span className="text-sm text-slate-300" aria-live="polite">تم تحديد {selectedCount} عيادة</span>
            <button type="button" onClick={() => setSelectedIds([])} disabled={busy !== null || bulkDeleteBusy} className="rounded-xl border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">
              إلغاء التحديد
            </button>
            <SelectedProspectActions
              selectedCount={selectedCount}
              disabled={busy !== null || bulkDeleteBusy || bulkArchiveBusy}
              onEdit={() => {
                if (selectedProspects.length === 1) openEdit(selectedProspects[0]);
              }}
              onArchive={() => void archiveSelected()}
              onDelete={() => {
                setError(null);
                setBulkDeleteOpen(true);
              }}
            />
            <button type="button" onClick={() => void sendBatch(selectedVisibleIds)} disabled={busy !== null || bulkDeleteBusy || bulkArchiveBusy} className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50">
              {busy === 'batch' && <Loader2 className="h-4 w-4 animate-spin" />}
              إرسال المحدد ({selectedCount})
            </button>
          </>
        )}
        <button type="button" onClick={() => void sendBatch(newProspectIds.slice(0, 50))} disabled={busy !== null || bulkDeleteBusy || bulkArchiveBusy || newProspectIds.length === 0} className="inline-flex items-center gap-2 rounded-xl border border-amber-400/40 px-4 py-2.5 text-sm font-semibold text-amber-200 hover:bg-amber-400/10 disabled:opacity-50">
          <Send className="h-4 w-4" />
          إرسال لكل الجدد ({Math.min(newProspectIds.length, 50)})
        </button>
        <button type="button" onClick={() => void enrichAll()} disabled={busy !== null || bulkDeleteBusy || bulkArchiveBusy || enrichingId !== null || batchEnrichmentProgress !== null || needsEnrichmentCount === 0} className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 px-4 py-2.5 text-sm font-semibold text-violet-200 hover:bg-violet-400/10 disabled:opacity-50">
          {batchEnrichmentProgress
            ? <Loader2 className="h-4 w-4 animate-spin" />
            : <Sparkles className="h-4 w-4" />}
          🤖 إثراء الكل ({needsEnrichmentCount})
        </button>
        <button type="button" onClick={() => void previewBatch()} disabled={busy !== null || bulkDeleteBusy || bulkArchiveBusy || batchPreviewBusy || newProspectIds.length === 0} className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/40 px-4 py-2.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50">
          {batchPreviewBusy && <Loader2 className="h-4 w-4 animate-spin" />}
          معاينة أول إيميل
        </button>
        {batchEnrichmentProgress && (
          <div className="min-w-52 flex-1" aria-live="polite">
            <div className="mb-1 flex justify-between text-xs text-violet-200">
              <span>{batchStopRequested ? 'جارٍ إيقاف الدفعة الحالية' : 'جارٍ إثراء العيادات'}</span>
              <span>{batchEnrichmentProgress.completed}/{batchEnrichmentProgress.total}</span>
            </div>
            <div
              role="progressbar"
              aria-label="تقدم إثراء العيادات"
              aria-valuemin={0}
              aria-valuemax={batchEnrichmentProgress.total}
              aria-valuenow={batchEnrichmentProgress.completed}
              className="h-2 overflow-hidden rounded-full bg-slate-800"
            >
              <div
                className="h-full rounded-full bg-violet-400 transition-[width]"
                style={{ width: `${batchEnrichmentProgress.total > 0
                  ? (batchEnrichmentProgress.completed / batchEnrichmentProgress.total) * 100
                  : 0}%` }}
              />
            </div>
          </div>
        )}
        {batchEnrichmentProgress && (
          <button
            type="button"
            onClick={() => {
              stopBatchRef.current = true;
              setBatchStopRequested(true);
            }}
            disabled={batchStopRequested}
            className="rounded-xl border border-red-400/40 px-3 py-2 text-sm text-red-200 hover:bg-red-400/10 disabled:opacity-50"
          >
            إيقاف
          </button>
        )}
        {notice && <span role="status" className="text-sm text-emerald-300">{notice}</span>}
        {error && !bulkDeleteOpen && <span role="alert" className="text-sm text-red-300">{error}</span>}
      </div>

      {prospects.length > 0 && (
        <div className="max-w-full overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[980px] text-right text-sm">
          <thead className="bg-slate-950/60 text-xs text-slate-400">
            <tr>
              <th scope="col" className="w-10 px-2 py-3"><span className="sr-only">تحديد</span></th>
              <th scope="col" className="px-2 py-3 font-medium">الاسم</th>
              <th scope="col" className="px-2 py-3 font-medium">المدينة</th>
              <th scope="col" className="px-2 py-3 font-medium">الهاتف</th>
              <th scope="col" className="px-2 py-3 font-medium">البريد</th>
              <th scope="col" className="px-2 py-3 font-medium">الموقع</th>
              <th scope="col" className="px-2 py-3 font-medium">الحالة</th>
              <th scope="col" className="px-2 py-3 font-medium">التاريخ</th>
              <th scope="col" className="sticky left-0 z-20 w-[260px] min-w-[260px] whitespace-nowrap border-r border-slate-800 bg-slate-950 px-2 py-3 font-medium">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {prospects.map((prospect) => {
              const whatsappCount = whatsappSendCount(prospect.metadata);
              const metadata = typeof prospect.metadata === 'object' && prospect.metadata !== null && !Array.isArray(prospect.metadata)
                ? prospect.metadata as Record<string, unknown>
                : {};
              const quality = localProspectQuality(prospect);
              const linkedClinicId = typeof metadata.clinic_id === 'string' ? metadata.clinic_id : null;
              const matchMethod = typeof metadata.match_method === 'string' ? metadata.match_method : null;
              const whatsappWarning = getWhatsAppPhoneWarning(prospect.phone, prospect.country);
              const whatsappPhone = normalizedProspectPhone(prospect);
              const whatsappDisabled = whatsappWarning !== null || !whatsappPhone;
              const whatsappTooltip = whatsappWarning === 'no-phone'
                ? 'لا يوجد رقم هاتف'
                : whatsappWarning === 'invalid-phone' || !whatsappPhone
                  ? 'رقم الهاتف غير صالح'
                    : 'واتساب';
              return (
                <tr key={prospect.id} className="text-slate-200">
                  <td className="px-2 py-3"><input type="checkbox" checked={selectedVisibleIds.includes(prospect.id)} onChange={() => toggleSelected(prospect.id)} className="h-4 w-4 accent-amber-400" aria-label={`تحديد ${prospect.clinic_name}`} /></td>
                  <td className="px-2 py-3 font-medium text-white">
                    <span className="block max-w-[200px] truncate" title={prospect.clinic_name}>
                      {prospect.clinic_name}
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-400">
                      جودة: {quality.score}/100 · {quality.evidenceStatus === 'verified'
                        ? 'موثّق'
                        : quality.evidenceStatus === 'partial'
                          ? 'جزئي'
                          : 'مراجعة'}
                    </span>
                    {linkedClinicId && (
                      <span className="mt-1 block max-w-[200px] truncate text-[10px] text-emerald-300" title={linkedClinicId}>
                        مرتبط بعيادة مسجلة{matchMethod ? ` · ${matchMethod}` : ''}
                      </span>
                    )}
                    {prospect.source && (
                      <span className="mt-1 block text-[10px] text-slate-500">المصدر: {prospect.source}</span>
                    )}
                    {typeof metadata.first_touch_source === 'string' && (
                      <span className="mt-1 block text-[10px] text-cyan-300">
                        أول مصدر: {metadata.first_touch_source}
                      </span>
                    )}
                  </td>
                  <td className="max-w-[120px] truncate px-2 py-3" title={prospect.country}>{prospect.city}</td>
                  <td className="px-2 py-3" dir="ltr">
                    <span>{prospect.phone || '—'}</span>
                    {(whatsappWarning === 'invalid-phone' || (!whatsappWarning && prospect.phone && !whatsappPhone)) && (
                      <span
                        title={whatsappTooltip}
                        className="ml-2 inline-flex rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-200"
                      >
                        رقم غير صالح
                      </span>
                    )}
                  </td>
                  <td className="max-w-[180px] px-2 py-3" dir="ltr">
                    <span className="block max-w-[180px] truncate" title={prospect.email ?? undefined}>
                      {prospect.email || '—'}
                    </span>
                  </td>
                  <td className="max-w-[180px] px-2 py-3" dir="ltr">
                    {prospect.website
                      ? (
                        <a
                          href={prospect.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block max-w-[180px] truncate text-cyan-300 underline underline-offset-2"
                          title={prospect.website}
                        >
                          {prospect.website}
                        </a>
                      )
                      : '—'}
                  </td>
                  <td className="px-2 py-3">
                    <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs leading-4 ${
                      prospect.status === 'needs_enrichment'
                        ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
                        : 'border-slate-700 bg-slate-950'
                    }`}>{statusLabels[prospect.status] ?? prospect.status}</span>
                    {whatsappCount > 0 && <span className="mr-1 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs leading-4 text-emerald-300">واتساب ✓</span>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-3 text-xs text-slate-400" title={prospect.created_at_label}>
                    {shortDate(prospect.created_at, prospect.created_at_label)}
                  </td>
                  <td className="sticky left-0 z-10 w-[260px] min-w-[260px] border-r border-slate-800 bg-slate-950 px-1.5 py-2">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openWhatsApp(prospect)}
                        disabled={whatsappDisabled}
                        title={whatsappTooltip}
                        aria-label={`واتساب ${prospect.clinic_name}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-1.5 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <MessageCircle aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>واتساب</span>
                        {whatsappCount > 0 && <span className="rounded-full bg-emerald-950/60 px-1.5 text-[10px] text-emerald-200">{whatsappCount}</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (prospect.email) openEmail(prospect);
                        }}
                        disabled={!prospect.email}
                        title={prospect.email ? 'إرسال بريد' : 'لا يوجد بريد إلكتروني'}
                        aria-label={`إرسال بريد ${prospect.clinic_name}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-1.5 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>إرسال بريد</span>
                      </button>
                      {prospect.status === 'needs_enrichment' && (
                        <button
                          type="button"
                          onClick={() => void enrichOne(prospect)}
                          disabled={busy !== null || bulkDeleteBusy || enrichingId !== null || batchEnrichmentProgress !== null}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-violet-400/50 bg-violet-500/15 px-1.5 py-1 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {enrichingId === prospect.id
                            ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                            : <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />}
                          {enrichingId === prospect.id ? 'جارٍ البحث...' : 'بحث عن بيانات التواصل'}
                        </button>
                      )}
                      {prospect.status === 'archived' && (
                        <form
                          className="inline-flex"
                          action={activateProspect}
                          onSubmit={(event) => {
                            if (!window.confirm('هل تريد إعادة تنشيط هذه العيادة وإضافتها إلى قائمة النشط؟')) {
                              event.preventDefault();
                            }
                          }}
                        >
                          <input type="hidden" name="id" value={prospect.id} />
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-1.5 py-1 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/25"
                          >
                            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                            إعادة تنشيط
                          </button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          </table>
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-[115] grid place-items-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm">
          <button type="button" aria-label="إغلاق تعديل بيانات العيادة" onClick={closeEdit} disabled={editBusy} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-edit-title" className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 id="prospect-edit-title" className="text-lg font-bold text-white">تعديل بيانات العيادة</h2>
            <p className="mt-1 text-sm text-slate-400">{editTarget.clinic_name}</p>
            <form
              className="mt-5 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                void saveEdit();
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-2 text-sm text-slate-300 sm:col-span-2">
                  <span>اسم العيادة</span>
                  <input
                    value={editClinicName}
                    onChange={(event) => setEditClinicName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={200}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-amber-400"
                  />
                </label>
                <label className="space-y-2 text-sm text-slate-300">
                  <span>الهاتف</span>
                  <input
                    type="tel"
                    dir="ltr"
                    value={editPhone}
                    onChange={(event) => setEditPhone(event.target.value)}
                    maxLength={50}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-left text-white outline-none focus:border-amber-400"
                  />
                </label>
                <label className="space-y-2 text-sm text-slate-300">
                  <span>البلد (رمز ISO من حرفين)</span>
                  <input
                    value={editCountry}
                    onChange={(event) => setEditCountry(event.target.value.toUpperCase())}
                    required
                    minLength={2}
                    maxLength={2}
                    pattern="[A-Za-z]{2}"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white uppercase outline-none focus:border-amber-400"
                  />
                </label>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-400">
                    الرقم الدولي:{' '}
                    <span dir="ltr" className="font-semibold text-emerald-200">
                      {editInternationalPhone || '—'}
                    </span>
                  </p>
                  {editPhone.trim() && !editInternationalPhone && (
                    <p role="alert" className="mt-1 text-xs text-red-300">تعذّر التحقق من الرقم لهذا البلد.</p>
                  )}
                </div>
                <label className="space-y-2 text-sm text-slate-300">
                  <span>البريد الإلكتروني</span>
                  <input
                    type="email"
                    dir="ltr"
                    value={editEmail}
                    onChange={(event) => setEditEmail(event.target.value)}
                    maxLength={254}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-left text-white outline-none focus:border-amber-400"
                  />
                </label>
                <label className="space-y-2 text-sm text-slate-300">
                  <span>الموقع الإلكتروني</span>
                  <input
                    type="url"
                    dir="ltr"
                    value={editWebsite}
                    onChange={(event) => setEditWebsite(event.target.value)}
                    maxLength={2048}
                    placeholder="https://example.com"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-left text-white outline-none focus:border-amber-400"
                  />
                </label>
              </div>
              {editError && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{editError}</p>}
              <div className="flex justify-end gap-3">
                <button type="button" onClick={closeEdit} disabled={editBusy} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">إلغاء</button>
                <button
                  type="submit"
                  disabled={editBusy || Boolean(editPhone.trim() && !editInternationalPhone)}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {editBusy && <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />}
                  حفظ
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm">
          <button type="button" aria-label="إغلاق تأكيد الحذف" onClick={() => setBulkDeleteOpen(false)} disabled={bulkDeleteBusy} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-bulk-delete-title" className="relative z-10 w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 id="prospect-bulk-delete-title" className="text-lg font-bold text-white">حذف نهائي للمحدد</h2>
            <p className="mt-3 text-sm text-slate-200">هل أنت متأكد من حذف {selectedIds.length} عيادة؟</p>
            <p className="mt-2 flex items-start gap-2 text-sm text-red-300">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>هذا الإجراء لا يمكن التراجع عنه — ستُحذف السجلات نهائياً من قاعدة البيانات، وسيتم تنزيل نسخة احتياطية CSV تلقائياً قبل الحذف.</span>
            </p>
            {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setBulkDeleteOpen(false)} disabled={bulkDeleteBusy} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">إلغاء</button>
              <button type="button" onClick={() => void deleteSelected()} disabled={bulkDeleteBusy || busy !== null} className="inline-flex items-center gap-2 rounded-xl bg-red-500 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-400 disabled:opacity-50">
                {bulkDeleteBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                حذف نهائي
              </button>
            </div>
          </section>
        </div>
      )}

      {batchPreview && (
        <div className="fixed inset-0 z-[105] grid place-items-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm">
          <button type="button" aria-label="إغلاق معاينة البريد" onClick={() => setBatchPreview(null)} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-batch-preview-title" className="relative z-10 w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 id="prospect-batch-preview-title" className="text-lg font-bold text-white">معاينة أول إيميل في الدفعة</h2>
            <p className="mt-2 text-sm text-slate-400">هذه معاينة فقط؛ لن يتم إرسال أي رسالة.</p>
            <p className="mt-4 text-sm font-semibold text-slate-200">{batchPreview.subject}</p>
            <pre className="mt-3 max-h-[60vh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm leading-7 text-slate-200">{batchPreview.body}</pre>
            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setBatchPreview(null)} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800">إغلاق</button>
            </div>
          </section>
        </div>
      )}

      {whatsappTarget && (
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm">
          <button type="button" aria-label="إغلاق WhatsApp" onClick={closeWhatsApp} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-whatsapp-title" className="relative z-10 w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 id="prospect-whatsapp-title" className="text-lg font-bold text-white">
              {whatsappStep === 'compose' ? 'التواصل عبر WhatsApp' : 'تسجيل نتيجة التواصل'}
            </h2>
            <p className="mt-2 text-sm text-slate-300">{whatsappTarget.clinic_name}</p>
            <p className="mt-1 text-sm text-slate-400" dir="ltr">
              {normalizedProspectPhone(whatsappTarget)
                ? normalizedProspectPhone(whatsappTarget)
                : whatsappTarget.phone}
            </p>
            {whatsappStep === 'compose' ? (
              <>
                <label className="mt-5 block space-y-2 text-sm text-slate-300">
                  <span>نص الرسالة</span>
                  <textarea
                    value={whatsappMessage}
                    onChange={(event) => setWhatsappMessage(event.target.value)}
                    rows={12}
                    maxLength={4000}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-emerald-400"
                  />
                </label>
                {whatsappError && <p role="alert" className="mt-3 text-sm text-red-300">{whatsappError}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button type="button" onClick={closeWhatsApp} disabled={whatsappBusy} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">إلغاء</button>
                  <button
                    type="button"
                    onClick={openWhatsAppChat}
                    disabled={whatsappBusy || !normalizedProspectPhone(whatsappTarget) || !whatsappMessage.trim()}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {whatsappBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    فتح WhatsApp
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-4 text-sm text-emerald-200">تم فتح WhatsApp وتسجيل محاولة التواصل. حدّث النتيجة بعد المحادثة.</p>
                {whatsappError && <p role="alert" className="mt-3 text-sm text-red-300">{whatsappError}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-3">
                  <button type="button" onClick={closeWhatsApp} disabled={whatsappBusy} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">إغلاق</button>
                  <button type="button" onClick={() => void updateWhatsAppAction('no_reply')} disabled={whatsappBusy} className="rounded-xl border border-amber-400/40 px-4 py-2.5 text-sm text-amber-200 hover:bg-amber-400/10 disabled:opacity-50">لم يرد</button>
                  <button type="button" onClick={() => void updateWhatsAppAction('replied')} disabled={whatsappBusy} className="rounded-xl border border-emerald-400/40 px-4 py-2.5 text-sm text-emerald-200 hover:bg-emerald-400/10 disabled:opacity-50">تم الرد</button>
                  <button type="button" onClick={() => void updateWhatsAppAction('meeting')} disabled={whatsappBusy} className="rounded-xl border border-cyan-400/40 px-4 py-2.5 text-sm text-cyan-200 hover:bg-cyan-400/10 disabled:opacity-50">اجتماع مؤهل</button>
                  <button type="button" onClick={() => void updateWhatsAppAction('rejected')} disabled={whatsappBusy} className="rounded-xl bg-red-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-400 disabled:opacity-50">غير مهتم</button>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {target && (
        <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-sm">
          <button type="button" aria-label="إغلاق إرسال البريد" onClick={closeEmail} className="absolute inset-0 cursor-default" />
          <section role="dialog" aria-modal="true" aria-labelledby="prospect-email-title" className="relative z-10 w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h2 id="prospect-email-title" className="text-lg font-bold text-white">إرسال بريد إلى {target.clinic_name}</h2>
            <p className="mt-1 text-sm text-slate-400" dir="ltr">{target.email}</p>
            <div className="mt-5 space-y-4">
              <label className="block space-y-2 text-sm text-slate-300"><span>الموضوع</span><input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={300} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-400" /></label>
              <label className="block space-y-2 text-sm text-slate-300"><span>نص الرسالة</span><textarea value={body} onChange={(event) => setBody(event.target.value)} rows={9} maxLength={20_000} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white outline-none focus:border-cyan-400" /></label>
              <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
                <label className="block space-y-2 text-sm text-slate-300">
                  <span>✏️ عدّل الرسالة بالعربية</span>
                  <textarea
                    value={regenerateInstructions}
                    onChange={(event) => setRegenerateInstructions(event.target.value)}
                    placeholder="مثال: أضف الوكلاء الموظفين والبحث المجاني والإعلانات"
                    rows={2}
                    maxLength={1000}
                    disabled={isRegenerating}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 text-sm text-white outline-none focus:border-violet-400 disabled:opacity-50"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleRegenerate()}
                  disabled={isRegenerating || busy !== null || !regenerateInstructions.trim()}
                  className="mt-2 rounded-lg bg-violet-600 px-3 py-1.5 text-sm text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {isRegenerating ? '⏳ جاري التوليد...' : '🤖 أعد التوليد بالـ AI'}
                </button>
              </div>
              {notice && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{notice}</p>}
              {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" onClick={() => void generateDraft()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-xl border border-violet-400/40 px-4 py-2.5 text-sm font-semibold text-violet-200 hover:bg-violet-400/10 disabled:opacity-50"><Sparkles className="h-4 w-4" /> توليد بالـ AI</button>
                <button type="button" onClick={closeEmail} disabled={busy !== null} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">إلغاء</button>
                <button type="button" onClick={() => void sendSingle()} disabled={busy !== null || !body.trim()} className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-50">{busy === 'single' && <Loader2 className="h-4 w-4 animate-spin" />} إرسال البريد</button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
