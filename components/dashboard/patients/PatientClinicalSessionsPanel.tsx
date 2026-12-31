'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2, FileText, Image as ImageIcon, Printer, Plus, Save, Send, X } from 'lucide-react';
import {
  FdiToothPlanChart,
  inferDentitionFromFdiAssignment,
  type FdiToothPlanItem,
} from '@/components/dashboard/patients/FdiToothPlanChart';
import {
  hasDuplicatePlannedProcedureSelection,
  summarizePlanItemToothProgress,
} from '@/lib/patients/clinicalSessions';
import type { FdiToothAssignment } from '@/lib/patients/treatmentPlans';
import { arabicPatientDisplay } from '@/lib/patients/arabicPatientDisplay';
import SignedImagePreviewButton from '@/components/dashboard/clinic/SignedImagePreviewButton';
import PatientPdfPreviewButton from '@/components/dashboard/patients/PatientPdfPreviewButton';

type PlanItem = {
  id: string;
  service_id: string | null;
  service_name_snapshot: string;
  description: string;
  diagnosis: string;
  tooth_assignment: FdiToothAssignment;
  stage_number: number;
};
type PlanVersion = { id: string; version_number: number; status: string; items: PlanItem[] };
type Plan = { id: string; title: string; versions: PlanVersion[] };
type Provider = { id: string; name: string; title?: string | null; provider_type?: string; active?: boolean };
type ExistingPatientFile = { id: string; file_type: string; mime_type: string; original_filename: string | null; created_at: string | null };
type ToothExecution = { tooth_number: number; execution_status: 'partial' | 'completed'; note: string };
type ProcedureDraft = {
  key: string;
  planId: string;
  versionId: string;
  itemId: string;
  serviceId: string;
  name: string;
  description: string;
  diagnosis: string;
  completionCriterion: string;
  assignment: FdiToothAssignment;
  stageNumber: number;
  status: 'partial' | 'completed' | 'not_performed';
  quantity: string;
  note: string;
  materials: string;
  teeth: ToothExecution[];
};
type Session = Record<string, any> & {
  id: string;
  status: 'draft' | 'finalized' | 'superseded' | 'voided';
  procedures: Array<Record<string, any>>;
  events: Array<Record<string, any>>;
  files: Array<Record<string, any>>;
};

const blankAssignment: FdiToothAssignment = { system: 'FDI', scope: 'teeth', tooth_numbers: [] };

const sessionErrorAr: Record<string, string> = {
  PROVIDER_LINK_AMBIGUOUS: 'يوجد أكثر من ربط للطبيب المسؤول. اختر الطبيب المسؤول صراحةً ثم أعد الحفظ.',
  CLINICAL_PROVIDER_REQUIRED: 'حسابك غير مرتبط بسجل طبيب نشط في هذه العيادة. راجع إعدادات الفريق لربط حسابك بطبيب أو ممارس سريري مخول، أو تأكد من أن الطبيب المسؤول في الجلسة مرتبط بحسابك.',
  CLINICAL_PROVIDER_LOOKUP_FAILED: 'تعذر التحقق من ربط الطبيب. بقيت المدخلات محفوظة في الشاشة؛ حاول مجدداً.',
  TREATMENT_SESSION_SAVE_FAILED: 'تعذر حفظ المسودة في قاعدة البيانات. بقيت المدخلات في الشاشة؛ راجع الإجراء والأسنان المرتبطة.',
  PLAN_ITEM_LOOKUP_FAILED: 'تعذر التحقق من عنصر الخطة. بقيت المدخلات في الشاشة؛ حاول مجدداً.',
  PLAN_ITEM_NOT_FOUND: 'عنصر الخطة غير موجود أو لا يطابق الإصدار المحدد.',
  TREATMENT_PLAN_VERSION_NOT_APPROVED: 'إصدار الخطة المحدد غير معتمد.',
  EXECUTED_TEETH_OUTSIDE_APPROVED_PLAN_ITEM: 'الأسنان المحددة تتجاوز نطاق الإجراء المعتمد.',
  TREATMENT_SESSION_NOT_FOUND: 'لم يُعثر على الجلسة المطلوبة.',
  TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED: 'يلزم تحديد الطبيب وتاريخ الجلسة قبل الاعتماد.',
  TREATMENT_SESSION_PROCEDURE_REQUIRED: 'أضف إجراءً واحداً على الأقل قبل الاعتماد.',
  TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED: 'حدد نتيجة التنفيذ لكل سن مرتبط بالإجراء.',
  PLAN_ITEM_TOOTH_ALREADY_COMPLETED: 'هذا السن مسجل كمكتمل سابقاً لهذا الإجراء؛ لم يُحتسب مرة أخرى.',
  PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION: 'لا يمكن تكرار عنصر الخطة نفسه على السن نفسه داخل الجلسة.',
  COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH: 'لا يمكن اعتماد الإجراء مكتملًا مع وجود سن غير مكتمل.',
  INVALID_TREATMENT_SESSION_DRAFT: 'راجع بيانات الجلسة والإجراءات والأسنان المحددة.',
  TREATMENT_SESSION_IMMUTABLE: 'الجلسة المعتمدة غير قابلة للتعديل؛ أنشئ تصحيحاً موثقاً.',
  FINALIZED_SESSION_IMMUTABLE: 'لا يمكن تعديل سجل الجلسة بهذه الحالة.',
  SESSION_FILE_NOT_FOUND: 'لم يُعثر على الملف الطبي ضمن ملف هذا المريض.',
  FULL_MOUTH_PLAN_ITEM_REQUIRES_FULL_MOUTH_EXECUTION: 'هذا الإجراء المعتمد يشمل كامل الفم.',
  CLINICAL_APPROVER_REQUIRED: 'اعتماد الإجراءات السريرية متاح للطبيب المخوّل صراحةً فقط.',
  TREATMENT_SESSION_NOT_DRAFT: 'الجلسة ليست في حالة مسودة؛ لا يمكن اعتمادها.',
  TREATMENT_SESSION_FINALIZE_FAILED: 'تعذر اعتماد الجلسة نتيجة خطأ في النظام.',
  CORRECTION_TARGET_NOT_FINALIZED: 'الجلسة المستهدفة للتصحيح ليست معتمدة.',
};

const statusAr: Record<Session['status'], string> = {
  draft: 'مسودة',
  finalized: 'معتمدة سريرياً',
  superseded: 'استبدلت بتصحيح موثق',
  voided: 'ملغاة مع حفظ السجل',
};

function sessionErrorMessage(code: unknown, fallback: string) {
  return typeof code === 'string' ? sessionErrorAr[code] ?? fallback : fallback;
}

function localDateTime() {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function assignmentLabel(assignment: FdiToothAssignment) {
  return assignment.scope === 'full_mouth'
    ? 'كامل الفم'
    : assignment.tooth_numbers.length
      ? `FDI ${assignment.tooth_numbers.join('، ')}`
      : 'لم تُحدد الأسنان';
}

function emptyProcedure(): ProcedureDraft {
  return {
    key: crypto.randomUUID(),
    planId: '',
    versionId: '',
    itemId: '',
    serviceId: '',
    name: '',
    description: '',
    diagnosis: '',
    completionCriterion: '',
    assignment: blankAssignment,
    stageNumber: 1,
    status: 'not_performed',
    quantity: '',
    note: '',
    materials: '',
    teeth: [],
  };
}

export default function PatientClinicalSessionsPanel({
  clinicId,
  patientId,
  authHeaders,
  patientName,
  chartContext = 'plan',
  onChartContextChange,
  view = 'all',
  onNavigateToEntry,
}: {
  clinicId: string | null;
  patientId: string;
  authHeaders: () => Promise<Record<string, string>>;
  patientName: string;
  chartContext?: 'plan' | 'session';
  onChartContextChange?: (context: 'plan' | 'session') => void;
  view?: 'all' | 'entry' | 'tracking';
  onNavigateToEntry?: () => void;
}) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [progress, setProgress] = useState<Array<Record<string, any>>>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [existingFiles, setExistingFiles] = useState<ExistingPatientFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState('');
  const [correctionTarget, setCorrectionTarget] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [correctionReason, setCorrectionReason] = useState('');
  const [providerId, setProviderId] = useState('');
  const [occurredAt, setOccurredAt] = useState(localDateTime());
  const [complaint, setComplaint] = useState('');
  const [visitReason, setVisitReason] = useState('');
  const [examination, setExamination] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [clinicalNote, setClinicalNote] = useState('');
  const [followUpAt, setFollowUpAt] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [dentition, setDentition] = useState<'permanent' | 'primary'>('permanent');
  const [procedure, setProcedure] = useState<ProcedureDraft>(emptyProcedure);
  const [procedures, setProcedures] = useState<ProcedureDraft[]>([]);
  const [printSession, setPrintSession] = useState<Session | null>(null);
  const showEntry = view !== 'tracking';
  const showTracking = view !== 'entry';

  const sessionAttachedFileIds = useMemo(
    () => new Set(sessions.flatMap((session) => session.files ?? []).map((file) => String(file.medical_file_id ?? file.id ?? ''))),
    [sessions],
  );
  const previewableFiles = useMemo(
    () => existingFiles.filter((file) => !sessionAttachedFileIds.has(file.id)),
    [existingFiles, sessionAttachedFileIds],
  );

  const load = useCallback(async () => {
    if (!clinicId) return;
    const headers = await authHeaders();
    const [sessionRes, plansRes, providerRes] = await Promise.all([
      fetch(`/api/patients/${patientId}/clinical-sessions?clinic_id=${clinicId}`, { headers, cache: 'no-store' }),
      fetch(`/api/patients/${patientId}/treatment-plans?clinic_id=${clinicId}`, { headers, cache: 'no-store' }),
      fetch(`/api/clinic/providers?clinic_id=${clinicId}`, { headers, cache: 'no-store' }),
    ]);
    const [sessionBody, plansBody, providerBody] = await Promise.all([
      sessionRes.json().catch(() => null),
      plansRes.json().catch(() => null),
      providerRes.json().catch(() => null),
    ]);
    if (!sessionRes.ok) throw new Error(sessionErrorMessage(sessionBody?.error, 'تعذر تحميل الجلسات العلاجية.'));
    if (!plansRes.ok) throw new Error(sessionErrorMessage(plansBody?.error, 'تعذر تحميل الخطط المعتمدة.'));
    setSessions(Array.isArray(sessionBody?.data) ? sessionBody.data : []);
    setProgress(Array.isArray(sessionBody?.execution_progress) ? sessionBody.execution_progress : []);
    setPlans(
      (Array.isArray(plansBody?.data) ? plansBody.data : []).map((plan: Plan) => ({
        ...plan,
        versions: plan.versions.filter((version) => version.status === 'approved' || version.status === 'superseded'),
      })),
    );
    const activeProviders = Array.isArray(providerBody?.data)
      ? providerBody.data.filter((provider: Provider) => provider.active !== false)
      : [];
    setProviders(activeProviders);
    const responsibleProviders = activeProviders.filter((provider: Provider) => ['dentist', 'hygienist'].includes(provider.provider_type ?? ''));
    setProviderId((current) => current && responsibleProviders.some((provider: Provider) => provider.id === current)
      ? current
      : responsibleProviders.length === 1 ? responsibleProviders[0].id : '');
  }, [authHeaders, clinicId, patientId]);

  useEffect(() => {
    if (!clinicId) return;
    let active = true;
    setFilesLoading(true);
    setFilesError('');
    void authHeaders().then(async (headers) => {
      const params = new URLSearchParams({ clinic_id: clinicId, patient_id: patientId, limit: '8' });
      const response = await fetch(`/api/clinic/medical-files/list?${params.toString()}`, { headers, cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error('PATIENT_FILES_PREVIEW_FAILED');
      if (active) setExistingFiles(Array.isArray(body?.data) ? body.data : []);
    }).catch(() => {
      if (active) setFilesError('ØªØ¹Ø°Ø± ØªØ­Ù…ÙŠÙ„ Ù…Ø¹Ø§ÙŠÙ†Ø© Ø§Ù„Ù…Ù„ÙØ§Øª. ÙŠÙ…ÙƒÙ†Ùƒ Ù…ØªØ§Ø¨Ø¹Ø© Ø­ÙØ¸ Ø§Ù„Ø¬Ù„Ø³Ø©.');
    }).finally(() => {
      if (active) setFilesLoading(false);
    });
    return () => { active = false; };
  }, [authHeaders, clinicId, patientId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void load()
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'تعذر تحميل الجلسات.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load]);

  useEffect(() => () => onChartContextChange?.('plan'), [onChartContextChange]);

  const executionByItem = useMemo(
    () => new Map(progress.map((item) => [String(item.plan_item_id), item])),
    [progress],
  );
  const draftSessions = useMemo(() => sessions.filter((session) => session.status === 'draft'), [sessions]);
  const recordedSessions = useMemo(() => sessions.filter((session) => session.status !== 'draft'), [sessions]);
  const orderedSessions = useMemo(() => [...draftSessions, ...recordedSessions], [draftSessions, recordedSessions]);

  const selectedPlan = plans.find((plan) => plan.id === procedure.planId);
  const selectedVersion = selectedPlan?.versions.find((version) => version.id === procedure.versionId);
  const chartItems: FdiToothPlanItem[] =
    selectedVersion?.items.map((item) => ({
      id: item.id,
      status: 'required',
      tooth_assignment: item.tooth_assignment,
    })) ?? [];

  const stageNumberForProcedure = (planItemId: string | null | undefined) => {
    if (!planItemId) return 1;
    for (const plan of plans) {
      for (const version of plan.versions) {
        const item = version.items.find((entry) => entry.id === planItemId);
        if (item) return item.stage_number;
      }
    }
    return 1;
  };

  const setAssignment = (assignment: FdiToothAssignment) => {
    setDentition(inferDentitionFromFdiAssignment(assignment, dentition));
    setProcedure((current) => ({
      ...current,
      assignment,
      teeth:
        assignment.scope === 'teeth' && current.status !== 'not_performed'
          ? assignment.tooth_numbers.map((number) => ({
              tooth_number: number,
              execution_status: current.status === 'completed' ? 'completed' : 'partial',
              note: current.teeth.find((tooth) => tooth.tooth_number === number)?.note ?? '',
            }))
          : [],
    }));
  };

  const selectProcedurePlanItem = (itemId: string) => {
    onChartContextChange?.('session');
    const plan = plans.find((entry) => entry.versions.some((version) => version.items.some((item) => item.id === itemId)));
    const version = plan?.versions.find((entry) => entry.items.some((item) => item.id === itemId));
    const item = version?.items.find((entry) => entry.id === itemId);
    if (!item) {
      setProcedure((current) => ({
        ...emptyProcedure(),
        key: current.key,
      }));
      setDentition('permanent');
      return;
    }
    setDentition(inferDentitionFromFdiAssignment(item.tooth_assignment, dentition));
    setProcedure((current) => ({
      ...current,
        planId: plan?.id ?? '',
        versionId: version?.id ?? '',
        itemId: item.id,
        serviceId: item.service_id ?? '',
        name: item.service_name_snapshot,
      description: item.description || 'تنفيذ عنصر الخطة المعتمد',
      diagnosis: item.diagnosis || '',
      completionCriterion: '',
      assignment: item.tooth_assignment,
      stageNumber: item.stage_number,
      status: 'not_performed',
      quantity: '',
      note: '',
      materials: '',
      teeth: [],
    }));
  };

  const setProcedureExecutionStatus = (status: ProcedureDraft['status']) => {
    setProcedure((current) => ({
      ...current,
      status,
      quantity: status === 'completed' ? current.quantity : '',
      teeth:
        status === 'not_performed'
          ? []
          : current.assignment.scope === 'teeth'
            ? current.assignment.tooth_numbers.map((number) => ({
                tooth_number: number,
                execution_status: status === 'completed' ? 'completed' : 'partial',
                note: current.teeth.find((tooth) => tooth.tooth_number === number)?.note ?? '',
              }))
            : [],
    }));
  };

  const resetDraft = () => {
    setEditorOpen(true);
    onNavigateToEntry?.();
    onChartContextChange?.('plan');
    setEditingId('');
    setCorrectionTarget('');
    setCorrectionReason('');
    setOccurredAt(localDateTime());
    setComplaint('');
    setVisitReason('');
    setExamination('');
    setDiagnosis('');
    setClinicalNote('');
    setFollowUpAt('');
    setFollowUpNote('');
    setProcedures([]);
    setProcedure(emptyProcedure());
    setError('');
    setNotice('');
  };

  const payload = () => ({
    provider_id: providerId,
    occurred_at: new Date(occurredAt).toISOString(),
    complaint,
    visit_reason: visitReason,
    examination,
    diagnosis,
    clinical_note: clinicalNote,
    follow_up_at: followUpAt ? new Date(followUpAt).toISOString() : null,
    follow_up_note: followUpNote,
    correction_reason: correctionTarget ? correctionReason : undefined,
    procedures: procedures.map((item, sortOrder) => ({
      sort_order: sortOrder,
      plan_id: item.planId || null,
      plan_version_id: item.versionId || null,
      plan_item_id: item.itemId || null,
      service_id: item.serviceId || null,
      service_name_snapshot: item.name,
      description: item.description,
      diagnosis_snapshot: item.diagnosis,
      completion_criterion: item.completionCriterion,
      tooth_assignment: item.assignment,
      execution_status: item.status,
      performed_quantity: item.quantity === '' ? 0 : Number(item.quantity),
      clinical_note: item.note,
      materials_used: item.materials
        .split(/[\n،,]+/)
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name) => ({ name, quantity: '', note: '' })),
      tooth_executions: item.teeth,
    })),
  });

  const addProcedure = () => {
    if (!procedure.name.trim() || !procedure.description.trim()) {
      setError('أدخل اسم الإجراء ووصف التنفيذ الفعلي.');
      return;
    }
    if (procedure.assignment.scope === 'teeth' && procedure.assignment.tooth_numbers.length === 0) {
      setError('اختر الأسنان التي عولجت فعلياً أو اختر علاجاً غير موجود في الخطة من دون أسنان.');
      return;
    }
    if (procedure.assignment.scope === 'teeth' && procedure.status !== 'not_performed' && procedure.teeth.length !== procedure.assignment.tooth_numbers.length) {
      setError('حدد حالة التنفيذ لكل سن ضمن الإجراء.');
      return;
    }
    if (procedure.assignment.scope === 'full_mouth' && procedure.status === 'completed' && !procedure.completionCriterion.trim()) {
      setError('وثق معيار اكتمال إجراء كامل الفم.');
      return;
    }
    if (hasDuplicatePlannedProcedureSelection(
      procedures.map((item) => ({ plan_item_id: item.itemId || null, tooth_assignment: item.assignment })),
      { plan_item_id: procedure.itemId || null, tooth_assignment: procedure.assignment },
    )) {
      setError('عنصر الخطة نفسه مضاف بالفعل لهذا السن ضمن الجلسة. عدّل الإجراء المضاف بدلاً من تكراره.');
      return;
    }
    setProcedures((current) => [...current, { ...procedure, key: crypto.randomUUID(), teeth: [...procedure.teeth] }]);
    setProcedure(emptyProcedure());
    onChartContextChange?.('plan');
    setError('');
  };

  const saveDraft = async () => {
    if (!procedures.length) {
      setError('أضف إجراءً منفذاً واحداً على الأقل.');
      return;
    }
    if (correctionTarget && !correctionReason.trim()) {
      setError('سبب التصحيح مطلوب.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const headers = await authHeaders();
      const url = correctionTarget
        ? `/api/patients/${patientId}/clinical-sessions/${correctionTarget}/corrections?clinic_id=${clinicId}`
        : editingId
          ? `/api/patients/${patientId}/clinical-sessions/${editingId}?clinic_id=${clinicId}`
          : `/api/patients/${patientId}/clinical-sessions?clinic_id=${clinicId}`;
      const requestUrl = `${url}&provider_id=${encodeURIComponent(providerId)}`;
      const response = await fetch(requestUrl, {
        method: correctionTarget ? 'POST' : editingId ? 'PATCH' : 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload()),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(sessionErrorMessage(body?.error, 'تعذر حفظ مسودة الجلسة.'));
      const id = body?.data?.session_id;
      if (id) setEditingId(id);
      setCorrectionTarget('');
      setCorrectionReason('');
      setNotice('حُفظت مسودة الجلسة. لم يُحتسب تقدم الخطة قبل الاعتماد السريري.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر حفظ الجلسة.');
    } finally {
      setBusy(false);
    }
  };

  const finalize = async (sessionId: string) => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/patients/${patientId}/clinical-sessions/${sessionId}/finalize?clinic_id=${clinicId}`, {
        method: 'POST',
        headers,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(sessionErrorMessage(body?.error, 'تعذر اعتماد الجلسة.'));
      setNotice('اعتمدت الجلسة سريرياً، وحُسب تقدم عناصر الخطة المرتبطة بها فقط.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر اعتماد الجلسة.');
    } finally {
      setBusy(false);
    }
  };

  const startCorrection = (session: Session) => {
    setEditorOpen(true);
    onNavigateToEntry?.();
    setCorrectionTarget(session.id);
    setCorrectionReason('');
    setEditingId('');
    setProviderId(String(session.provider_id ?? ''));
    setOccurredAt(String(session.occurred_at ?? localDateTime()));
    setComplaint(String(session.complaint ?? ''));
    setVisitReason(String(session.visit_reason ?? ''));
    setExamination(String(session.examination ?? ''));
    setDiagnosis(String(session.diagnosis ?? ''));
    setClinicalNote(String(session.clinical_note ?? ''));
    setFollowUpAt(String(session.follow_up_at ?? ''));
    setFollowUpNote(String(session.follow_up_note ?? ''));
    setProcedures(session.procedures.map((item: any) => ({
      key: crypto.randomUUID(),
      planId: item.plan_id ?? '',
      versionId: item.plan_version_id ?? '',
      itemId: item.plan_item_id ?? '',
      serviceId: item.service_id ?? '',
      name: item.service_name_snapshot,
      description: item.description,
      diagnosis: item.diagnosis_snapshot ?? '',
      completionCriterion: item.completion_criterion ?? '',
      assignment: item.tooth_assignment,
      stageNumber: stageNumberForProcedure(item.plan_item_id),
      status: item.execution_status,
      quantity: String(item.performed_quantity ?? ''),
      note: item.clinical_note ?? '',
      materials: (item.materials_used ?? []).map((material: any) => material.name).join('، '),
      teeth: (item.tooth_executions ?? []).map((tooth: any) => ({
        tooth_number: tooth.tooth_number,
        execution_status: tooth.execution_status,
        note: tooth.note ?? '',
      })),
    })));
    setNotice('التصحيح مسودة جديدة؛ الأصل المعتمد يبقى محفوظاً حتى اعتماد التصحيح.');
  };

  const attachFile = async (sessionId: string, file: File) => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const upload = await fetch(`/api/clinic/medical-files?clinic_id=${clinicId}`, {
        method: 'POST',
        headers,
        body: (() => {
          const form = new FormData();
          form.append('clinic_id', clinicId ?? '');
          form.append('patient_id', patientId);
          form.append('file', file);
          return form;
        })(),
      });
      const uploaded = await upload.json().catch(() => null);
      if (!upload.ok) throw new Error(sessionErrorMessage(uploaded?.error, 'تعذر رفع الملف إلى الأرشيف الطبي.'));
      const link = await fetch(`/api/patients/${patientId}/clinical-sessions/${sessionId}/attachments?clinic_id=${clinicId}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ medical_file_id: uploaded?.data?.id, note: '' }),
      });
      const linked = await link.json().catch(() => null);
      if (!link.ok) throw new Error(sessionErrorMessage(linked?.error, 'تم رفع الملف لكن تعذر ربطه بالجلسة.'));
      setNotice('أُرفق الملف بالجلسة عبر الأرشيف الطبي.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر إرفاق الملف.');
    } finally {
      setBusy(false);
    }
  };

  const openMedicalFile = async (fileId: string) => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/clinic/medical-files/${fileId}?clinic_id=${clinicId}`, {
        headers,
        cache: 'no-store',
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.data?.signed_url) throw new Error('تعذر فتح الملف الطبي المرفق.');
      window.open(body.data.signed_url, '_blank', 'noopener,noreferrer');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر فتح الملف الطبي.');
    } finally {
      setBusy(false);
    }
  };

  const printSessionReport = (session: Session) => {
    setPrintSession(session);
    setTimeout(() => window.print(), 150);
  };

  return (
    <section className="space-y-4 text-slate-800" dir="rtl" aria-label={showTracking ? 'متابعة العلاج وسجل الجلسات' : 'تسجيل جلسة علاجية'} data-patient-medical-form="sessions">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="font-bold text-slate-900">{showTracking ? 'متابعة التنفيذ العلاجي' : 'تسجيل جلسة علاجية'}</h2>
          <p className="mt-1 text-xs text-slate-600">لا يُحتسب التنفيذ ولا يتغير تقدم الخطة إلا بعد الاعتماد السريري.</p>
        </div>
        {view !== 'entry' && (
          <button type="button" onClick={resetDraft} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 motion-reduce:transition-none">
            <Plus size={16} /> جلسة جديدة
          </button>
        )}
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {showTracking && plans.some((plan) => plan.versions.some((version) => version.status === 'approved')) && (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4">
          <h3 className="font-bold text-indigo-950">تقدم تنفيذ الخطة المعتمدة</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {plans.flatMap((plan) =>
              plan.versions
                .filter((version) => version.status === 'approved')
                .flatMap((version) => version.items.map((item) => ({ plan, version, item }))),
            ).map(({ plan, version, item }) => {
              const itemProgress = executionByItem.get(item.id) as any;
              const toothProgress = item.tooth_assignment.scope === 'teeth'
                ? summarizePlanItemToothProgress(sessions, item.id, item.tooth_assignment.tooth_numbers)
                : null;
              return (
                <div key={item.id} className="rounded-xl bg-white p-3 text-xs">
                  <b>{arabicPatientDisplay(item.service_name_snapshot)}</b>
                  <span className="ms-2 text-slate-500">{assignmentLabel(item.tooth_assignment)}</span>
                  <div className="mt-1 font-bold text-indigo-700">
                    {itemProgress?.execution_status === 'completed'
                      ? 'مكتمل بالتنفيذ الموثق'
                      : itemProgress?.execution_status === 'in_progress'
                        ? 'بدأ التنفيذ'
                        : 'مخطط — لم يسجل تنفيذ معتمد'}
                  </div>
                  {toothProgress ? (
                    <div className="mt-2 grid gap-1 text-slate-600">
                      <p>مكتمل: {toothProgress.completed.length ? toothProgress.completed.map((number) => `FDI ${number}`).join('، ') : '—'}</p>
                      <p>بدأ ولم يكتمل: {toothProgress.started.length ? toothProgress.started.map((number) => `FDI ${number}`).join('، ') : '—'}</p>
                      <p>متبقٍ (لم يبدأ): {toothProgress.remaining.length ? toothProgress.remaining.map((number) => `FDI ${number}`).join('، ') : '—'}</p>
                    </div>
                  ) : (
                    <p className="mt-2 text-slate-600">
                      {itemProgress?.execution_status === 'completed' ? 'لا يوجد متبقٍ' : itemProgress?.execution_status === 'in_progress' ? 'متبقٍ: استكمال معيار الإجراء' : 'متبقٍ: الإجراء لم يبدأ'}
                    </p>
                  )}
                  <div className="mt-1 text-slate-500">{arabicPatientDisplay(plan.title)} · الإصدار {version.version_number}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showTracking && !loading && orderedSessions.length > 0 && (
        <div className="space-y-5">
          {orderedSessions.map((session, index) => (
            <Fragment key={session.id}>
              {index === 0 && draftSessions.length > 0 && (
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> المسودات · لم تُعتمد سريرياً
                </h3>
              )}
              {index === draftSessions.length && recordedSessions.length > 0 && (
                <h3 className="flex items-center gap-2 text-sm font-extrabold text-violet-950">
                  <span className="h-2 w-2 rounded-full bg-violet-500" /> الجلسات المعتمدة والتصحيحات الموثقة
                </h3>
              )}
        <article className={`rounded-2xl border bg-white p-4 ${session.status === 'draft' ? 'border-amber-200' : 'border-violet-100 shadow-sm'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900">جلسة {new Date(session.occurred_at ?? session.created_at).toLocaleString('ar')}</h3>
              <p className="mt-1 text-xs text-slate-600">
                {providers.find((provider) => provider.id === session.provider_id)?.name ?? 'طبيب مسجل'} · {statusAr[session.status]}
              </p>
              {session.corrects_session_id && (
                <p className="mt-1 text-xs text-amber-800">
                  تصحيح موثق للأصل {session.corrects_session_id}: {session.correction_reason}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {session.status === 'draft' && (
                <button disabled={busy} onClick={() => void finalize(session.id)} className="min-h-9 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white">
                  اعتماد سريري
                </button>
              )}
              {session.status === 'draft' && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setEditorOpen(true);
                    onNavigateToEntry?.();
                    setEditingId(session.id);
                    setCorrectionTarget('');
                    setProviderId(String(session.provider_id ?? ''));
    setOccurredAt(String(session.occurred_at ?? localDateTime()));
                    setComplaint(String(session.complaint ?? ''));
                    setVisitReason(String(session.visit_reason ?? ''));
                    setExamination(String(session.examination ?? ''));
                    setDiagnosis(String(session.diagnosis ?? ''));
                    setClinicalNote(String(session.clinical_note ?? ''));
    setFollowUpAt(String(session.follow_up_at ?? ''));
                    setFollowUpNote(String(session.follow_up_note ?? ''));
                    setProcedures(session.procedures.map((item: any) => ({
                      key: crypto.randomUUID(),
                      planId: item.plan_id ?? '',
                      versionId: item.plan_version_id ?? '',
                      itemId: item.plan_item_id ?? '',
                      serviceId: item.service_id ?? '',
                      name: item.service_name_snapshot,
                      description: item.description,
                      diagnosis: item.diagnosis_snapshot ?? '',
                      completionCriterion: item.completion_criterion ?? '',
                      assignment: item.tooth_assignment,
                      stageNumber: stageNumberForProcedure(item.plan_item_id),
                      status: item.execution_status,
                      quantity: String(item.performed_quantity ?? ''),
                      note: item.clinical_note ?? '',
                      materials: (item.materials_used ?? []).map((material: any) => material.name).join('، '),
                      teeth: (item.tooth_executions ?? []).map((tooth: any) => ({
                        tooth_number: tooth.tooth_number,
                        execution_status: tooth.execution_status,
                        note: tooth.note ?? '',
                      })),
                    })));
                    onChartContextChange?.('plan');
                  }}
                  className="min-h-9 rounded-lg border px-3 text-xs"
                >
                  تعديل المسودة
                </button>
              )}
              {session.status === 'finalized' && (
                <button onClick={() => startCorrection(session)} className="min-h-9 rounded-lg border border-amber-300 px-3 text-xs font-bold text-amber-800">
                  تصحيح موثق
                </button>
              )}
              {(session.status === 'finalized' || session.status === 'superseded') && (
                <button onClick={() => printSessionReport(session)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 text-xs">
                  <Printer size={14} /> طباعة التقرير
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <div className="text-xs">
              <b>سبب الزيارة:</b> {arabicPatientDisplay(session.visit_reason || session.complaint || 'غير مسجل')}
              <p className="mt-1"><b>الفحص والتشخيص:</b> {arabicPatientDisplay(session.examination || '—')} · {arabicPatientDisplay(session.diagnosis || '—')}</p>
              <p className="mt-1"><b>الملاحظات:</b> {arabicPatientDisplay(session.clinical_note || '—')}</p>
            </div>
            <div className="space-y-2">
              {session.procedures.map((item: any) => (
                <div key={item.id} className="rounded-lg bg-slate-50 p-2 text-xs">
                  <b>{arabicPatientDisplay(item.service_name_snapshot)}</b> · {item.execution_status === 'completed' ? 'مكتمل' : item.execution_status === 'partial' ? 'جزئي' : 'لم ينفذ'}
                  <div className="text-indigo-700">{assignmentLabel(item.tooth_assignment)}</div>
                  {item.plan_item_id && Number(item.performed_quantity || 0) > 0 && <div className="text-slate-500">مرتبط بعنصر معتمد · كمية منفذة {item.performed_quantity}</div>}
                  {item.tooth_executions?.length > 0 && (
                    <div className="text-slate-600">
                      {item.tooth_executions.map((tooth: any) => `${tooth.tooth_number}: ${tooth.execution_status === 'completed' ? 'اكتمل' : 'جزئي'}`).join(' · ')}
                    </div>
                  )}
                  {item.materials_used?.length > 0 && (
                    <div>المواد: {item.materials_used.map((material: any) => `${material.name}${material.quantity ? ` (${material.quantity})` : ''}`).join('، ')}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
          {session.files?.length > 0 && (
            <div className="mt-3 border-t pt-2 text-xs">
              <b>المرفقات:</b>{' '}
              {session.files.map((file: any) => (
                <button key={file.id} type="button" disabled={busy} onClick={() => void openMedicalFile(String(file.medical_file_id))} className="ms-2 underline underline-offset-2">
                  {arabicPatientDisplay(file.medical_files?.original_filename ?? 'فتح ملف طبي')}
                </button>
              ))}
            </div>
          )}
          {session.status === 'draft' && (
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs">
              <FilePlus2 size={15} /> إرفاق ملف من الأرشيف
              <input type="file" className="hidden" disabled={busy} onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void attachFile(session.id, file);
                event.currentTarget.value = '';
              }} />
            </label>
          )}
        </article>
            </Fragment>
          ))}
        </div>
      )}

      {showTracking && !loading && sessions.length === 0 && (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">لا توجد جلسات علاجية منظمة بعد.</p>
      )}

      {showEntry && !editorOpen && (
        <div className="rounded-3xl border border-dashed border-emerald-300 bg-gradient-to-br from-emerald-50 to-white p-6 text-center shadow-sm sm:p-10">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><Plus size={24} aria-hidden="true" /></span>
          <h3 className="mt-4 text-lg font-extrabold text-emerald-950">جاهز لتسجيل ما تم في العلاج؟</h3>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">اختَر جلسة جديدة لبدء التوثيق. لن تُعدّل هذه الخطوة خطة العلاج أو تنشئ فاتورة.</p>
          <button type="button" onClick={resetDraft} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-md transition hover:-translate-y-0.5 hover:bg-emerald-700 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none">
            <Plus size={17} aria-hidden="true" /> جلسة جديدة
          </button>
        </div>
      )}

      {showEntry && editorOpen && <div className="rounded-2xl border border-emerald-200 bg-white p-3 shadow-sm sm:p-5">
        <p className="mb-4 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-xs leading-5 text-indigo-950">
          المطلوب للاعتماد: الطبيب المسؤول، تاريخ ووقت الجلسة، وإجراء واحد مضاف على الأقل. بقية الحقول اختيارية. اختيار إجراء من الخطة لا يضيفه حتى تضغط «إضافة الإجراء».
        </p>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">{correctionTarget ? 'تصحيح جلسة معتمدة' : 'توثيق جلسة سريرية'}</h3>
            <p className="mt-1 text-xs text-slate-600">الحفظ ينشئ مسودة؛ الاعتماد السريري إجراء مستقل.</p>
          </div>
          {(editingId || correctionTarget) && <button type="button" onClick={resetDraft} className="rounded-lg px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50">إلغاء التحرير</button>}
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(340px,0.9fr)_minmax(420px,1.1fr)]">
          <aside className="space-y-3 lg:sticky lg:top-4">
            <section className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-indigo-950">الخطة والأسنان المرتبط بها</h4>
                <span className="text-[11px] font-semibold text-indigo-700">خطة معتمدة</span>
              </div>
              <div className="mt-2 max-h-32 space-y-1 overflow-y-auto pr-1">
                {plans.flatMap((plan) => plan.versions.filter((version) => version.status === 'approved').flatMap((version) =>
                  version.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectProcedurePlanItem(item.id)}
                      className={`w-full rounded-lg border p-2 text-right text-xs ${procedure.itemId === item.id ? 'border-indigo-500 bg-white text-indigo-950 shadow-sm' : 'border-indigo-100 bg-white/70 text-slate-700'}`}
                    >
                      <b>{arabicPatientDisplay(item.service_name_snapshot)}</b>
                      <span className="mt-1 block text-slate-500">{assignmentLabel(item.tooth_assignment)} · مرحلة {item.stage_number}</span>
                    </button>
                  )),
                ))}
              </div>
            </section>
            {chartContext === 'session' && (
              <section className="rounded-xl border border-slate-200 bg-white p-2 sm:p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">مخطط FDI المرتبط</h4>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => setDentition('permanent')} className={`rounded-md px-2 py-1 text-[11px] ${dentition === 'permanent' ? 'bg-indigo-600 text-white' : 'border bg-white'}`} disabled={Boolean(procedure.itemId)}>دائمة</button>
                    <button type="button" onClick={() => setDentition('primary')} className={`rounded-md px-2 py-1 text-[11px] ${dentition === 'primary' ? 'bg-indigo-600 text-white' : 'border bg-white'}`} disabled={Boolean(procedure.itemId)}>لبنية</button>
                  </div>
                </div>
                <FdiToothPlanChart
                  dentition={dentition}
                  assignment={procedure.assignment}
                  items={procedure.itemId ? chartItems : []}
                  onAssignmentChange={setAssignment}
                  readOnly={Boolean(procedure.itemId)}
                />
              </section>
            )}
          </aside>
          <article className="min-w-0 space-y-3">
        <section className="rounded-xl border-2 border-indigo-200 bg-indigo-50/70 p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-indigo-950">الطبيب المسؤول وتاريخ الجلسة</h4>
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800">مطلوبان</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">
              الطبيب المسؤول
              <select required aria-required="true" value={providerId} onChange={(event) => setProviderId(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-indigo-200 bg-white px-2">
                <option value="">اختر الطبيب المسؤول</option>
                {providers.filter((provider) => ['dentist', 'hygienist'].includes(provider.provider_type ?? '')).map((provider) => (
                  <option key={provider.id} value={provider.id}>{provider.name}{provider.title ? ` · ${provider.title}` : ''}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold">
              تاريخ ووقت الجلسة
              <input required aria-required="true" type="datetime-local" value={occurredAt} onChange={(event) => setOccurredAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-indigo-200 bg-white px-2" />
            </label>
          </div>
        </section>

        <details className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <summary className="cursor-pointer font-bold text-slate-900">تفاصيل الزيارة والفحص والتشخيص</summary>
          <h4 className="mb-2 mt-3 text-xs font-bold text-slate-700">معلومات الزيارة والشكوى</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">
              شكوى المريض
              <input value={complaint} onChange={(event) => setComplaint(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-3" />
            </label>
            <label className="text-xs font-semibold">
              سبب الزيارة
              <input value={visitReason} onChange={(event) => setVisitReason(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-3" />
            </label>
          </div>
          {correctionTarget && (
            <label className="mt-3 block text-xs font-semibold">
              سبب التصحيح <span className="text-rose-700">(مطلوب للتصحيح فقط)</span>
              <input required aria-required="true" value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-3" />
            </label>
          )}
          <h4 className="mb-2 mt-3 text-xs font-bold text-slate-700">الفحص والتشخيص</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">
              الفحص
              <textarea value={examination} onChange={(event) => setExamination(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border bg-white p-2" />
            </label>
            <label className="text-xs font-semibold">
              التشخيص
              <textarea value={diagnosis} onChange={(event) => setDiagnosis(event.target.value)} className="mt-1 min-h-24 w-full rounded-lg border bg-white p-2" />
            </label>
          </div>
          <details className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-xs font-bold text-slate-700">ملاحظة سريرية إضافية</summary>
            <label className="mt-3 block text-xs font-semibold">
              ملاحظات الطبيب
              <textarea value={clinicalNote} onChange={(event) => setClinicalNote(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border p-2" />
            </label>
          </details>
        </details>

        <section className="mt-3 rounded-xl border border-cyan-200 bg-cyan-50/50 p-3 sm:p-4">
          <h4 className="mb-3 font-bold text-slate-900">3. ماذا فعل الطبيب خلال الجلسة؟</h4>
          <div className="rounded-xl border bg-white p-3">
          <h5 className="font-bold">الإجراء المنفذ فعلياً</h5>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-semibold sm:col-span-2">
              إجراء من خطة معتمدة أو علاج غير موجود في الخطة
              <select
                value={procedure.itemId}
                onChange={(event) => selectProcedurePlanItem(event.target.value)}
                className="mt-1 min-h-10 w-full rounded-lg border bg-white px-2"
              >
                  <option value="">علاج غير موجود في الخطة (بدون خطة)</option>
                  {plans.flatMap((plan) =>
                    plan.versions
                      .filter((version) => version.status === 'approved')
                      .flatMap((version) =>
                        version.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {arabicPatientDisplay(item.service_name_snapshot)} — {assignmentLabel(item.tooth_assignment)} — مرحلة {item.stage_number} · {arabicPatientDisplay(plan.title)} · إصدار {version.version_number}
                          </option>
                        )),
                      ),
                  )}
              </select>
              <span className="mt-1 block text-[11px] font-normal text-slate-600">ربط الخطة اختياري للمسودة؛ اختر «علاج غير موجود في الخطة» إذا لم يكن العلاج من عنصر معتمد.</span>
            </label>
            {procedure.itemId ? (
              <div className="sm:col-span-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-xs text-indigo-950">
                <b>{arabicPatientDisplay(procedure.name)}</b>
                <p className="mt-1">{arabicPatientDisplay(procedure.description)}</p>
                {procedure.diagnosis && <p className="mt-1">التشخيص: {arabicPatientDisplay(procedure.diagnosis)}</p>}
                <p className="mt-1">المرحلة {procedure.stageNumber} · {assignmentLabel(procedure.assignment)}</p>
                <p className="mt-2 rounded bg-white/70 p-2 font-semibold text-indigo-900" role="status">الإجراء محدد من الخطة داخل المحرر فقط؛ لا يُحفظ ضمن الجلسة حتى تضغط «إضافة الإجراء إلى الجلسة».</p>
              </div>
            ) : (
              <>
                <label className="text-xs font-semibold">
                  اسم الإجراء
                  <input required aria-required="true" value={procedure.name} onChange={(event) => setProcedure((current) => ({ ...current, name: event.target.value }))} className="mt-1 min-h-10 w-full rounded-lg border px-3" />
                </label>
                <label className="text-xs font-semibold">
                  التشخيص المرتبط
                  <input value={procedure.diagnosis} onChange={(event) => setProcedure((current) => ({ ...current, diagnosis: event.target.value }))} className="mt-1 min-h-10 w-full rounded-lg border px-3" />
                </label>
                <label className="text-xs font-semibold sm:col-span-2">
                  وصف التنفيذ الفعلي
                  <input required aria-required="true" value={procedure.description} onChange={(event) => setProcedure((current) => ({ ...current, description: event.target.value }))} className="mt-1 min-h-10 w-full rounded-lg border px-3" />
                </label>
              </>
            )}
          </div>

          {procedure.assignment.scope === 'teeth' && procedure.assignment.tooth_numbers.length > 0 && (
            <p className="mt-2 text-xs font-semibold text-indigo-700">{assignmentLabel(procedure.assignment)}</p>
          )}

          <fieldset className="mt-3">
            <legend className="mb-2 text-xs font-bold text-slate-700">نتيجة العمل</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="نتيجة التنفيذ">
              {([
                ['completed', 'اكتمل العلاج'],
                ['partial', 'تم جزء من العلاج'],
                ['not_performed', 'لم يبدأ التنفيذ'],
              ] as const).map(([status, label]) => (
                <button
                  key={status}
                  type="button"
                  role="radio"
                  aria-checked={procedure.status === status}
                  onClick={() => setProcedureExecutionStatus(status)}
                  className={`min-h-11 rounded-lg border px-2 text-xs font-bold ${procedure.status === status
                    ? status === 'completed' ? 'border-emerald-600 bg-emerald-600 text-white' : status === 'partial' ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-500 bg-slate-100 text-slate-800'
                    : 'border-slate-200 bg-white text-slate-700'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          {procedure.assignment.scope === 'full_mouth' && procedure.status === 'completed' && (
            <label className="mt-3 block text-xs font-semibold">
              معيار اكتمال إجراء كامل الفم
              <textarea value={procedure.completionCriterion} onChange={(event) => setProcedure((current) => ({ ...current, completionCriterion: event.target.value }))} className="mt-1 min-h-16 w-full rounded-lg border p-2" />
            </label>
          )}

          {procedure.assignment.scope === 'teeth' && procedure.teeth.length > 0 && (
            <div className="mt-3 space-y-2">
              {procedure.teeth.map((tooth, index) => (
                <div key={tooth.tooth_number} className="grid grid-cols-[50px_1fr_1.5fr] items-center gap-2 rounded-lg bg-white p-2 text-xs">
                  <b>FDI {tooth.tooth_number}</b>
                  <select
                    value={tooth.execution_status}
                    onChange={(event) => {
                      const executionStatus = event.target.value as ToothExecution['execution_status'];
                      setProcedure((current) => {
                        const teeth = current.teeth.map((entry, entryIndex) => entryIndex === index ? { ...entry, execution_status: executionStatus } : entry);
                        const status = teeth.every((entry) => entry.execution_status === 'completed') ? 'completed' : 'partial';
                        return { ...current, teeth, status, quantity: status === 'completed' ? current.quantity : '' };
                      });
                    }}
                    className="min-h-9 rounded border px-2"
                  >
                    <option value="partial">بدأ ولم يكتمل</option>
                    <option value="completed">اكتمل علاجه</option>
                  </select>
                  <input
                    value={tooth.note}
                    onChange={(event) => setProcedure((current) => ({
                      ...current,
                      teeth: current.teeth.map((entry, entryIndex) => entryIndex === index ? { ...entry, note: event.target.value } : entry),
                    }))}
                    placeholder="ملاحظة السن"
                    className="min-h-9 rounded border px-2"
                  />
                </div>
              ))}
            </div>
          )}

          <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
            <summary className="cursor-pointer text-xs font-bold text-slate-700">تفاصيل إضافية للإجراء</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold">
                المواد المستخدمة
                <input value={procedure.materials} onChange={(event) => setProcedure((current) => ({ ...current, materials: event.target.value }))} className="mt-1 min-h-10 w-full rounded-lg border px-3" />
              </label>
              <label className="text-xs font-semibold">
                ملاحظة الإجراء
                <input value={procedure.note} onChange={(event) => setProcedure((current) => ({ ...current, note: event.target.value }))} className="mt-1 min-h-10 w-full rounded-lg border px-3" />
              </label>
            </div>
          </details>

            <button type="button" onClick={addProcedure} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white">
            <Plus size={14} /> إضافة الإجراء إلى الجلسة
          </button>

          {procedures.length > 0 && (
            <div className="mt-3 space-y-2">
              {procedures.map((item) => (
                <div key={item.key} className="flex items-center justify-between rounded-lg border bg-white p-2 text-xs">
                  <span>
                    <b>{arabicPatientDisplay(item.name)}</b> · {assignmentLabel(item.assignment)} · {item.status === 'completed' ? 'مكتمل' : item.status === 'partial' ? 'جزئي' : 'لم ينفذ'}
                  </span>
                  <button type="button" onClick={() => setProcedures((current) => current.filter((entry) => entry.key !== item.key))} className="rounded p-1 text-rose-700">
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          </div>
        </section>

          </article>
        </div>

        <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
          <summary className="cursor-pointer font-bold text-slate-900">4. المتابعة (اختياري)</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">
              موعد المتابعة
              <input type="datetime-local" value={followUpAt} onChange={(event) => setFollowUpAt(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-2" />
            </label>
            <label className="text-xs font-semibold">
              ملاحظة المتابعة
              <input value={followUpNote} onChange={(event) => setFollowUpNote(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border px-3" />
            </label>
          </div>
        </details>

        <details className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 sm:p-4">
          <summary className="cursor-pointer text-xs font-bold text-sky-950">ملفات المريض غير المرفقة بجلسة ({previewableFiles.length})</summary>
          <p className="mt-1 text-xs text-sky-900">تُفتح معاينة الملف الأصلي عند الطلب؛ لا تُنسخ الصور إلى الجلسة ولا تُرفع مرة أخرى.</p>
          {filesLoading ? <p className="mt-3 text-xs text-slate-600">جارٍ تحميل الملفات…</p> : null}
          {filesError ? <p className="mt-3 text-xs text-amber-800" role="status">{filesError}</p> : null}
          {!filesLoading && !filesError && previewableFiles.length === 0 ? (
            <p className="mt-3 text-xs text-slate-600">لا توجد ملفات محفوظة للمريض.</p>
          ) : null}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {previewableFiles.map((file) => {
              const filename = file.original_filename || 'ملف طبي';
              const isImage = file.file_type === 'image' || file.file_type === 'medical_image' || file.mime_type.startsWith('image/');
              const isPdf = file.file_type === 'pdf' || file.mime_type === 'application/pdf';
              return (
                <div key={file.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border bg-white p-2 text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    {isImage ? <ImageIcon size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
                    <span className="truncate" title={filename}>{filename}</span>
                  </span>
                  {isImage ? (
                    <SignedImagePreviewButton fileId={file.id} clinicId={clinicId ?? ''} filename={filename} authHeaders={authHeaders} />
                  ) : isPdf ? (
                    <PatientPdfPreviewButton fileId={file.id} clinicId={clinicId ?? ''} filename={filename} authHeaders={authHeaders} />
                  ) : (
                    <button type="button" onClick={() => void openMedicalFile(file.id)} className="shrink-0 rounded border px-2 py-1 font-semibold">فتح</button>
                  )}
                </div>
              );
            })}
          </div>
        </details>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:sticky lg:bottom-3 lg:z-20 lg:rounded-xl lg:border lg:border-slate-200 lg:bg-white/95 lg:p-2 lg:shadow-lg lg:backdrop-blur">
          <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-3">
            <h4 className="font-bold text-indigo-950">حفظ المسودة</h4>
            <p className="mt-1 min-h-10 text-xs leading-5 text-indigo-900">يحفظ تفاصيل الجلسة دون اعتماد سريري أو احتساب تقدم الخطة.</p>
            <button disabled={busy || !procedures.length || !providerId} type="button" onClick={() => void saveDraft()} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-indigo-300 bg-white px-4 text-sm font-bold disabled:opacity-50">
              <Save size={15} /> حفظ المسودة
            </button>
          </section>
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <h4 className="font-bold text-emerald-950">الاعتماد السريري</h4>
            <p className="mt-1 min-h-10 text-xs leading-5 text-emerald-900">إجراء منفصل للمسودة المحفوظة؛ يثبت هوية المستخدم المخول ويحسب تقدم العناصر المرتبطة فقط.</p>
            <button disabled={busy || !procedures.length || !providerId || (!editingId && !correctionTarget)} type="button" onClick={() => void finalize(editingId || correctionTarget)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white disabled:opacity-50">
              <Send size={15} /> اعتماد سريري
            </button>
          </section>
        </div>
      </div>}

      {printSession && (
        <div id="clinical-session-print" dir="rtl" className="hidden print:block">
          <h1>تقرير جلسة علاجية</h1>
          <h2>{patientName}</h2>
          <p>التاريخ: {new Date(printSession.occurred_at).toLocaleString('ar')}</p>
          <p>الطبيب: {providers.find((provider) => provider.id === printSession.provider_id)?.name ?? '—'}</p>
          <p>الشكوى: {arabicPatientDisplay(printSession.complaint || '—')}</p>
          <p>سبب الزيارة: {arabicPatientDisplay(printSession.visit_reason || '—')}</p>
          <p>الفحص: {arabicPatientDisplay(printSession.examination || '—')}</p>
          <p>التشخيص: {arabicPatientDisplay(printSession.diagnosis || '—')}</p>
          <h3>الإجراءات المنفذة</h3>
          {printSession.procedures.map((item: any) => (
            <p key={item.id}>
              {arabicPatientDisplay(item.service_name_snapshot)} · {item.execution_status === 'completed' ? 'مكتمل' : item.execution_status === 'partial' ? 'جزئي' : 'لم ينفذ'} · {assignmentLabel(item.tooth_assignment)}
            </p>
          ))}
          <p>ملاحظات الطبيب: {arabicPatientDisplay(printSession.clinical_note || '—')}</p>
        </div>
      )}

      <style>{`
        @page { size:A4; margin:10mm; }
        @media print {
          html,body { background:#fff!important; color:#111!important; margin:0!important; }
          body *:not(#clinical-session-print):not(#clinical-session-print *):not(:has(#clinical-session-print)) { display:none!important; visibility:hidden!important; }
          body *:has(#clinical-session-print) { visibility:visible!important; }
          #clinical-session-print,#clinical-session-print * { visibility:visible!important; }
          #clinical-session-print { display:block!important; position:static!important; box-sizing:border-box!important; width:100%!important; height:auto!important; min-height:250mm!important; margin:0!important; overflow:visible!important; color:#111!important; background:#fff!important; padding:2mm 4mm!important; font:14px/1.7 Arial,sans-serif; }
        }
      `}</style>
    </section>
  );
}
