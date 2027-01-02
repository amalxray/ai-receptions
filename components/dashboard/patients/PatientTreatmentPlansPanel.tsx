'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileSignature,
  LayoutList,
  Link2,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { FdiToothPlanChart, getLinkedPlanItems, inferDentitionFromFdiAssignment, type FdiToothPlanItem } from './FdiToothPlanChart';
import { appendTreatmentPlanItem, areDuplicateTreatmentPlanItems, type FdiToothAssignment } from '@/lib/patients/treatmentPlans';
import { arabicPatientDisplay } from '@/lib/patients/arabicPatientDisplay';

type PlanItem = FdiToothPlanItem & {
  item_key: string;
  service_id: string | null;
  service_name_snapshot: string;
  description: string;
  diagnosis: string;
  clinical_note: string;
  stage_number: number;
  quantity: number;
  unit_price: number;
  line_subtotal: number;
  currency: string;
  pricing_source: 'clinic_service' | 'manual_estimate';
};
type Version = { id: string; version_number: number; status: string; title: string; items: PlanItem[]; currency: string; subtotal: number; discount_amount: number; tax_amount: number; total: number; approvals?: Array<Record<string, unknown>> };
type Plan = { id: string; title: string; current_approved_version_id: string | null; versions: Version[] };
const versionStatusAr: Record<string, string> = { draft: 'مسودة', pending_approval: 'بانتظار الموافقة', approved: 'معتمد', declined: 'مرفوض', superseded: 'مستبدل' };
type Service = { id: string; name: string; price: number | null; pricing_type: string; active: boolean; deleted_at?: string | null };
type DraftItem = { service_id: string; service_name: string; description: string; diagnosis: string; clinical_note: string; stage_number: number; quantity: number; unit_price_override: number | null; tooth_assignment: FdiToothAssignment };
type PlanDisplayItem = {
  id: string;
  status: FdiToothPlanItem['status'];
  tooth_assignment: FdiToothAssignment;
  service_name: string;
  description: string;
  diagnosis: string;
  stage_number: number;
};
const PROCEDURE_STATUS_LABELS: Record<FdiToothPlanItem['status'], string> = {
  required: 'مطلوب',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  deferred: 'مؤجل',
  cancelled: 'ملغي',
};
const PROCEDURE_STATUS_BADGES: Record<FdiToothPlanItem['status'], string> = {
  required: 'bg-blue-100 text-blue-900',
  in_progress: 'bg-indigo-100 text-indigo-900',
  completed: 'bg-emerald-100 text-emerald-900',
  deferred: 'bg-amber-100 text-amber-900',
  cancelled: 'bg-rose-100 text-rose-900',
};
const emptyAssignment: FdiToothAssignment = { system: 'FDI', scope: 'teeth', tooth_numbers: [] };
const errorText: Record<string, string> = {
  PLAN_ESTIMATE_REQUIRED: 'يلزم إدخال تقدير للخدمة قبل حفظ الخطة.',
  TREATMENT_ESTIMATE_PERMISSION_REQUIRED: 'لا تملك صلاحية إدخال تقدير مالي يدوي.',
  PLAN_VERSION_ALREADY_OPEN: 'توجد نسخة مسودة أو بانتظار الموافقة لهذه الخطة.',
  PLAN_VERSION_NOT_PENDING_APPROVAL: 'هذه النسخة لم تعد بانتظار الموافقة.',
  INVALID_PLAN_DRAFT: 'تحقق من بيانات الخطة والأسنان والأسعار.',
  PLAN_SAVE_FAILED: 'تعذر حفظ الخطة. حاول مجدداً.',
  PLAN_DECISION_FAILED: 'تعذر تسجيل قرار الموافقة.',
  PLAN_VERSION_ALREADY_DECIDED: 'تم اتخاذ قرار لهذه النسخة مسبقاً.',
  CLINICAL_PROVIDER_REQUIRED: 'هذه الوظيفة متاحة لطبيب أو ممارس سريري مرتبط بالعيادة.',
  TREATMENT_PLANS_NOT_AVAILABLE_FOR_NON_CLINIC: 'خطط العلاج متاحة لعيادات الأسنان فقط في هذه المرحلة.',
  Forbidden: 'ليست لديك الصلاحية اللازمة لهذا الإجراء.',
};

function money(value: number, currency: string) {
  try { return new Intl.NumberFormat('ar', { style: 'currency', currency }).format(value); }
  catch { return `${value.toFixed(2)} ${currency}`; }
}
function assignmentLabel(assignment: FdiToothAssignment) {
  if (assignment.scope === 'full_mouth') return 'كامل الفم';
  return assignment.tooth_numbers.length ? `FDI ${assignment.tooth_numbers.join('، ')}` : 'لم تُحدد الأسنان';
}
function apiError(body: { error?: string } | null) { return errorText[body?.error ?? ''] ?? body?.error ?? 'حدث خطأ غير متوقع.'; }
function toDisplayItems(editable: boolean, draftItems: DraftItem[], currentItems: PlanItem[]): PlanDisplayItem[] {
  if (!editable) {
    return currentItems.map((item) => ({
      id: item.id,
      status: item.status,
      tooth_assignment: item.tooth_assignment,
      service_name: item.service_name_snapshot,
      description: item.description ?? '',
      diagnosis: item.diagnosis ?? '',
      stage_number: item.stage_number,
    }));
  }

  return draftItems.map((item, index) => ({
    id: `draft-${index}`,
    status: 'required',
    tooth_assignment: item.tooth_assignment,
    service_name: item.service_name,
    description: item.description,
    diagnosis: item.diagnosis,
    stage_number: item.stage_number,
  }));
}

function HolographicCard({
  id,
  title,
  summary,
  icon,
  open,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  summary: string;
  icon: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <article
      data-treatment-card={id}
      className={`relative min-w-0 overflow-hidden rounded-[22px] border transition-all duration-300 motion-reduce:transition-none ${
        open
          ? 'border-cyan-300/90 bg-[radial-gradient(ellipse_at_8%_0%,rgba(34,211,238,0.22),transparent_52%),linear-gradient(135deg,rgba(255,255,255,0.96),rgba(224,242,254,0.86)_58%,rgba(238,242,255,0.88))] shadow-[0_0_0_1px_rgba(34,211,238,0.18),0_20px_55px_-28px_rgba(14,165,233,0.75),0_0_30px_-18px_rgba(99,102,241,0.75)]'
          : 'border-white/85 bg-[radial-gradient(ellipse_at_100%_0%,rgba(129,140,248,0.16),transparent_45%),linear-gradient(135deg,rgba(255,255,255,0.84),rgba(236,254,255,0.72)_55%,rgba(238,242,255,0.68))] shadow-[0_10px_35px_-24px_rgba(30,64,175,0.58)] hover:-translate-y-0.5 hover:border-cyan-300/90 hover:shadow-[0_0_0_1px_rgba(34,211,238,0.18),0_16px_38px_-20px_rgba(14,165,233,0.62)]'
      } backdrop-blur-xl`}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="group flex w-full items-start gap-3 px-4 py-3.5 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 sm:px-5"
      >
        <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border transition ${
          open
            ? 'border-cyan-300/80 bg-gradient-to-br from-cyan-100 to-indigo-100 text-indigo-700'
            : 'border-sky-100 bg-white/75 text-sky-700 group-hover:border-cyan-200 group-hover:text-indigo-700'
        }`}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-slate-900">{title}</span>
          <span className="mt-1 block break-words text-[11px] leading-5 text-slate-500" title={summary}>{summary}</span>
        </span>
        <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-500">
          {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
      </button>
      <div hidden={!open} className="border-t border-cyan-100/70 px-4 pb-4 pt-3 sm:px-5">
        {children}
      </div>
    </article>
  );
}

export default function PatientTreatmentPlansPanel({ clinicId, patientId, authHeaders, chartContext = 'plan', onChartContextChange }: {
  clinicId: string | null;
  patientId: string;
  authHeaders: () => Promise<Record<string, string>>;
  chartContext?: 'plan' | 'session';
  onChartContextChange?: (context: 'plan' | 'session') => void;
}) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [currency, setCurrency] = useState('ILS');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [activeItemKey, setActiveItemKey] = useState('');
  const [newAssignment, setNewAssignment] = useState<FdiToothAssignment>(emptyAssignment);
  const [dentition, setDentition] = useState<'permanent' | 'primary' | 'all'>('all');
  const [title, setTitle] = useState('خطة علاج جديدة');
  const [changeSummary, setChangeSummary] = useState('');
  const [discount, setDiscount] = useState('0');
  const [tax, setTax] = useState('0');
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [newServiceId, setNewServiceId] = useState('');
  const [newServiceName, setNewServiceName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDiagnosis, setNewDiagnosis] = useState('');
  const [newClinicalNote, setNewClinicalNote] = useState('');
  const [newStage, setNewStage] = useState('1');
  const [newQuantity, setNewQuantity] = useState('1');
  const [newOverride, setNewOverride] = useState('');
  const [consentMethod, setConsentMethod] = useState<'verbal_recorded' | 'signed_document' | 'electronic_signature'>('verbal_recorded');
  const [consentFiles, setConsentFiles] = useState<Array<{ id: string; original_filename?: string | null; file_type?: string; medical_category?: string; created_at?: string | null }>>([]);
  const [consentFileId, setConsentFileId] = useState('');
  const [decisionNote, setDecisionNote] = useState('');
  const [openCards, setOpenCards] = useState<Set<string>>(new Set());
  const initialPlanSelectionDone = useRef(false);

  const base = `/api/patients/${encodeURIComponent(patientId)}/treatment-plans?clinic_id=${encodeURIComponent(clinicId ?? '')}`;
  const reload = useCallback(async () => {
    if (!clinicId) return;
    const headers = await authHeaders();
    const [planResponse, serviceResponse] = await Promise.all([
      fetch(base, { headers, cache: 'no-store' }),
      fetch(`/api/clinic/services?clinic_id=${encodeURIComponent(clinicId)}`, { headers, cache: 'no-store' }),
    ]);
    const planBody = await planResponse.json().catch(() => null);
    const serviceBody = await serviceResponse.json().catch(() => null);
    if (!planResponse.ok) throw new Error(apiError(planBody));
    if (!serviceResponse.ok) throw new Error(apiError(serviceBody));
    const nextPlans = Array.isArray(planBody?.data) ? planBody.data : [];
    setPlans(nextPlans);
    setServices(Array.isArray(serviceBody?.data) ? serviceBody.data.filter((service: Service) => service.active && !service.deleted_at) : []);
    setCurrency(typeof serviceBody?.currency === 'string' ? serviceBody.currency : 'ILS');
    if (!initialPlanSelectionDone.current) {
      initialPlanSelectionDone.current = true;
      if (nextPlans[0]) {
        setSelectedPlanId(nextPlans[0].id);
        const editable = nextPlans[0].versions?.find((version: Version) => version.status === 'draft');
        const current = editable ?? nextPlans[0].versions?.[0];
        if (current) setSelectedVersionId(current.id);
      }
    }
  }, [authHeaders, base, clinicId]);

  useEffect(() => {
    let alive = true;
    void (async () => { try { await reload(); } catch (cause) { if (alive) setError(cause instanceof Error ? cause.message : 'تعذر تحميل الخطط.'); } })();
    return () => { alive = false; };
  }, [reload]);

  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId) ?? null;
  const selectedVersion = selectedPlan?.versions.find((version) => version.id === selectedVersionId) ?? null;
  const editable = !selectedVersion || selectedVersion.status === 'draft';
  const currentItems: PlanItem[] = selectedVersion?.items ?? [];
  const chartItems: FdiToothPlanItem[] = editable
    ? draftItems.map((item, index) => ({ id: `draft-${index}`, status: 'required', tooth_assignment: item.tooth_assignment }))
    : currentItems;
  const activeAssignment = editable
    ? draftItems.find((item, index) => `draft-${index}` === activeItemKey)?.tooth_assignment ?? newAssignment
    : currentItems.find((item) => item.item_key === activeItemKey)?.tooth_assignment ?? emptyAssignment;
  const activeDraftIndex = activeItemKey.startsWith('draft-') ? Number(activeItemKey.slice('draft-'.length)) : -1;
  const planSummary = useMemo(() => currentItems.reduce((sum, item) => sum + Number(item.line_subtotal || 0), 0), [currentItems]);

  const displayItems = toDisplayItems(editable, draftItems, currentItems);
  const selectedProcedures = useMemo(() => getLinkedPlanItems(displayItems, activeAssignment), [displayItems, activeAssignment]);
  useEffect(() => {
    if (dentition === 'all') return;
    setDentition(inferDentitionFromFdiAssignment(activeAssignment, dentition));
  }, [activeAssignment, dentition]);

  const newProcedureCandidate = {
    service_id: newServiceId === 'manual' ? null : newServiceId || null,
    service_name: newServiceId === 'manual' ? newServiceName : services.find((service) => service.id === newServiceId)?.name ?? '',
    description: newDescription,
    stage_number: Math.max(1, Number(newStage) || 1),
    tooth_assignment: newAssignment,
  };
  const newProcedureHasDuplicate = editable && draftItems.some((item) => areDuplicateTreatmentPlanItems(item, newProcedureCandidate));

  const selectVersion = (versionId: string) => {
    setSelectedVersionId(versionId);
    setActiveItemKey('');
  };
  useEffect(() => {
    const version = selectedPlan?.versions.find((entry) => entry.id === selectedVersionId);
    if (version?.status === 'draft') {
      setTitle(version.title);
      setDiscount(String(version.discount_amount ?? 0));
      setTax(String(version.tax_amount ?? 0));
      setDraftItems(version.items.map((item) => ({ service_id: item.service_id ?? '', service_name: item.service_name_snapshot, description: item.description ?? '', diagnosis: item.diagnosis ?? '', clinical_note: item.clinical_note ?? '', stage_number: item.stage_number, quantity: item.quantity, unit_price_override: item.pricing_source === 'manual_estimate' ? item.unit_price : null, tooth_assignment: item.tooth_assignment })));
    } else if (version) setDraftItems([]);
  }, [selectedPlan, selectedVersionId]);
  const request = async (url: string, method: string, body?: unknown) => {
    const headers = await authHeaders();
    const response = await fetch(url, { method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(apiError(payload));
    return payload?.data;
  };

  const startNewPlan = () => {
    setSelectedPlanId(''); setSelectedVersionId(''); setActiveItemKey(''); setNewAssignment(emptyAssignment); setNewServiceId(''); setNewServiceName(''); setNewDescription(''); setNewDiagnosis(''); setNewClinicalNote(''); setNewOverride(''); setTitle('خطة علاج جديدة'); setChangeSummary(''); setDiscount('0'); setTax('0'); setDraftItems([]); setNotice(''); setError('');
  };
  const startRevision = async () => {
    if (!selectedPlan || !selectedVersion || !['approved', 'declined', 'superseded'].includes(selectedVersion.status)) return;
    setBusy(true); setError('');
    try {
      const created = await request(`/api/patients/${encodeURIComponent(patientId)}/treatment-plans/${selectedPlan.id}/versions?clinic_id=${encodeURIComponent(clinicId ?? '')}`, 'POST', {
        title: selectedVersion.title, change_summary: 'مراجعة الخطة', discount_amount: selectedVersion.discount_amount, tax_amount: selectedVersion.tax_amount,
        items: selectedVersion.items.map((item) => ({ service_id: item.service_id, service_name: item.service_name_snapshot, description: item.description ?? '', diagnosis: item.diagnosis ?? '', clinical_note: item.clinical_note ?? '', stage_number: item.stage_number, quantity: item.quantity, unit_price_override: item.pricing_source === 'manual_estimate' ? item.unit_price : null, tooth_assignment: item.tooth_assignment })),
      });
      await reload(); setSelectedPlanId(selectedPlan.id); setSelectedVersionId(created.versionId); setNotice('أُنشئت مسودة إصدار جديد؛ الإصدار المعتمد السابق لم يتغير.');
      setTitle(selectedVersion.title); setDiscount(String(selectedVersion.discount_amount)); setTax(String(selectedVersion.tax_amount));
      setDraftItems(selectedVersion.items.map((item) => ({ service_id: item.service_id ?? '', service_name: item.service_name_snapshot, description: item.description ?? '', diagnosis: item.diagnosis ?? '', clinical_note: item.clinical_note ?? '', stage_number: item.stage_number, quantity: item.quantity, unit_price_override: item.pricing_source === 'manual_estimate' ? item.unit_price : null, tooth_assignment: item.tooth_assignment })));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إنشاء الإصدار.'); }
    finally { setBusy(false); }
  };

  const addDraftItem = () => {
    const isManual = newServiceId === 'manual';
    const service = services.find((entry) => entry.id === newServiceId);
    if ((!isManual && !service) || !newDescription.trim()) { setError('اختر خدمة وأدخل وصف الإجراء.'); return; }
    if (newOverride !== '' && (!Number.isFinite(Number(newOverride)) || Number(newOverride) < 0)) {
      setError('أدخل تقديراً مالياً صالحاً غير سالب.'); return;
    }
    if (isManual && (!newServiceName.trim() || newOverride === '' || !Number.isFinite(Number(newOverride)))) {
      setError('الإجراء اليدوي يتطلب اسماً ووصفاً وتقديراً مالياً واضحاً.'); return;
    }
    const assignment = newAssignment;
    if (assignment.scope === 'teeth' && !assignment.tooth_numbers.length) { setError('اختر سناً واحداً أو أكثر، أو اختر كامل الفم.'); return; }
    const candidate = {
      service_id: isManual ? null : service!.id,
      service_name: isManual ? newServiceName.trim() : service!.name,
      description: newDescription.trim(),
      stage_number: Math.max(1, Number(newStage) || 1),
      tooth_assignment: assignment,
    };
    const nextItems = appendTreatmentPlanItem(draftItems, {
      service_id: isManual ? '' : service!.id,
      service_name: candidate.service_name,
      description: candidate.description,
      diagnosis: newDiagnosis.trim(),
      clinical_note: newClinicalNote.trim(),
      stage_number: candidate.stage_number,
      quantity: Math.max(0.01, Number(newQuantity) || 1),
      unit_price_override: isManual || newOverride !== '' ? Number(newOverride) : null,
      tooth_assignment: assignment,
    });
    if (!nextItems.ok) {
      setError('هذا الإجراء مرتبط بالفعل بالسن المحدد في المرحلة نفسها.');
      return;
    }
    setDraftItems(nextItems.items);
    setNewServiceId(''); setNewServiceName(''); setNewDescription(''); setNewDiagnosis(''); setNewClinicalNote(''); setNewOverride(''); setNewAssignment(emptyAssignment); setActiveItemKey(''); setError('');
  };
  const syncActiveAssignment = (assignment: FdiToothAssignment) => {
    if (!editable) return;
    if (!activeItemKey) { setNewAssignment(assignment); return; }
    const index = Number(activeItemKey.replace('draft-', ''));
    if (!Number.isInteger(index) || !draftItems[index]) return;
    const updatedItem = { ...draftItems[index], tooth_assignment: assignment };
    if (draftItems.some((item, itemIndex) => itemIndex !== index && areDuplicateTreatmentPlanItems(item, updatedItem))) {
      setError('هذا الإجراء مرتبط بالفعل بالسن المحدد في المرحلة نفسها.');
      return;
    }
    setDraftItems((items) => items.map((item, itemIndex) => itemIndex === index ? updatedItem : item));
    setError('');
  };
  const persist = async (submit: boolean) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const payload = { title, change_summary: changeSummary, discount_amount: Number(discount), tax_amount: Number(tax), items: draftItems.map((item) => ({ service_id: item.service_id || null, service_name: item.service_name, description: item.description, diagnosis: item.diagnosis, clinical_note: item.clinical_note, stage_number: item.stage_number, quantity: item.quantity, unit_price_override: item.unit_price_override, tooth_assignment: item.tooth_assignment })) };
      let planId = selectedPlanId; let versionId = selectedVersionId;
      if (!selectedPlanId) {
        const created = await request(base, 'POST', payload);
        planId = created.planId; versionId = created.versionId;
      } else if (selectedVersion?.status === 'draft') {
        await request(`/api/patients/${encodeURIComponent(patientId)}/treatment-plans/${selectedPlanId}/versions/${selectedVersionId}?clinic_id=${encodeURIComponent(clinicId ?? '')}`, 'PATCH', payload);
      } else throw new Error('أنشئ إصداراً جديداً قبل تعديل خطة معتمدة.');
      if (submit) await request(`/api/patients/${encodeURIComponent(patientId)}/treatment-plans/${planId}/versions/${versionId}/submit?clinic_id=${encodeURIComponent(clinicId ?? '')}`, 'POST', {});
      await reload(); setSelectedPlanId(planId); setSelectedVersionId(versionId); setNotice(submit ? 'أُرسلت النسخة للطبيب المفوض لتوثيق قرار المريض.' : 'حُفظت المسودة بنجاح.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر حفظ الخطة.'); }
    finally { setBusy(false); }
  };
  const decide = async (decision: 'approved' | 'declined') => {
    if (!selectedPlan || !selectedVersion) return;
    if (decision === 'approved' && consentMethod !== 'verbal_recorded' && !consentFileId) { setError('اختر ملف الموافقة أو التوقيع من ملفات المريض أولاً.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      await request(`/api/patients/${encodeURIComponent(patientId)}/treatment-plans/${selectedPlan.id}/versions/${selectedVersion.id}/decision?clinic_id=${encodeURIComponent(clinicId ?? '')}`, 'POST', {
        decision, consent_method: consentMethod, patient_name: 'المريض', consent_document_file_id: consentMethod === 'signed_document' ? consentFileId : null, signature_file_id: consentMethod === 'electronic_signature' ? consentFileId : null, note: decisionNote,
      });
      await reload(); setNotice(decision === 'approved' ? 'سُجلت موافقة المريض على هذا الإصدار.' : 'سُجل رفض هذه النسخة.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر حفظ القرار.'); }
    finally { setBusy(false); }
  };
  const loadConsentFiles = async () => {
    const headers = await authHeaders();
    const files: Array<{ id: string; original_filename?: string | null; file_type?: string; medical_category?: string; created_at?: string | null }> = [];
    let cursor: { created_at: string; id: string } | null = null;
    for (let page = 0; page < 100; page += 1) {
      const params = new URLSearchParams({ clinic_id: clinicId ?? '', patient_id: patientId, limit: '200' });
      if (cursor) {
        params.set('cursor_created_at', cursor.created_at);
        params.set('cursor_id', cursor.id);
      }
      const response = await fetch(`/api/clinic/medical-files/list?${params}`, { headers, cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(apiError(body));
      if (Array.isArray(body?.data)) files.push(...body.data);
      if (!body?.has_more || !body?.next_cursor?.created_at || !body?.next_cursor?.id) break;
      cursor = body.next_cursor;
    }
    setConsentFiles(files);
  };

  if (!clinicId) return <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">جارٍ تحميل سياق العيادة…</div>;
  const visibleItems = editable ? draftItems.map((item, index) => ({ ...item, id: `draft-${index}`, item_key: `draft-${index}`, service_name_snapshot: item.service_name, line_subtotal: (item.unit_price_override ?? services.find((service) => service.id === item.service_id)?.price ?? 0) * item.quantity })) : currentItems;
  const chartContextIsPlan = chartContext === 'plan';
  const toggleCard = (id: string) => {
    setOpenCards((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return <section className="relative min-w-0 space-y-4 overflow-hidden rounded-[28px] border border-cyan-200/90 bg-[radial-gradient(ellipse_at_8%_0%,rgba(34,211,238,0.2),transparent_34%),radial-gradient(ellipse_at_95%_18%,rgba(129,140,248,0.17),transparent_32%),linear-gradient(135deg,rgba(224,242,254,0.9),rgba(255,255,255,0.82)_46%,rgba(237,233,254,0.8)_72%,rgba(209,250,229,0.74))] p-2 shadow-[0_24px_70px_-34px_rgba(14,165,233,0.8),0_0_0_1px_rgba(255,255,255,0.8)] backdrop-blur-2xl sm:p-4" dir="rtl" aria-label="خطة العلاج ومخطط الأسنان" data-patient-medical-form>
    <header className="relative flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-white/80 bg-white/55 p-4 shadow-[0_12px_35px_-24px_rgba(30,64,175,0.7)] backdrop-blur-xl">
      <div className="min-w-0"><h2 className="text-base font-extrabold text-slate-950 sm:text-lg">خطة العلاج ومخطط الأسنان</h2><p className="mt-1 text-xs leading-5 text-slate-600">الخطة تصف العلاج المطلوب؛ لا تسجل جلسات منفذة أو فواتير أو دفعات.</p></div>
      <button type="button" onClick={startNewPlan} className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-cyan-300/70 bg-gradient-to-l from-cyan-500 to-indigo-600 px-4 text-sm font-bold text-white shadow-[0_10px_28px_-16px_rgba(79,70,229,0.9)] transition hover:-translate-y-0.5"><Plus size={16} /> خطة جديدة</button>
    </header>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    <div className="min-w-0 space-y-4">
        <aside data-chart-context={chartContextIsPlan ? 'plan' : 'session'} className="relative min-w-0 overflow-hidden rounded-[24px] border border-cyan-300/80 bg-[radial-gradient(ellipse_at_12%_0%,rgba(34,211,238,0.16),transparent_46%),linear-gradient(145deg,rgba(255,255,255,0.8),rgba(224,242,254,0.66)_52%,rgba(238,242,255,0.72))] p-1.5 shadow-[0_0_0_1px_rgba(255,255,255,0.9),0_18px_55px_-30px_rgba(14,165,233,0.72)] backdrop-blur-xl sm:p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-sm font-extrabold text-slate-950">مخطط الأسنان</p><p className="mt-0.5 text-[11px] text-slate-500">FDI / ISO 3950</p></div>
            <div className="flex flex-wrap gap-1.5"><button onClick={() => setDentition('all')} className={`min-h-9 rounded-xl px-3 text-xs font-bold ${dentition === 'all' ? 'bg-gradient-to-l from-cyan-500 to-indigo-600 text-white' : 'border border-cyan-100 bg-white/80 text-slate-600'}`}>الكل</button><button onClick={() => setDentition('permanent')} className={`min-h-9 rounded-xl px-3 text-xs font-bold ${dentition === 'permanent' ? 'bg-gradient-to-l from-cyan-500 to-indigo-600 text-white' : 'border border-cyan-100 bg-white/80 text-slate-600'}`}>دائمة</button><button onClick={() => setDentition('primary')} className={`min-h-9 rounded-xl px-3 text-xs font-bold ${dentition === 'primary' ? 'bg-gradient-to-l from-cyan-500 to-indigo-600 text-white' : 'border border-cyan-100 bg-white/80 text-slate-600'}`}>لبنية</button></div>
          </div>
          <div className="mt-3"><FdiToothPlanChart dentition={dentition} assignment={activeAssignment} items={chartItems} onAssignmentChange={syncActiveAssignment} /></div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600"><span><i className="me-1 inline-block h-2.5 w-2.5 rounded-full bg-blue-500" />ضمن الخطة</span><span><i className="me-1 inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />مؤجل</span><span><i className="me-1 inline-block h-2.5 w-2.5 rounded-full bg-green-600" />مكتمل</span><span><i className="me-1 inline-block h-2.5 w-2.5 rounded-full bg-indigo-500" />محدد</span></div>
          <p className="mt-2 text-xs text-slate-500">{activeItemKey ? `نطاق الإجراء المحدد: ${assignmentLabel(activeAssignment)}` : `نطاق الإجراء الجديد: ${assignmentLabel(newAssignment)}. اختر الأسنان قبل الإضافة.`}</p>
        </aside>
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        <HolographicCard id="plan-info" title="معلومات خطة العلاج" summary={`${arabicPatientDisplay(title)} · ${selectedVersion ? versionStatusAr[selectedVersion.status] ?? 'حالة محفوظة' : 'مسودة جديدة'}`} icon={<ClipboardList size={18} />} open={openCards.has('plan-info')} onToggle={() => toggleCard('plan-info')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-700">الخطة<select value={selectedPlanId} onChange={(event) => { const planId = event.target.value; const plan = plans.find((entry) => entry.id === planId); setSelectedPlanId(planId); setActiveItemKey(''); const version = plan?.versions.find((entry) => entry.status === 'draft') ?? plan?.versions[0]; setSelectedVersionId(version?.id ?? ''); if (!version) setDraftItems([]); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">{!selectedPlanId && <option value="">مسودة جديدة</option>}{plans.map((plan) => <option key={plan.id} value={plan.id}>{arabicPatientDisplay(plan.title)}</option>)}</select></label>
          </div>
          {selectedPlan && <details className="mt-3 rounded-xl border border-cyan-100 bg-white/60 p-3">
            <summary className="cursor-pointer text-xs font-bold text-slate-700">تاريخ الخطة والنسخ السابقة</summary>
            <label className="mt-3 block text-xs font-semibold text-slate-700">اختر نسخة للعرض أو التعديل<select value={selectedVersionId} onChange={(event) => selectVersion(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">{selectedPlan.versions.map((version) => <option key={version.id} value={version.id}>نسخة {version.version_number} · {versionStatusAr[version.status] ?? 'حالة محفوظة'}</option>)}</select></label>
          </details>}
          <label className="mt-3 block text-xs font-semibold text-slate-700">عنوان الخطة<input disabled={!editable} value={arabicPatientDisplay(title)} onChange={(event) => setTitle(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-100" /></label>
          {editable && <label className="mt-3 block text-xs font-semibold text-slate-700">ملخص التغيير<input value={changeSummary} onChange={(event) => setChangeSummary(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" placeholder="سبب أو ملخص التعديل" /></label>}
        </HolographicCard>
        <HolographicCard id="linked-procedures" title="الإجراءات المرتبطة بالأسنان" summary={`${selectedProcedures.length} إجراءات · ${assignmentLabel(activeAssignment)}`} icon={<Link2 size={18} />} open={openCards.has('linked-procedures')} onToggle={() => toggleCard('linked-procedures')}>
          <div className="rounded-xl border border-cyan-100/80 bg-white/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-900">إجراءات الخطة المرتبطة بالأسنان المحددة</h3>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700">{selectedProcedures.length}</span>
            </div>
            {activeAssignment.scope === 'teeth' && activeAssignment.tooth_numbers.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-600">اختر سناً أو أكثر في المخطط لعرض إجراءات الخطة المرتبطة به.</p>
            ) : selectedProcedures.length === 0 ? (
              <p className="mt-2 text-[11px] text-slate-700">لا توجد إجراءات خطة مرتبطة بهذه الأسنان. يمكنك إنشاء إجراء جديد وربطه بالخطة.</p>
            ) : (
              <>
                {activeAssignment.scope === 'full_mouth' && <p className="mt-1 text-[10px] font-semibold text-amber-800">النطاق كامل الفم: تُعرض جميع عناصر الخطة.</p>}
                <ul className="mt-2 max-h-64 space-y-2 overflow-auto">
                  {selectedProcedures.map((item) => (
                    <li key={item.id} className="rounded-lg border border-slate-200 bg-white p-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <b className="text-xs text-slate-900">{arabicPatientDisplay(item.service_name)}</b>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">المرحلة {item.stage_number}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${PROCEDURE_STATUS_BADGES[item.status]}`}>{PROCEDURE_STATUS_LABELS[item.status]}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600">{arabicPatientDisplay(item.description) || '—'}</p>
                      <p className="mt-1 text-[10px] text-slate-500">الأسنان: {assignmentLabel(item.tooth_assignment)} · التشخيص: {arabicPatientDisplay(item.diagnosis) || '—'}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-2 text-[10px] leading-5 text-slate-500">حالة السن في المخطط تُظهر علاقتها بالخطة فقط، بينما حالة الإجراء هنا هي حالة العنصر السريرية الفعلية ولا تُخلط بينهما.</p>
          </div>
          {editable && activeDraftIndex >= 0 && draftItems[activeDraftIndex] && <div className="mt-3 grid gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">تشخيص الإجراء المحدد<input value={draftItems[activeDraftIndex].diagnosis} onChange={(event) => setDraftItems((items) => items.map((item, index) => index === activeDraftIndex ? { ...item, diagnosis: event.target.value } : item))} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3" /></label><label className="text-xs font-semibold text-slate-700">ملاحظة سريرية<input value={draftItems[activeDraftIndex].clinical_note} onChange={(event) => setDraftItems((items) => items.map((item, index) => index === activeDraftIndex ? { ...item, clinical_note: event.target.value } : item))} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3" /></label></div>}
        </HolographicCard>
        {editable && <HolographicCard id="add-procedure" title="إضافة إجراء جديد" summary={newServiceId ? (newServiceId === 'manual' ? newServiceName || 'إجراء يدوي' : services.find((service) => service.id === newServiceId)?.name ?? 'خدمة محددة') : 'اختر خدمة وحدد الأسنان'} icon={<Plus size={18} />} open={openCards.has('add-procedure')} onToggle={() => toggleCard('add-procedure')}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900">إضافة إجراء إلى المسودة</h3>
            {activeItemKey && <button type="button" onClick={() => { setActiveItemKey(''); setNewAssignment(emptyAssignment); setError(''); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"><Plus size={14} /> إجراء جديد</button>}
          </div>
          <label className="mt-3 block text-xs font-semibold text-slate-700">الخدمة<select value={newServiceId} onChange={(event) => setNewServiceId(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">اختر خدمة من كتالوج العيادة</option>{services.map((service) => <option key={service.id} value={service.id}>{arabicPatientDisplay(service.name)} · {service.price == null ? 'يحتاج تقديراً' : money(service.price, currency)}</option>)}<option value="manual">إجراء يدوي غير موجود في الكتالوج</option></select></label>
          {newServiceId === 'manual' && <label className="mt-3 block text-xs font-semibold text-slate-700">اسم الإجراء اليدوي<input value={newServiceName} onChange={(event) => setNewServiceName(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>}
          <label className="mt-3 block text-xs font-semibold text-slate-700">وصف الإجراء<input value={newDescription} onChange={(event) => setNewDescription(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label>
          <div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">التشخيص<input value={newDiagnosis} onChange={(event) => setNewDiagnosis(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm" /></label><label className="text-xs font-semibold text-slate-700">ملاحظة سريرية<textarea value={newClinicalNote} onChange={(event) => setNewClinicalNote(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 p-2 text-sm" /></label></div>
          <div className="mt-3 grid grid-cols-3 gap-2"><label className="text-xs font-semibold text-slate-700">المرحلة<input type="number" min="1" value={newStage} onChange={(event) => setNewStage(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-2" /></label><label className="text-xs font-semibold text-slate-700">الكمية<input type="number" min="0.01" step="any" value={newQuantity} onChange={(event) => setNewQuantity(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-2" /></label><label className="text-xs font-semibold text-slate-700">{newServiceId === 'manual' ? 'التقدير المطلوب' : 'تقدير يدوي (اختياري)'}<input type="number" min="0" step="0.01" required={newServiceId === 'manual'} value={newOverride} onChange={(event) => setNewOverride(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-2" placeholder={newServiceId === 'manual' ? 'أدخل السعر' : 'اختياري'} /></label></div>
          <p className="mt-2 text-xs text-slate-500">تُثبت الأسعار والتقديرات والخصومات والضريبة بعملة العيادة ({currency}). حدد الأسنان في المخطط أو اختر «كامل الفم» قبل إضافة الإجراء. التقدير اليدوي والخصم والضريبة تتطلب صلاحية مالية مناسبة.</p>
          {newAssignment.scope === 'teeth' && newAssignment.tooth_numbers.length > 0 && newProcedureHasDuplicate && <p role="alert" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] font-semibold text-amber-900">الإجراء نفسه موجود بالفعل على هذا السن في المرحلة نفسها. يمكنك اختيار إجراء مختلف أو مرحلة أخرى.</p>}
          <button type="button" onClick={addDraftItem} disabled={busy || newProcedureHasDuplicate} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-200 px-4 text-sm font-bold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={15} /> إضافة إجراء</button>
        </HolographicCard>}
        <HolographicCard id="plan-items" title="عناصر الخطة" summary={`${visibleItems.length} عناصر · ${assignmentLabel(activeAssignment)}`} icon={<LayoutList size={18} />} open={openCards.has('plan-items')} onToggle={() => toggleCard('plan-items')}>
          <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold text-slate-900">عناصر الخطة</h3>{!editable && selectedVersion && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600">{versionStatusAr[selectedVersion.status] ?? 'حالة محفوظة'}</span>}</div>
          {visibleItems.length ? <div className="space-y-2">{visibleItems.map((item, index) => <div key={item.id} className={`rounded-xl border p-3 ${activeItemKey === item.id ? 'border-indigo-400 bg-indigo-50/60' : 'border-slate-200'}`}><div className="flex items-start gap-2"><button type="button" onClick={() => { setActiveItemKey(item.id); const nums = item.tooth_assignment.scope === 'teeth' ? item.tooth_assignment.tooth_numbers : []; if (nums.length) setDentition(nums[0] >= 50 ? 'primary' : 'permanent'); }} className="min-w-0 flex-1 text-right"><span className="block text-sm font-bold text-slate-900">{arabicPatientDisplay(item.service_name_snapshot)}</span><span className="mt-1 block text-xs text-slate-500">{arabicPatientDisplay(item.description) || '—'} · المرحلة {item.stage_number}</span>{item.diagnosis && <span className="mt-1 block text-xs text-slate-600">التشخيص: {arabicPatientDisplay(item.diagnosis)}</span>}{item.clinical_note && <span className="mt-1 block text-xs text-slate-600">ملاحظة: {arabicPatientDisplay(item.clinical_note)}</span>}<span className="mt-1 block text-xs font-semibold text-indigo-700">{assignmentLabel(item.tooth_assignment)}</span></button>{editable && <button aria-label="حذف من المسودة" onClick={() => { setDraftItems((items) => items.filter((_, itemIndex) => itemIndex !== index)); if (activeItemKey === item.id) setActiveItemKey(''); }} className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><X size={16} /></button>}</div>{editable && <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2"><label className="text-[11px] font-semibold text-slate-600">وصف<input value={arabicPatientDisplay(draftItems[index]?.description ?? '')} onChange={(event) => setDraftItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, description: event.target.value } : entry))} className="mt-1 min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs" /></label><label className="text-[11px] font-semibold text-slate-600">المرحلة<input type="number" min="1" max="50" value={draftItems[index]?.stage_number ?? 1} onChange={(event) => setDraftItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, stage_number: Number(event.target.value) } : entry))} className="mt-1 min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs" /></label><label className="text-[11px] font-semibold text-slate-600">الكمية<input type="number" min="0.01" step="any" value={draftItems[index]?.quantity ?? 1} onChange={(event) => setDraftItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, quantity: Number(event.target.value) } : entry))} className="mt-1 min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs" /></label><label className="text-[11px] font-semibold text-slate-600">تقدير يدوي (اختياري)<input type="number" min="0" step="0.01" value={draftItems[index]?.unit_price_override ?? ''} onChange={(event) => setDraftItems((items) => items.map((entry, itemIndex) => itemIndex === index ? { ...entry, unit_price_override: event.target.value === '' ? null : Number(event.target.value) } : entry))} className="mt-1 min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs" /></label></div>}<div className="mt-2 text-xs font-bold text-slate-700">{money(item.line_subtotal, currency)}</div></div>)}</div> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">لا توجد إجراءات في هذا الإصدار.</p>}
        </HolographicCard>
        <HolographicCard id="financial-summary" title="الملخص المالي" summary={`${selectedVersion ? money(selectedVersion.total, selectedVersion.currency || currency) : money(editable ? visibleItems.reduce((sum, item) => sum + item.line_subtotal, 0) : planSummary, currency)} · ${selectedVersion?.currency || currency}`} icon={<Calculator size={18} />} open={openCards.has('financial-summary')} onToggle={() => toggleCard('financial-summary')}>
          {selectedVersion && <div className="border-b border-cyan-100/70 pb-3 text-sm">
            <div className="flex justify-between"><span>الإجمالي قبل الخصم والضريبة</span><b>{money(editable ? visibleItems.reduce((sum, item) => sum + item.line_subtotal, 0) : planSummary, currency)}</b></div>
            <div className="mt-1 flex justify-between text-slate-600"><span>الإجمالي المعتمد/المسجل</span><b>{money(selectedVersion.total, selectedVersion.currency || currency)}</b></div>
          </div>}
          {editable && <div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold text-slate-700">خصم<input type="number" min="0" step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-cyan-100 bg-white/85 px-2" /></label><label className="text-xs font-semibold text-slate-700">ضريبة<input type="number" min="0" step="0.01" value={tax} onChange={(event) => setTax(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-cyan-100 bg-white/85 px-2" /></label></div>}
        </HolographicCard>
        <HolographicCard id="save-plan" title="حفظ واعتماد الخطة" summary={selectedVersion ? versionStatusAr[selectedVersion.status] ?? 'حالة محفوظة' : 'مسودة جديدة'} icon={<ShieldCheck size={18} />} open={openCards.has('save-plan')} onToggle={() => toggleCard('save-plan')}>
          {editable ? <div className="flex flex-wrap gap-2"><button disabled={busy || draftItems.length === 0} onClick={() => void persist(false)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-cyan-200 bg-white/85 px-3 text-sm font-bold text-slate-700 shadow-sm disabled:opacity-50"><Save size={15} /> حفظ المسودة</button><button disabled={busy || draftItems.length === 0} onClick={() => void persist(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-300/70 bg-gradient-to-l from-cyan-500 to-indigo-600 px-3 text-sm font-bold text-white disabled:opacity-50"><Send size={15} /> إرسال للموافقة</button></div> : null}
          {selectedVersion?.status === 'pending_approval' && <div className="mt-4 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-sm font-bold text-amber-900">توثيق قرار المريض</p><label className="block text-xs font-semibold text-slate-700">طريقة الموافقة<select value={consentMethod} onChange={(event) => { setConsentMethod(event.target.value as typeof consentMethod); if (event.target.value !== 'verbal_recorded') void loadConsentFiles().catch((cause) => setError(cause instanceof Error ? cause.message : 'تعذر تحميل الملفات.')); }} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2"><option value="verbal_recorded">موافقة شفهية موثقة</option><option value="signed_document">مستند موقع</option><option value="electronic_signature">توقيع إلكتروني مرفق</option></select></label>{consentMethod !== 'verbal_recorded' && <label className="block text-xs font-semibold text-slate-700">ملف الموافقة<select value={consentFileId} onChange={(event) => setConsentFileId(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2"><option value="">اختر ملفاً موجوداً للمريض</option>{consentFiles.map((file) => <option key={file.id} value={file.id}>{arabicPatientDisplay(file.original_filename ?? file.id)}</option>)}</select></label>}<label className="block text-xs font-semibold text-slate-700">ملاحظة القرار<textarea value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} className="mt-1 min-h-16 w-full rounded-lg border border-slate-300 p-2" /></label><div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => void decide('approved')} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white"><Check size={15} /> اعتماد بموافقة المريض</button><button disabled={busy} onClick={() => void decide('declined')} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-300 px-3 text-sm font-bold text-rose-700"><X size={15} /> تسجيل الرفض</button></div></div>}
          {selectedVersion && ['approved', 'declined', 'superseded'].includes(selectedVersion.status) && <button disabled={busy} onClick={() => void startRevision()} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-200 px-3 text-sm font-bold text-indigo-700"><RefreshCw size={15} /> إنشاء إصدار جديد</button>}
        </HolographicCard>
      </div>
    </div>
  </section>;
}
