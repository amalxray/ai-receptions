'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ScanLine } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useClinicContext } from '@/lib/useClinicContext';
import { buildPublicReviewUrl, buildReviewRequestMessage } from '@/lib/services/reviewRequest';
import { supabase } from '@/lib/supabase';
import {
  COMMUNICATION_STATUS_AR,
  COMMUNICATION_CHANNEL_AR,
  COMMUNICATION_TYPE_AR,
  communicationTypeAr,
} from '@/lib/dashboard/labels-ar';
import PatientFinancialFilesPanel from '@/components/dashboard/patients/PatientFinancialFilesPanel';
import PatientMedicalFilesTab, {
  isAnalyzablePanoramaFile,
  type MedicalFileRow,
} from '@/components/dashboard/patients/PatientMedicalFilesTab';
import PanoramaViewer from '@/components/dashboard/patients/PanoramaViewer';
import Skeleton from '@/components/ui/Skeleton';
import TransferDialog from '@/components/dashboard/imaging/TransferDialog';
import ReverseTransferDialog from '@/components/dashboard/imaging/ReverseTransferDialog';
import {
  appendPatientSession,
  appendQuickNote,
  buildWhatsAppHref,
  parsePatientSessions,
  patientTreatmentStatusLabel,
  resolvePatientAgeLabel,
  updatePatientSession,
  type PatientSession,
  type PatientSessionDraft,
  type PatientSessionStatus,
} from '@/components/dashboard/patients/smartProfile';
import PatientAppointmentsPanel, { type PatientAppointmentRow } from '@/components/dashboard/patients/PatientAppointmentsPanel';
import PatientSessionsPanel, { SessionsSkeleton } from '@/components/dashboard/patients/PatientSessionsPanel';
import PatientClinicalSessionsPanel from '@/components/dashboard/patients/PatientClinicalSessionsPanel';
import DentalSectionChooser from '@/components/dashboard/patients/DentalSectionChooser';
import PatientPrescriptionsPanel from '@/components/dashboard/patients/PatientPrescriptionsPanel';
import PatientTreatmentPlansPanel from '@/components/dashboard/patients/PatientTreatmentPlansPanel';
import PatientImagingRequestsPanel from '@/components/dashboard/patients/PatientImagingRequestsPanel';
import { arabicPatientDisplay } from '@/lib/patients/arabicPatientDisplay';
import { formatDateOnlyAr, formatTimeOnlyAr, formatDateTimeAr } from '@/lib/clinic/formatting';
import {
  belongsToPatient,
  filesTabKey,
  isImagingFile,
  patientFileTabs,
  resolvePatientFileTab,
  type ImagingRequestRow,
  type PatientFileTabKey,
} from '@/lib/services/imagingPatientFile';
import { imagingTypeLabel } from '@/lib/services/referralWorkflow';
import { requiresClinicalTreatmentCompletion } from '@/lib/services/patientLifecyclePolicy';
import { getPatientBalanceBadge } from '@/lib/utils/patientBalanceBadge';
import SmartPatientProfile, {
  type SmartPatientData,
  type SmartPatientStats,
  type SmartAppointment,
  type SmartTimelineItem,
} from '@/components/dashboard/patients/SmartPatientProfile';

/**
 * PATIENT DETAIL — full standalone page (/dashboard/{slug}/patients/{id}).
 * Replaces the cramped stacked layout inside the patients list: tabs give
 * each domain (overview / appointments / financial / medical files /
 * communications)
 * real width, the shell is responsive, and each tab fetches its own data
 * lazily. All data comes from membership-guarded APIs.
 *
 * N30 — the tab set is ACTIVITY-AWARE (`patientFileTabs(activity_type)`): a
 * dental clinic keeps its treatment-session and file tabs exactly as before,
 * while an imaging center gets the referral inbox for this patient and the
 * same files displayed as radiology studies. Nothing
 * is migrated and no other domain changes: an unknown activity type (or a
 * transient unresolved one) falls back to the dental reading.
 */

type PatientRecord = SmartPatientData;

type PatientAppointment = {
  id: string;
  service: string;
  appointment_date: string;
  appointment_time: string;
  status: string;
  provider_name?: string | null;
  patient_id: string;
};

type PatientCommunication = {
  id: string;
  type: string;
  channel: string;
  status: string;
  sent_at: string | null;
  attempt_count: number;
  last_error: string | null;
};


/**
 * N30 — the tab set is NOT a local constant anymore: it is derived per activity
 * by `patientFileTabs()` (lib/services/imagingPatientFile), which is also what
 * the tests pin. `TabKey` → `PatientFileTabKey`.
 */

function statusPill(status: string): string {
  const map: Record<string, string> = {
    confirmed: 'bg-emerald-500/15 text-emerald-300',
    scheduled: 'bg-cyan-500/15 text-cyan-300',
    completed: 'bg-cyan-500/15 text-cyan-300',
    cancelled: 'bg-red-500/15 text-red-300',
    no_show: 'bg-amber-500/15 text-amber-300',
    sent: 'bg-emerald-500/15 text-emerald-300',
    failed: 'bg-red-500/15 text-red-300',
    retried: 'bg-amber-500/15 text-amber-300',
  };
  return map[status] ?? 'bg-slate-800 text-slate-400';
}


export default function PatientDetailPage() {
  const t = useTranslations('dashboard');
  const { patientId, clinicSlug } = useParams<{ patientId: string; clinicSlug: string }>();
  const { clinicId, clinicName, authHeaders, role, enabledActivities, loading: clinicLoading } = useClinicContext();

  /** N30 — activity-aware tabs + derived shortcuts (single source: the model). */
  const tabs = useMemo(() => patientFileTabs(enabledActivities), [enabledActivities]);
  const imagingMode = isImagingFile(enabledActivities);
  const imagingEnabled = enabledActivities.includes('imaging_center');
  const requiresClinicalCompletion = requiresClinicalTreatmentCompletion(enabledActivities);
  const studiesTab: PatientFileTabKey = 'studies';
  const profileFilesTab = filesTabKey(enabledActivities);
  const reduceMotion = useReducedMotion();

  const [tab, setTab] = useState<PatientFileTabKey>('overview');
  const [sessionsTabVisited, setSessionsTabVisited] = useState(false);
  const [dentalSection, setDentalSection] = useState<'chooser' | 'plan' | 'session' | 'tracking'>('chooser');
  /**
   * `activity_type` resolves asynchronously, so a requested tab can briefly be
   * one this activity does not have (e.g. 'sessions' inside an imaging center).
   * Everything renders from the clamped value instead of a blank body.
   */
  const effectiveTab = resolvePatientFileTab(enabledActivities, tab);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showReverseTransfer, setShowReverseTransfer] = useState(false);
  const [panoramaViewerOpen, setPanoramaViewerOpen] = useState(false);
  const [panoramaFile, setPanoramaFile] = useState<{ id: string; original_filename: string | null } | null>(null);
  const [panoramaSourceTab, setPanoramaSourceTab] = useState<'files' | 'studies' | 'sessions' | null>(null);
  const [panoramaMode, setPanoramaMode] = useState<'view' | 'analysis'>('analysis');
  const [showEditModal, setShowEditModal] = useState(false);
  const [dentalChartContext, setDentalChartContext] = useState<'plan' | 'session'>('plan');
  const [editForm, setEditForm] = useState({
    name: '',
    phone: '',
    email: '',
    date_of_birth: '',
    gender: '' as '' | 'male' | 'female' | 'mr' | 'mrs',
    notes: '',
  });
  const [savingPatient, setSavingPatient] = useState(false);
  const [transferMsg, setTransferMsg] = useState<string | null>(null);
  const [treatmentError, setTreatmentError] = useState<string | null>(null);
  const [treatmentExceptions, setTreatmentExceptions] = useState<Record<string, string>>({});
  const [treatmentClosureSummary, setTreatmentClosureSummary] = useState<{
    treatment_status: 'active' | 'completed';
    file_status: 'open' | 'closed';
    outstanding_balance: number;
    invoice_count: number;
    balance_missing: boolean;
    pending_item_count: number;
    pending_items: Array<Record<string, unknown>>;
    requires_treatment_completion: boolean;
    imaging_workflow_active: boolean;
    pending_imaging_count: number;
    upcoming_appointment_count: number;
  }>({
    treatment_status: 'active',
    file_status: 'open',
    outstanding_balance: 0,
    invoice_count: 0,
    balance_missing: false,
    pending_item_count: 0,
    pending_items: [],
    requires_treatment_completion: true,
    imaging_workflow_active: false,
    pending_imaging_count: 0,
    upcoming_appointment_count: 0,
  });
  const [patient, setPatient] = useState<PatientRecord | null>(null);
  const [treatmentModal, setTreatmentModal] = useState<{
    mode: 'complete' | 'close' | 'reopen';
    blocked: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** B37 — bump to re-run the patient load from the error state. */
  const [reloadKey, setReloadKey] = useState(0);
  /** Authoritative file open/closed status fetched from the treatment-close API. */
  const [fileStatus, setFileStatus] = useState<'open' | 'closed' | null>(null);

  const [appointments, setAppointments] = useState<PatientAppointment[]>([]);
  const [apptsLoading, setApptsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);
  const [communications, setCommunications] = useState<PatientCommunication[]>([]);
  const [commsLoading, setCommsLoading] = useState(false);
  const [communicationsError, setCommunicationsError] = useState<string | null>(null);
  const [manualPushLoading, setManualPushLoading] = useState(false);
  const [manualPushMessage, setManualPushMessage] = useState<string | null>(null);
  /** Counters powering the N14 smart-profile activity cards (best effort). */
  const [overviewCounts, setOverviewCounts] = useState<SmartPatientStats>({
    visitsCount: 0,
    filesCount: 0,
    referralsCount: 0,
    invoicesCount: 0,
  });
  const [clinicalTimelineItems, setClinicalTimelineItems] = useState<SmartTimelineItem[]>([]);
  /**
   * N30 — `imaging_request_id` → label, so a study card in the 🩻 tab can say
   * WHICH referral produced it. Loaded only while that tab is open (the 🩹 tab
   * loads its own full rows), so the two never fetch the same thing twice.
   */
  const [requestsById, setRequestsById] = useState<Record<string, { label: string; status: string }>>({});

  useEffect(() => {
    if (effectiveTab === 'sessions' && !imagingMode) {
      setSessionsTabVisited(true);
    }
  }, [effectiveTab, imagingMode]);

  const reviewPhone =
    patient?.phone ??
    (typeof patient?.metadata?.phone === 'string' ? patient.metadata.phone : null);
  const canRequestReview = enabledActivities.includes('clinic') || enabledActivities.includes('imaging_center');
  const [reviewLinks, setReviewLinks] = useState<{ publicUrl: string | null; googleUrl: string | null; loading: boolean; error: boolean }>({
    publicUrl: null,
    googleUrl: null,
    loading: true,
    error: false,
  });

  useEffect(() => {
    if (!clinicId || clinicLoading || !canRequestReview) return;
    let active = true;
    setReviewLinks({ publicUrl: null, googleUrl: null, loading: true, error: false });

    void (async () => {
      const fallbackUrl = buildPublicReviewUrl(null, clinicSlug, false, window.location.origin);
      try {
        const headers = await authHeaders();
        const response = await fetch(`/api/clinic/public-page?clinic_id=${encodeURIComponent(clinicId)}`, { headers });
        if (!response.ok) throw new Error(`Public page settings request failed (${response.status})`);
        const result = await response.json();
        const config = result?.data;
        if (!config || config.slug !== clinicSlug) throw new Error('Public page tenant mismatch');
        const canonicalUrl = typeof config.canonicalUrl === 'string' && config.canonicalUrl.startsWith('https://')
          ? config.canonicalUrl
          : null;
        const publicUrl = buildPublicReviewUrl(
          canonicalUrl,
          clinicSlug,
          config.subdomainReady === true,
          window.location.origin,
        );
        const googleUrl = config.google_review_enabled === true && typeof config.google_review_url === 'string'
          ? config.google_review_url
          : null;
        if (active) setReviewLinks({ publicUrl, googleUrl, loading: false, error: false });
      } catch {
        if (active) setReviewLinks({ publicUrl: fallbackUrl, googleUrl: null, loading: false, error: true });
      }
    })();

    return () => { active = false; };
  }, [authHeaders, canRequestReview, clinicId, clinicLoading, clinicSlug]);

  const reviewWhatsAppHref = reviewLinks.publicUrl
    ? buildWhatsAppHref(reviewPhone, buildReviewRequestMessage(clinicName, reviewLinks.publicUrl, reviewLinks.googleUrl))
    : null;
  const canSendManualPush = role === 'owner' || role === 'admin';

  const openPanorama = useCallback((
    file: Pick<MedicalFileRow, 'id' | 'original_filename'>,
    sourceTab: 'files' | 'studies' | 'sessions',
    mode: 'view' | 'analysis' = 'analysis',
  ) => {
    setPanoramaFile({ id: file.id, original_filename: file.original_filename });
    setPanoramaSourceTab(sourceTab);
    setPanoramaMode(mode);
    setPanoramaViewerOpen(true);
  }, []);

  const sendManualPush = useCallback(async () => {
    if (!clinicId || !patientId || !canSendManualPush) return;
    setManualPushLoading(true);
    setManualPushMessage(null);
    try {
      const headers = await authHeaders();
      const requestPayload = {
        clinic_id: clinicId,
        title: 'تذكير من العيادة',
        body: 'لديك رسالة قصيرة من العيادة.',
        // The API validates url as an absolute URL; relative /portal would be a 400.
        url: new URL('/portal', window.location.origin).toString(),
      };
      const response = await fetch(`/api/clinic/patients/${encodeURIComponent(patientId)}/push`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        console.error('web_push_manual_send_failed', { status: response.status, code: body?.code, error: body?.error });
        if (response.status === 404 && body?.data?.skipped) throw new Error('لا يوجد اشتراك إشعارات لهذا المريض');
        if (response.status === 403) throw new Error('ليس لديك صلاحية إرسال إشعار لهذا المريض');
        if (response.status === 401) throw new Error('انتهت جلسة الدخول، أعد تسجيل الدخول');
        throw new Error(body?.error || `فشل إرسال الإشعار (HTTP ${response.status})`);
      }
      setManualPushMessage('تم إرسال الإشعار.');
    } catch (error) {
      setManualPushMessage(error instanceof Error ? error.message : 'تعذر إرسال الإشعار');
    } finally {
      setManualPushLoading(false);
    }
  }, [authHeaders, canSendManualPush, clinicId, patientId]);


  useEffect(() => {
    if (clinicLoading) return;
    if (!clinicId || !patientId) {
      setError(clinicId ? t('patientRecord.patientMissing') : t('patientRecord.clinicMissing'));
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const headers = await authHeaders();
        // B37: read this patient directly instead of fetching the patients list
        // and `.find()`-ing it. That list route returns the NEWEST 50 patients
        // only, so older patient rows remain visible instead of appearing deleted.
        const res = await fetch(
          `/api/patients/${encodeURIComponent(patientId)}?clinic_id=${encodeURIComponent(clinicId)}`,
          { headers }
        );
        if (res.status === 401) throw new Error(t('patientRecord.sessionExpired'));
        if (res.status === 403) throw new Error(t('patientRecord.permissionDenied'));
        if (res.status === 404) throw new Error(t('patientRecord.patientMissing'));
        if (!res.ok) throw new Error(t('patientRecord.loadError'));
        const found = (await res.json()) as PatientRecord;
        if (!found || typeof found !== 'object' || !found.id) throw new Error(t('patientRecord.patientUnavailable'));
        setPatient(found);
      } catch (e) {
        setError(e instanceof Error ? e.message : t('patientRecord.unknownError'));
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId, patientId, clinicLoading, reloadKey]);

  useEffect(() => {
    if (!clinicId || !patientId || !patient) return;
    let active = true;
    void (async () => {
      try {
        const headers = await authHeaders();
        const response = await fetch(
          `/api/patients/${encodeURIComponent(patientId)}/treatment-close?clinic_id=${encodeURIComponent(clinicId)}`,
          { headers, cache: 'no-store' },
        );
        if (!response.ok) return;
        const body = await response.json().catch(() => null);
        if (active && body?.data) setTreatmentClosureSummary(body.data);
      } catch {
        // The existing UI remains available; the server remains authoritative.
      }
    })();
    return () => {
      active = false;
    };
  }, [authHeaders, clinicId, patient, patientId, reloadKey]);

  /** Re-fetch the authoritative file status from the server before mutating it. */
  const reverifyFileStatus = useCallback(async (): Promise<'open' | 'closed' | null> => {
    if (!clinicId || !patientId) return null;
    try {
      const headers = await authHeaders();
      const response = await fetch(
        `/api/patients/${encodeURIComponent(patientId)}/treatment-close?clinic_id=${encodeURIComponent(clinicId)}`,
        { headers, cache: 'no-store' },
      );
      if (!response.ok) return null;
      const body = await response.json().catch(() => null);
      return body?.data?.file_status ?? null;
    } catch {
      return null;
    }
  }, [authHeaders, clinicId, patientId]);

  useEffect(() => {
    // The smart profile (overview) renders the appointment timeline, so the
    // same lazy fetch serves both tabs.
    if (effectiveTab !== 'appointments' && effectiveTab !== 'overview') return;
    if (!clinicId || !patientId) return;
    void (async () => {
      setApptsLoading(true);
      setAppointmentsError(null);
      try {
        const headers = await authHeaders();
        /**
         * B48 — Fix the "appointment is saved then disappears" issue.
         *
         * GET /api/appointments answers `{ data: [...] }`, but this effect checked
         * `Array.isArray(body)` and therefore stored an EMPTY list on every load.
         * A created appointment only ever lived in local state (onCreated), so it
         * looked saved until the page was refreshed — while the row was safely in
         * the database the whole time. Read the envelope, and ask the API for this
         * patient only (the clinic-wide list is capped and ordered oldest-first).
         */
        const res = await fetch(
          `/api/appointments?clinic_id=${encodeURIComponent(clinicId)}&patient_id=${encodeURIComponent(patientId)}`,
          { headers }
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(t('patientRecord.appointmentsLoadError'));
        }
        const payload = await res.json().catch(() => null);
        const rows: PatientAppointment[] = Array.isArray(payload)
          ? (payload as PatientAppointment[])
          : Array.isArray(payload?.data)
            ? (payload.data as PatientAppointment[])
            : [];
        // Defensive: a deployment that ignores `patient_id` still cannot leak
        // another patient's appointment into this file.
        setAppointments(rows.filter((a) => a.patient_id === patientId));
      } catch (error) {
        setAppointments([]);
        setAppointmentsError(error instanceof Error ? error.message : t('patientRecord.appointmentsLoadError'));
      } finally {
        setApptsLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, clinicId, patientId]);

  /**
   * N14 activity counters (files / invoices / referrals). Informational only:
   * any endpoint that is not reachable simply keeps its counter at 0 instead
   * of blocking the profile from rendering.
   */
  useEffect(() => {
    if (effectiveTab !== 'overview' || !clinicId || !patientId) return;
    let cancelled = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        const q = `clinic_id=${encodeURIComponent(clinicId)}&patient_id=${encodeURIComponent(patientId)}`;
        const [filesRes, invoicesRes, referralsRes] = await Promise.all([
          fetch(`/api/clinic/medical-files/list?${q}`, { headers }),
          fetch(`/api/clinic/accounting/invoices?${q}`, { headers }),
          // N30 — the same patient scope the 🩹 tab uses (direction=all keeps the
          // counter honest for both sides of a referral).
          fetch(`/api/imaging/referrals?${q}&direction=all`, { headers }),
        ]);
        const [filesJson, invoicesJson, referralsJson] = await Promise.all([
          filesRes.json().catch(() => null),
          invoicesRes.json().catch(() => null),
          referralsRes.json().catch(() => null),
        ]);
        if (cancelled) return;
        const rows = (payload: unknown): Record<string, unknown>[] => {
          const data = (payload as { data?: unknown } | null)?.data;
          return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
        };
        const fileRows = rows(filesJson);
        const panorama = fileRows.find((row) =>
          row.medical_category === 'panorama' &&
          typeof row.mime_type === 'string' &&
          typeof row.size_bytes === 'number' &&
          isAnalyzablePanoramaFile({
            medical_category: 'panorama',
            mime_type: row.mime_type,
            size_bytes: row.size_bytes,
            original_filename:
              typeof row.original_filename === 'string' ? row.original_filename : null,
          })
        );
        if (panorama) {
          const panoramaId = panorama.id;
          if (typeof panoramaId === 'string') {
            setPanoramaFile((current) => current ?? {
              id: panoramaId,
              original_filename:
                typeof panorama.original_filename === 'string' ? panorama.original_filename : null,
            });
          }
        }
        setOverviewCounts({
          visitsCount: 0,
          filesCount: filesRes.ok ? fileRows.length : 0,
          invoicesCount: invoicesRes.ok ? rows(invoicesJson).length : 0,
          // N30 — for an imaging center the patient may be linked as
          // `patient_id_center` (its own file created from the referral), so the
          // counter must accept either link; clinics keep the exact old rule.
          referralsCount: referralsRes.ok
            ? rows(referralsJson).filter((r) =>
                imagingEnabled
                  ? belongsToPatient(
                      {
                        patient_id: (r.patient_id as string | null) ?? null,
                        patient_id_center: (r.patient_id_center as string | null) ?? null,
                      },
                      patientId
                    )
                  : r.patient_id === patientId
              ).length
            : 0,
        });
      } catch {
        /* counters stay at zero — the profile still renders */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, clinicId, patientId]);


  useEffect(() => {
    if (effectiveTab !== 'communications' || !clinicId || !patientId) return;
    void (async () => {
      setCommsLoading(true);
      setCommunicationsError(null);
      try {
        const headers = await authHeaders();
        const res = await fetch(`/api/clinic/patients/${patientId}/communications?clinic_id=${encodeURIComponent(clinicId)}`, { headers });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(t('patientRecord.communicationsLoadError'));
        }
        const json = await res.json();
        setCommunications((Array.isArray(json) ? json : json.data ?? []) as PatientCommunication[]);
      } catch (error) {
        setCommunications([]);
        setCommunicationsError(error instanceof Error ? error.message : t('patientRecord.communicationsLoadError'));
      } finally {
        setCommsLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTab, clinicId, patientId]);

  /**
   * N30 — the requested tab may not exist for the resolved activity (see
   * `effectiveTab`): mirror the clamped value back into state so the nav
   * highlight matches what is actually rendered.
   */
  useEffect(() => {
    if (effectiveTab !== tab) setTab(effectiveTab);
  }, [effectiveTab, tab]);

  /**
   * N30 — the studies tab shows which referral each study documents, so it
   * needs an id → label index of this patient's requests. It runs only while
   * that tab is open (the 🩹 tab loads the full rows itself), which keeps the
   * two tabs from ever fetching the same list in the same view.
   */
  useEffect(() => {
    if (!imagingEnabled || effectiveTab !== studiesTab || !clinicId || !patientId) return;
    let cancelled = false;
    void (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch(
          `/api/imaging/referrals?clinic_id=${encodeURIComponent(clinicId)}&patient_id=${encodeURIComponent(patientId)}&direction=all`,
          { headers }
        );
        const json = await res.json().catch(() => null);
        const rows: ImagingRequestRow[] = res.ok && Array.isArray(json?.data) ? (json.data as ImagingRequestRow[]) : [];
        if (cancelled) return;
        setRequestsById(
          Object.fromEntries(
            rows
              .filter((row) => belongsToPatient(row, patientId))
              .map((row) => [
                row.id,
                { label: imagingTypeLabel(row.modality, row.requested_service), status: row.status },
              ])
          )
        );
      } catch {
        if (!cancelled) setRequestsById({});
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imagingEnabled, effectiveTab, studiesTab, clinicId, patientId]);

  /**
   * B39 — the quick-note button only toggled a collapsed block, so nothing was ever
   * stored (and for a patient with no notes the click did nothing at all).
   * Notes are appended to `patients.metadata.quick_notes` through
   * appendQuickNote, and only that key is sent: the PUT route shallow-merges
   * `body.metadata` over the existing JSONB, so source / status / medical
   * history / manual age can never be clobbered by a note. Local state is
   * updated from the same payload — the notes list and the smart timeline
   * re-render without a refetch.
   */
  const saveQuickNote = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!clinicId || !patient || !trimmed) return;

      const { data: sessionData } = await supabase.auth.getSession();
      const author = sessionData.session?.user?.email ?? role ?? undefined;

      const next = appendQuickNote(patient.metadata, {
        text: trimmed,
        date: new Date().toISOString(),
        ...(author ? { by: author } : {}),
      });

      const headers = await authHeaders();
      const res = await fetch(
        `/api/patients/${encodeURIComponent(patient.id)}?clinic_id=${encodeURIComponent(clinicId)}`,
        {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ metadata: { quick_notes: next.quick_notes } }),
        }
      );

      if (!res.ok) {
        if (res.status === 401) throw new Error(t('patientRecord.sessionExpired'));
        if (res.status === 404) throw new Error(t('patientRecord.patientMissing'));
        throw new Error(t('patientRecord.saveNoteError'));
      }

      setPatient((prev) =>
        prev ? { ...prev, metadata: { ...(prev.metadata ?? {}), quick_notes: next.quick_notes } } : prev
      );
    },
    [authHeaders, clinicId, patient, role]
  );

  /**
   * B23 — the appointment panel owns creation; the page merges the returned row
   * (typed back into `PatientAppointment`) so the timeline, the visits counter
   * and the overview refresh instantly.
   */
  const handleAppointmentCreated = useCallback(
    (created: PatientAppointmentRow) => {
      const row: PatientAppointment = {
        id: String(created.id),
        service: created.service ?? '',
        appointment_date: created.appointment_date,
        appointment_time: created.appointment_time ?? '',
        status: created.status,
        provider_name: created.provider_name ?? null,
        patient_id: patientId,
      };
      setAppointments((current) => [row, ...current.filter((item) => String(item.id) !== row.id)]);
    },
    [patientId]
  );

  const openPatientEdit = useCallback(() => {
    if (!patient) return;

    const metadata = (patient.metadata as Record<string, unknown> | undefined) ?? {};
    const nextGender =
      (typeof metadata.gender === 'string' && metadata.gender.trim()) ||
      (typeof (metadata.basic_info as Record<string, unknown> | undefined)?.gender === 'string'
        ? String((metadata.basic_info as Record<string, unknown>).gender)
        : '') ||
      '';

    setEditForm({
      name: patient.name ?? '',
      phone: patient.phone ?? '',
      email: patient.email ?? '',
      date_of_birth: patient.metadata?.date_of_birth ?? '',
      gender: (nextGender === 'male' || nextGender === 'female' || nextGender === 'mr' || nextGender === 'mrs') ? nextGender : '',
      notes: patient.notes ?? '',
    });
    setShowEditModal(true);
  }, [patient]);

  const savePatientEdits = useCallback(async () => {
    if (!patient || !clinicId || !patientId) return;

    setSavingPatient(true);
    try {
      const headers = await authHeaders();
      const metadataPayload = {
        gender: editForm.gender || null,
        basic_info: {
          ...(typeof (patient.metadata as Record<string, unknown> | undefined)?.basic_info === 'object'
            ? ((patient.metadata as Record<string, unknown>).basic_info as Record<string, unknown>)
            : {}),
          gender: editForm.gender || null,
        },
      };

      const res = await fetch(`/api/patients/${encodeURIComponent(patientId)}?clinic_id=${encodeURIComponent(clinicId)}`, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editForm.name.trim() || null,
          phone: editForm.phone.trim() || null,
          email: editForm.email.trim() || null,
          date_of_birth: editForm.date_of_birth || null,
          notes: editForm.notes.trim() || null,
          metadata: metadataPayload,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(t('patientRecord.patientSaveError'));
      }

      const saved = (await res.json()) as Partial<PatientRecord>;
      const mergedMetadata = {
        ...(patient.metadata ?? {}),
        ...(saved.metadata ?? {}),
        gender: editForm.gender || null,
        basic_info: {
          ...((patient.metadata as Record<string, unknown> | undefined)?.basic_info as Record<string, unknown> | undefined ?? {}),
          ...(((saved.metadata as Record<string, unknown> | undefined)?.basic_info as Record<string, unknown> | undefined) ?? {}),
          gender: editForm.gender || null,
        },
        date_of_birth:
          saved.metadata?.date_of_birth ??
          patient.metadata?.date_of_birth ??
          (editForm.date_of_birth || null),
      };

      const nextPatient = {
        ...patient,
        ...saved,
        name: saved.name ?? patient.name,
        phone: saved.phone ?? patient.phone,
        email: saved.email ?? patient.email,
        notes: saved.notes ?? patient.notes,
        metadata: mergedMetadata,
      } as PatientRecord;

      setPatient(nextPatient);
      setShowEditModal(false);
      setTransferMsg(t('patientRecord.patientSaveSuccess'));
    } catch (error) {
      console.error('Error updating patient', error);
      setTransferMsg(error instanceof Error ? error.message : t('patientRecord.patientSaveError'));
    } finally {
      setSavingPatient(false);
    }
  }, [authHeaders, clinicId, editForm, patient, patientId]);

  /** N26 — the treatment plan lives in `metadata.sessions` (no migration). */
  const sessions = useMemo(() => parsePatientSessions(patient?.metadata), [patient?.metadata]);

  /**
   * N26 — one writer for the whole plan. Like the notes path, ONLY the `sessions`
   * key is sent: the PUT route shallow-merges `body.metadata` over the stored
   * JSONB, so a session can never clobber quick notes, medical history or the
   * manual age. Local state is updated from the same payload, so the progress bar
   * and the cards move without a refetch.
   */
  const persistSessions = useCallback(
    async (next: { sessions: PatientSession[] }, failureMessage: string) => {
      if (!clinicId || !patient) throw new Error(t('patientRecord.selectPatient'));
      const headers = await authHeaders();
      const res = await fetch(
        `/api/patients/${encodeURIComponent(patient.id)}?clinic_id=${encodeURIComponent(clinicId)}`,
        {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ metadata: { sessions: next.sessions } }),
        }
      );
      if (!res.ok) {
        if (res.status === 401) throw new Error(t('patientRecord.sessionExpired'));
        if (res.status === 404) throw new Error(t('patientRecord.patientMissing'));
        throw new Error(failureMessage);
      }
      setPatient((prev) =>
        prev ? { ...prev, metadata: { ...(prev.metadata ?? {}), sessions: next.sessions } } : prev
      );
    },
    [authHeaders, clinicId, patient]
  );

  const addSession = useCallback(
    async (draft: PatientSessionDraft) => {
      if (!patient) throw new Error(t('patientRecord.selectPatient'));
      await persistSessions(appendPatientSession(patient.metadata, draft), t('patientRecord.sessionSaveError'));
    },
    [patient, persistSessions]
  );

  const changeSessionStatus = useCallback(
    async (session: PatientSession, status: PatientSessionStatus) => {
      if (!patient) throw new Error(t('patientRecord.selectPatient'));
      await persistSessions(
        updatePatientSession(patient.metadata, session.id, { status }),
        t('patientRecord.sessionUpdateError')
      );
    },
    [patient, persistSessions]
  );

  const outstandingDebt = treatmentClosureSummary.outstanding_balance;
  const patientBalanceBadge = getPatientBalanceBadge(
    treatmentClosureSummary.file_status,
    treatmentClosureSummary.balance_missing,
    outstandingDebt,
  );

  const openTreatmentModal = useCallback(
    (mode: 'complete' | 'close' | 'reopen') => {
      if (!patient) return;
      const blocked =
        mode === 'close'
        && (
          (requiresClinicalCompletion && treatmentClosureSummary.treatment_status !== 'completed')
          || outstandingDebt > 0
          || treatmentClosureSummary.balance_missing
          || (requiresClinicalCompletion && treatmentClosureSummary.invoice_count === 0)
          || treatmentClosureSummary.pending_imaging_count > 0
          || treatmentClosureSummary.upcoming_appointment_count > 0
        );
      setTreatmentError(null);
      setTreatmentExceptions({});
      setTreatmentModal({ mode, blocked });
    },
    [
      outstandingDebt,
      patient,
      requiresClinicalCompletion,
      treatmentClosureSummary.balance_missing,
      treatmentClosureSummary.invoice_count,
      treatmentClosureSummary.pending_imaging_count,
      treatmentClosureSummary.treatment_status,
      treatmentClosureSummary.upcoming_appointment_count,
    ]
  );

  const confirmTreatmentAction = useCallback(async () => {
    if (!patient) return;
    if (treatmentModal?.mode === 'complete' && treatmentClosureSummary.pending_item_count > 0) {
      const missingReason = treatmentClosureSummary.pending_items.some((item) =>
        (item.status === 'deferred' || item.status === 'cancelled')
        && !(treatmentExceptions[String(item.id ?? item.plan_item_id ?? '')] ?? '').trim()
      );
      if (missingReason) {
        setTreatmentError('يجب توثيق سبب التأجيل أو الإلغاء لكل إجراء معلّق.');
        return;
      }
    }
    if (treatmentModal?.mode === 'close' && (
      (requiresClinicalCompletion && treatmentClosureSummary.treatment_status !== 'completed')
      || outstandingDebt > 0
      || treatmentClosureSummary.balance_missing
      || (requiresClinicalCompletion && treatmentClosureSummary.invoice_count === 0)
      || treatmentClosureSummary.pending_imaging_count > 0
      || treatmentClosureSummary.upcoming_appointment_count > 0
    )) {
      setTreatmentModal({ mode: 'close', blocked: true });
      return;
    }

    setTreatmentError(null);

    // Re-verify the authoritative file status from the server before POSTing (race guard).
    const serverFileStatus = await reverifyFileStatus();
    // إذا تعذر جلب الحالة أو كانت غير معروفة، أوقف العملية تماماً ولا ترسل POST.
    if (serverFileStatus === null) {
      setTreatmentError('تعذر التحقق من حالة الملف على الخادم — أعد المحاولة.');
      setTreatmentModal(null);
      return;
    }
    const expectedStatus = treatmentModal?.mode === 'close' ? 'open' : 'closed';
    if (serverFileStatus !== expectedStatus) {
      setTreatmentError(
        treatmentModal?.mode === 'close'
          ? 'الملف مغلق بالفعل على الخادم — لا يمكن إغلاقه مرة أخرى'
          : 'الملف مفتوح بالفعل على الخادم — لا يمكن إعادة فتحه'
      );
      setTreatmentModal(null);
      return;
    }

    try {
      const action =
        treatmentModal?.mode === 'complete' ? 'complete_treatment'
          : treatmentModal?.mode === 'close' ? 'close_file'
            : 'reopen_file';
      const headers = await authHeaders();
      const exceptions = treatmentModal.mode === 'complete'
        ? treatmentClosureSummary.pending_items
            .filter((item) => item.status === 'deferred' || item.status === 'cancelled')
            .map((item) => ({
              plan_item_id: String(item.id ?? item.plan_item_id ?? ''),
              reason: treatmentExceptions[String(item.id ?? item.plan_item_id ?? '')] ?? '',
            }))
            .filter((item) => item.plan_item_id && item.reason.trim().length > 0)
        : [];
      const response = await fetch(
        `/api/patients/${encodeURIComponent(patient.id)}/treatment-close?clinic_id=${encodeURIComponent(clinicId ?? '')}`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, exceptions }),
        },
      );
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error || t('patientRecord.treatmentUpdateError'));
      setReloadKey((key) => key + 1);
      setTreatmentModal(null);
    } catch (error) {
      setTreatmentError(error instanceof Error ? error.message : t('patientRecord.treatmentUpdateError'));
    }
  }, [authHeaders, clinicId, enabledActivities, outstandingDebt, patient, t, treatmentClosureSummary.balance_missing, treatmentClosureSummary.invoice_count, treatmentClosureSummary.pending_item_count, treatmentClosureSummary.pending_items, treatmentClosureSummary.pending_imaging_count, treatmentClosureSummary.treatment_status, treatmentClosureSummary.upcoming_appointment_count, treatmentExceptions, treatmentModal, reverifyFileStatus]);

  const past = useMemo(
    () => appointments.filter((a) => a.status === 'completed' || a.status === 'cancelled' || a.status === 'no_show'),
    [appointments]
  );

  /** N14 smart profile: visits counter comes from appointments, the rest from `overviewCounts`. */
  const smartStats = useMemo<SmartPatientStats>(
    () => ({ ...overviewCounts, visitsCount: appointments.length }),
    [appointments, overviewCounts]
  );

  const upcomingAppointmentsCount = useMemo(
    () => appointments.filter((item) => ['scheduled', 'confirmed', 'pending'].includes(item.status)).length,
    [appointments]
  );
  const profilePatient = useMemo(
    () => (patient ? { ...patient, status: patientTreatmentStatusLabel(patient.metadata) } : null),
    [patient]
  );

  const smartAppointments = useMemo<SmartAppointment[]>(
    () =>
      [...appointments]
        .sort((a, b) => (b.appointment_date + (b.appointment_time ?? '')).localeCompare(a.appointment_date + (a.appointment_time ?? '')))
        .map((a) => ({
          id: a.id,
          service: a.service,
          appointment_date: a.appointment_date,
          appointment_time: a.appointment_time ?? null,
          status: a.status,
          provider_name: a.provider_name ?? null,
        })),
    [appointments]
  );

  useEffect(() => {
    if (imagingMode || effectiveTab !== 'overview' || !clinicId || !patientId) {
      setClinicalTimelineItems([]);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const headers = await authHeaders();
        const [sessionsResponse, prescriptionsResponse] = await Promise.all([
          fetch(`/api/patients/${patientId}/clinical-sessions?clinic_id=${clinicId}`, { headers, cache: 'no-store' }),
          fetch(`/api/patients/${patientId}/prescriptions?clinic_id=${clinicId}`, { headers, cache: 'no-store' }),
        ]);
        if (!sessionsResponse.ok || !prescriptionsResponse.ok) return;
        const [sessionsPayload, prescriptionsPayload] = await Promise.all([
          sessionsResponse.json(), prescriptionsResponse.json(),
        ]);
        const sessionItems: SmartTimelineItem[] = (Array.isArray(sessionsPayload?.data) ? sessionsPayload.data : []).map((session: Record<string, unknown>) => {
          const status = String(session.status ?? 'draft');
          const stamp = String(session.occurred_at ?? session.created_at ?? new Date().toISOString());
          const procedures = Array.isArray(session.procedures) ? session.procedures : [];
          const procedureLabel = procedures.map((procedure: Record<string, unknown>) => arabicPatientDisplay(String(procedure.service_name_snapshot ?? ''))).filter(Boolean).join('، ');
          return {
            id: `clinical-session:${String(session.id)}`,
            title: status === 'superseded' ? 'تصحيح جلسة علاجية موثق' : 'جلسة علاجية منظمة',
            subtitle: arabicPatientDisplay(String(session.diagnosis || session.visit_reason || procedureLabel || 'تفاصيل الجلسة')),
            date: formatDateOnlyAr(stamp),
            time: formatTimeOnlyAr(stamp),
            status: status === 'finalized' ? 'completed' : status === 'superseded' || status === 'voided' ? 'cancelled' : 'in_progress',
            iconType: 'session',
            sessionStatus: status === 'finalized' || status === 'superseded' ? 'done' : status === 'voided' ? 'cancelled' : 'planned',
            procedure: procedureLabel || undefined,
          };
        });
        const prescriptionItems: SmartTimelineItem[] = [];
        for (const prescription of (Array.isArray(prescriptionsPayload?.data) ? prescriptionsPayload.data : [])) {
          for (const version of (Array.isArray(prescription.versions) ? prescription.versions : [])) {
            if (version.status !== 'issued') continue;
            const stamp = String(version.issued_at ?? version.prescribed_at ?? version.created_at ?? new Date().toISOString());
            const medicationNames = (Array.isArray(version.items) ? version.items : []).map((item: Record<string, unknown>) => String(item.medication_name ?? '')).filter(Boolean).join('، ');
            prescriptionItems.push({
              id: `prescription-version:${String(version.id)}`,
              title: version.supersedes_version_id ? 'إصدار وصفة طبية معدّل' : 'إصدار وصفة طبية',
              subtitle: medicationNames || `الإصدار ${String(version.version_number ?? '')}`,
              date: formatDateOnlyAr(stamp),
              time: formatTimeOnlyAr(stamp),
              status: 'completed',
              iconType: 'medical',
            });
          }
          for (const event of (Array.isArray(prescription.events) ? prescription.events : [])) {
            if (event.event_type !== 'discontinued') continue;
            const stamp = String(event.occurred_at ?? new Date().toISOString());
            prescriptionItems.push({
              id: `prescription-event:${String(event.id)}`,
              title: 'توثيق إيقاف دواء',
              subtitle: String(event.reason || 'سبب الإيقاف محفوظ في الوصفة'),
              date: formatDateOnlyAr(stamp),
              time: formatTimeOnlyAr(stamp),
              status: 'completed',
              iconType: 'medical',
            });
          }
        }
        if (active) setClinicalTimelineItems([...sessionItems, ...prescriptionItems]);
      } catch {
        if (active) setClinicalTimelineItems([]);
      }
    })();
    return () => { active = false; };
  }, [authHeaders, clinicId, effectiveTab, imagingMode, patientId]);


  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/dashboard/${clinicSlug}/patients`}
          className="rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs text-slate-300 transition hover:border-cyan-500/50 hover:text-white"
        >
          ← {t('patientRecord.returnToPatients')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {patient && <h1 className="text-lg font-bold text-white">👤 {patient.name}</h1>}
          {patient && (
            <div className="flex flex-wrap gap-2">
              {requiresClinicalCompletion && <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${
                treatmentClosureSummary.treatment_status === 'completed'
                  ? 'bg-cyan-500/15 text-cyan-200 ring-cyan-500/40'
                  : 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/40'
              }`}>
                {treatmentClosureSummary.treatment_status === 'completed' ? 'العلاج مكتمل' : 'العلاج نشط'}
              </span>}
              <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${patientBalanceBadge.className}`}>
                {patientBalanceBadge.label}
              </span>
            </div>
          )}
          {patient && (
            <div className="flex flex-wrap gap-2">
              {requiresClinicalCompletion && treatmentClosureSummary.treatment_status !== 'completed' ? (
                <button
                  type="button"
                  onClick={() => openTreatmentModal('complete')}
                  className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
                >
                  إنهاء العلاج سريرياً
                </button>
              ) : requiresClinicalCompletion ? (
                <span className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200">
                  العلاج مكتمل
                </span>
              ) : null}
              {treatmentClosureSummary.file_status === 'closed' ? (
                <button
                  type="button"
                  onClick={() => openTreatmentModal('reopen')}
                  className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200"
                >
                  إعادة فتح الملف
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openTreatmentModal('close')}
                  className="rounded-full border border-amber-500/50 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
                >
                  إغلاق ملف المريض
                </button>
              )}
            </div>
          )}
          {patient && !clinicLoading && canRequestReview && (
            <div className="flex flex-col items-start gap-1">
              <button
                type="button"
                disabled={!reviewWhatsAppHref}
                onClick={() => {
                  if (reviewWhatsAppHref) window.open(reviewWhatsAppHref, '_blank', 'noopener,noreferrer');
                }}
                title={!reviewPhone ? t('patientRecord.noPatientPhone') : reviewLinks.error ? t('patientRecord.reviewSettingsUnavailable') : reviewLinks.loading ? t('patientRecord.reviewSettingsLoading') : t('patientRecord.sendReview')}
                className="rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:border-amber-300/70 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                ⭐ {t('patientRecord.requestReview')}
              </button>
              {reviewLinks.error && (
                <span className="text-[10px] text-amber-300" role="status">{t('patientRecord.reviewSettingsUnavailable')}</span>
              )}
            </div>
          )}
          {patient && (
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 marker:content-none">
                إجراءات إضافية
              </summary>
              <div className="absolute right-0 z-20 mt-2 grid min-w-48 gap-2 rounded-xl border border-slate-700 bg-slate-950 p-2 shadow-xl">
                {clinicId && canSendManualPush && (
                  <button
                    type="button"
                    onClick={() => void sendManualPush()}
                    disabled={manualPushLoading}
                    className="rounded-lg px-3 py-2 text-right text-xs font-semibold text-cyan-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {manualPushLoading ? 'جارٍ الإرسال…' : 'إرسال إشعار'}
                  </button>
                )}
                {clinicId && !clinicLoading && enabledActivities.includes('clinic') && (
                  <button
                    type="button"
                    onClick={() => setShowTransfer(true)}
                    className="rounded-lg px-3 py-2 text-right text-xs font-semibold text-cyan-200 hover:bg-slate-800"
                  >
                    🩻 {t('patientRecord.transferToImaging')}
                  </button>
                )}
                {clinicId && !clinicLoading && imagingEnabled && (
                  <button
                    type="button"
                    onClick={() => setShowReverseTransfer(true)}
                    className="rounded-lg px-3 py-2 text-right text-xs font-semibold text-violet-200 hover:bg-slate-800"
                  >
                    ↩️ {t('patientRecord.reverseTransfer')}
                  </button>
                )}

              </div>
            </details>
          )}
        </div>
      </div>
      {manualPushMessage && (
        <p className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-200" role="status">
          {manualPushMessage}
        </p>
      )}

      {/* N26 — a skeleton instead of a text loading line: the patient row carries
          `metadata.sessions`, so this is exactly what the page is waiting for. */}
      {loading && (
        <div className="space-y-3">
          <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
            <div className="h-4 w-40 rounded-full bg-slate-800" />
            <div className="mt-3 h-3 w-64 rounded-full bg-slate-800/70" />
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="h-16 rounded-xl bg-slate-800/50" />
              <div className="h-16 rounded-xl bg-slate-800/50" />
              <div className="h-16 rounded-xl bg-slate-800/50" />
            </div>
          </div>
          <SessionsSkeleton variant="full" />
        </div>
      )}
      {!loading && error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="rounded-full border border-rose-400/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/20"
          >
            🔄 {t('patientRecord.retry')}
          </button>
        </div>
      )}

      {!loading && !error && patient && (
        <>
          <nav
            aria-label={t('patientRecord.tabsLabel')}
            className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/70 p-1.5"
          >
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  effectiveTab === t.key ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-cyan-500/40' : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          {panoramaFile && (
            <div className={`mt-4 ${panoramaViewerOpen && panoramaSourceTab === effectiveTab ? '' : 'hidden'}`}>
              <PanoramaViewer
                clinicId={clinicId}
                patientId={patient.id}
                medicalFileId={panoramaFile.id}
                filename={panoramaFile.original_filename ?? 'panorama'}
                authHeaders={authHeaders}
                manualStart
                mode={panoramaMode}
                visible={panoramaViewerOpen && panoramaSourceTab === effectiveTab}
                onClose={() => setPanoramaViewerOpen(false)}
                onAnalyzeRequest={() => setPanoramaMode('analysis')}
              />
            </div>
          )}

          <div className="min-h-[40vh]">
            {effectiveTab === 'overview' && (
              <div className="space-y-4">
                {/* N14 — Smart Patient Profile (3-level cognitive layout).
                    N27 — the profile merges `metadata.sessions` itself, so only the
                    click target needs routing: a 🦷 event opens the sessions tab.
                    N30 — an imaging center has no treatment sessions, so the same
                    click routes to its own referral tab instead, and the referral
                    counter opens the 🩹 list rather than a transfer dialog. */}
                <SmartPatientProfile
                  patient={profilePatient ?? patient}
                  stats={smartStats}
                  appointments={smartAppointments}
                  additionalTimelineItems={clinicalTimelineItems}
                  onOpenVisits={() => setTab('appointments')}
                  onOpenFiles={() => setTab(profileFilesTab)}
                  onOpenInvoices={() => setTab('financial')}
                  onOpenReferrals={() => (imagingEnabled ? setTab('requests') : setShowTransfer(true))}
                  onEditPatient={openPatientEdit}
                  onOpenTimelineDetail={(item) => {
                    if (item.iconType === 'session') setTab(imagingMode ? 'requests' : 'sessions');
                    else if (item.iconType === 'medical') setTab(imagingMode ? 'studies' : 'prescriptions');
                    else if (item.iconType === 'invoice') setTab('financial');
                    else if (item.iconType === 'file') setTab(profileFilesTab);
                    else if (item.iconType === 'referral') setTab('requests');
                    else setTab('appointments');
                  }}
                  onSaveQuickNote={saveQuickNote}
                />

                <div className="grid gap-4 lg:grid-cols-2">
                  <details className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                    <summary className="cursor-pointer text-sm font-semibold text-white">{t('patientRecord.contactDetails')}</summary>
                    <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                      <dt className="text-slate-500">{t('patientRecord.phone')}</dt>
                      <dd className="text-slate-200" dir="ltr">{patient.phone || '—'}</dd>
                      <dt className="text-slate-500">{t('patientRecord.email')}</dt>
                      <dd className="text-slate-200" dir="ltr">{patient.email || '—'}</dd>
                    </dl>
                  </details>
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                    {appointmentsError ? (
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={appointmentsError}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
                        >
                          <div className="flex items-center gap-2 font-semibold">
                            <span>⚠️</span>
                            <span>{t('patientRecord.appointmentsLoadFailed')}</span>
                          </div>
                          <p className="mt-2 text-rose-100/90">{appointmentsError}</p>
                        </motion.div>
                      </AnimatePresence>
                    ) : (
                      <>
                        <PatientAppointmentsPanel
                          variant="compact"
                          clinicId={clinicId}
                          patientId={patientId}
                          patientName={patient.name}
                          appointments={appointments}
                          loading={apptsLoading}
                          authHeaders={authHeaders}
                          onCreated={handleAppointmentCreated}
                        />
                        <p className="mt-4 text-xs text-slate-500">
                          {t('patientRecord.appointmentsTabHint', { count: past.length })}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* N26 — The treatment plan shows completed/remaining sessions and upcoming visits.
                    N30 — an imaging center has no treatment plan, so the same slot
                    carries its referral workload (🩹) with a one-click jump. */}
                {imagingMode ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                    <div>
                      <p className="text-sm font-semibold text-white">🩹 {t('patientRecord.imagingRequests')}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {overviewCounts.referralsCount > 0
                          ? t('patientRecord.referralCount', { count: overviewCounts.referralsCount })
                          : t('patientRecord.noImagingRequests')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('requests')}
                      className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
                    >
                      {t('patientRecord.viewRequests')}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
                    <PatientSessionsPanel
                      variant="compact"
                      clinicId={clinicId}
                      authHeaders={authHeaders}
                      sessions={sessions}
                    />
                  </div>
                )}
              </div>
            )}


            {effectiveTab === 'appointments' && (
              <PatientAppointmentsPanel
                variant="full"
                clinicId={clinicId}
                patientId={patientId}
                patientName={patient.name}
                appointments={appointments}
                loading={apptsLoading}
                authHeaders={authHeaders}
                onCreated={handleAppointmentCreated}
              />
            )}

            {/* N30 — Imaging requests are only rendered for imaging centers.
                clinic, whose tab set has no 'requests' key at all). */}
            {effectiveTab === 'requests' && clinicId && (
              <PatientImagingRequestsPanel
                clinicId={clinicId}
                patientId={patient.id}
                clinicSlug={clinicSlug}
                authHeaders={authHeaders}
                onOpenStudies={() => setTab(imagingEnabled ? 'studies' : profileFilesTab)}
                onCountChange={(count) =>
                  setOverviewCounts((prev) =>
                    prev.referralsCount === count ? prev : { ...prev, referralsCount: count }
                  )
                }
              />
            )}

            {/* Dental treatment plan (N26) — `effectiveTab` can never be
                'sessions' inside an imaging center (the tab does not exist). */}
            {!imagingMode && sessionsTabVisited && (
              <div
                hidden={effectiveTab !== 'sessions'}
                aria-hidden={effectiveTab !== 'sessions'}
                className={`space-y-6 ${effectiveTab === 'sessions' ? '' : 'hidden'}`}
              >
                {panoramaFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setPanoramaSourceTab('sessions');
                      setPanoramaMode('analysis');
                      setPanoramaViewerOpen(true);
                    }}
                    className="group relative w-full overflow-hidden rounded-[22px] border border-cyan-300/70 bg-[radial-gradient(ellipse_at_12%_0%,rgba(34,211,238,0.19),transparent_42%),linear-gradient(125deg,rgba(224,242,254,0.96),rgba(255,255,255,0.84)_46%,rgba(224,231,255,0.9))] p-4 text-right shadow-[0_0_0_1px_rgba(59,130,246,0.16),0_16px_42px_-28px_rgba(14,165,233,0.8),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-2xl transition duration-300 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-[0_0_0_1px_rgba(34,211,238,0.42),0_0_34px_-10px_rgba(34,211,238,0.48),0_22px_50px_-25px_rgba(79,70,229,0.62),inset_0_1px_0_rgba(255,255,255,0.95)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 motion-reduce:transform-none motion-reduce:transition-none sm:w-[min(100%,420px)]"
                    aria-label="فتح الأشعة والصور"
                  >
                    <span className="absolute inset-y-0 start-0 w-1 bg-gradient-to-b from-cyan-400 via-blue-500 to-indigo-500 opacity-80" aria-hidden="true" />
                    <span className="flex items-center gap-3">
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-200/90 bg-[linear-gradient(145deg,rgba(255,255,255,0.95),rgba(207,250,254,0.78)_58%,rgba(224,231,255,0.9))] text-cyan-700 shadow-[0_0_22px_-9px_rgba(6,182,212,0.9),inset_0_1px_0_rgba(255,255,255,0.95)] transition duration-300 group-hover:scale-105 group-hover:border-blue-200 group-hover:text-indigo-600 group-hover:drop-shadow-[0_0_9px_rgba(34,211,238,0.8)]" aria-hidden="true">
                        <ScanLine size={25} strokeWidth={2.2} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-base font-extrabold text-slate-950">الأشعة والصور</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-600">افتح صور الأشعة ومراجعتها والتحليل المرتبط بها للمريض.</span>
                      </span>
                    </span>
                  </button>
                )}
                <AnimatePresence mode="wait" initial={false}>
                  {dentalSection === 'chooser' ? (
                    <DentalSectionChooser
                      key="dental-section-chooser"
                      onSelect={(section) => {
                        setDentalSection(section);
                        setDentalChartContext(section === 'session' || section === 'tracking' ? 'session' : 'plan');
                      }}
                    />
                  ) : (
                    <motion.section
                      key={`dental-section-${dentalSection}`}
                      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
                      transition={{ duration: reduceMotion ? 0 : 0.18 }}
                      className="space-y-4"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDentalSection('chooser');
                          setDentalChartContext('plan');
                        }}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 motion-reduce:transition-none"
                      >
                        <ArrowRight size={16} aria-hidden="true" /> جميع أقسام العلاج
                      </button>

                      <div className={dentalSection === 'plan' ? 'block' : 'hidden'} aria-hidden={dentalSection !== 'plan'}>
                        <section className="rounded-3xl border border-sky-200/80 bg-[radial-gradient(ellipse_at_8%_0%,rgba(34,211,238,0.1),transparent_40%),linear-gradient(145deg,rgba(224,242,254,0.78),rgba(255,255,255,0.94)_55%,rgba(224,231,255,0.74))] p-2 shadow-[0_16px_42px_-28px_rgba(2,132,199,0.52)] backdrop-blur-xl sm:p-5">
                          <div className="mb-4 border-b border-sky-100 pb-3">
                            <h2 className="text-lg font-extrabold text-sky-950">خطة العلاج والأسنان</h2>
                            <p className="mt-1 text-sm text-slate-600">ماذا يحتاج المريض؟ تُسجّل الخطة العلاج المقترح ولا تعني أن الإجراء نُفّذ.</p>
                          </div>
                          <PatientTreatmentPlansPanel
                            clinicId={clinicId}
                            patientId={patient.id}
                            authHeaders={authHeaders}
                            chartContext={dentalChartContext}
                            onChartContextChange={setDentalChartContext}
                          />
                        </section>
                      </div>

                      {clinicId && (
                        <div className={dentalSection === 'session' || dentalSection === 'tracking' ? 'block' : 'hidden'} aria-hidden={dentalSection !== 'session' && dentalSection !== 'tracking'}>
                          <section className={`rounded-3xl border p-3 shadow-[0_12px_36px_-26px_rgba(5,150,105,0.35)] sm:p-5 ${dentalSection === 'tracking' ? 'border-violet-200 bg-gradient-to-br from-violet-50/70 via-white to-purple-50/50' : 'border-emerald-200 bg-gradient-to-br from-emerald-50/70 via-white to-green-50/50'}`}>
                            <div className={`mb-4 border-b pb-3 ${dentalSection === 'tracking' ? 'border-violet-100' : 'border-emerald-100'}`}>
                              <h2 className={`text-lg font-extrabold ${dentalSection === 'tracking' ? 'text-violet-950' : 'text-emerald-950'}`}>{dentalSection === 'tracking' ? 'متابعة العلاج وسجل الجلسات' : 'تسجيل الحالة المرضية'}</h2>
                              <p className="mt-1 text-sm text-slate-600">{dentalSection === 'tracking' ? 'إلى أين وصل العلاج؟ التقدم يحسب من التنفيذ السريري المعتمد فقط.' : 'ماذا فعل الطبيب؟ سجّل التنفيذ الفعلي دون تعديل خطة العلاج.'}</p>
                            </div>
                            <PatientClinicalSessionsPanel
                              clinicId={clinicId}
                              patientId={patient.id}
                              authHeaders={authHeaders}
                              patientName={patient.name}
                              chartContext={dentalChartContext}
                              onChartContextChange={setDentalChartContext}
                              view={dentalSection === 'tracking' ? 'tracking' : 'entry'}
                              onNavigateToEntry={() => {
                                setDentalSection('session');
                                setDentalChartContext('session');
                              }}
                            />
                            {dentalSection === 'tracking' && (
                              <details className="mt-4 rounded-2xl border border-violet-200 bg-white/80 p-4">
                                <summary className="cursor-pointer text-sm font-bold text-violet-950">السجل التاريخي السابق · قراءة فقط</summary>
                                <p className="mt-2 text-xs text-slate-500">سجل محفوظ بصيغته التاريخية؛ لا يُعدّ بديلاً عن توثيق الجلسات المنظمة.</p>
                                <div className="mt-4">
                                  <PatientSessionsPanel
                                    variant="full"
                                    clinicId={clinicId}
                                    authHeaders={authHeaders}
                                    sessions={sessions}
                                    readOnly
                                  />
                                </div>
                              </details>
                            )}
                          </section>
                        </div>
                      )}
                    </motion.section>
                  )}
                </AnimatePresence>
              </div>
            )}

            {effectiveTab === 'prescriptions' && !imagingMode && clinicId && (
              <PatientPrescriptionsPanel clinicId={clinicId} patientId={patient.id} patientName={patient.name} authHeaders={authHeaders} />
            )}

            {effectiveTab === 'financial' && (
              <PatientFinancialFilesPanel patientId={patient.id} patientName={patient.name} />
            )}

            {/* Medical imaging files: direct upload up to 2 GiB (X-ray / CBCT / DICOM).
                `files` (dental wording) and `studies` (radiology wording) are the
                SAME data and the SAME component — only the reading differs. */}
            {effectiveTab === 'files' && clinicId && (
              <PatientMedicalFilesTab
                clinicId={clinicId}
                patientId={patient.id}
                authHeaders={authHeaders}
                onOpenPanorama={(file, mode) => openPanorama(file, 'files', mode)}
                onCountChange={(count) =>
                  setOverviewCounts((prev) =>
                    prev.filesCount === count ? prev : { ...prev, filesCount: count }
                  )
                }
              />
            )}

            {effectiveTab === 'studies' && clinicId && (
              <PatientMedicalFilesTab
                variant="imaging"
                clinicId={clinicId}
                patientId={patient.id}
                authHeaders={authHeaders}
                requestsById={requestsById}
                onOpenPanorama={(file, mode) => openPanorama(file, 'studies', mode)}
                onCountChange={(count) =>
                  setOverviewCounts((prev) =>
                    prev.filesCount === count ? prev : { ...prev, filesCount: count }
                  )
                }
              />
            )}

            {effectiveTab === 'communications' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
              >
                {commsLoading ? (
                  <div className="space-y-2" aria-busy="true" aria-label={t('notifications.loading')}>
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                ) : communicationsError ? (
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={communicationsError}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        <span>⚠️</span>
                        <span>{t('patientRecord.communicationLoadFailed')}</span>
                      </div>
                      <p className="mt-2 text-rose-100/90">{communicationsError}</p>
                    </motion.div>
                  </AnimatePresence>
                ) : communications.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('patientRecord.noCommunications')}</p>
                ) : (
                  <div className="space-y-2">
                    {communications.map((comm) => (
                      <div key={comm.id} className="rounded-2xl border border-slate-800 bg-slate-950/50 p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-200">
                            {COMMUNICATION_TYPE_AR[comm.type] ?? communicationTypeAr(comm.type)}
                          </span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusPill(comm.status)}`}>
                            {COMMUNICATION_STATUS_AR[comm.status] ?? comm.status}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                          <span>{COMMUNICATION_CHANNEL_AR[comm.channel] ?? comm.channel}</span>
                          {comm.sent_at ? ` • ${t('patientRecord.sent')}: ${formatDateTimeAr(comm.sent_at)}` : ''}
                          {comm.attempt_count > 0 ? ` • ${t('patientRecord.attempts')}: ${comm.attempt_count}` : ''}
                        </div>
                        {comm.last_error && <div className="mt-1 text-xs text-red-400">{t('patientRecord.error')} {comm.last_error}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </div>
        </>
      )}

      {transferMsg && (
        <div
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200"
          role="status"
        >
          {transferMsg}
        </div>
      )}

      {showTransfer && patient && clinicId && !clinicLoading && (
        <TransferDialog
          clinicId={clinicId}
          authHeaders={authHeaders}
          target={{ patientId: patient.id, patientName: patient.name }}
          onClose={() => setShowTransfer(false)}
          onDone={(r) => setTransferMsg(r.ok ? r.message : null)}
        />
      )}
       {showReverseTransfer && patient && clinicId && !clinicLoading && imagingEnabled && (
         <ReverseTransferDialog
           clinicId={clinicId}
           sourcePatientId={patient.id}
           patientName={patient.name}
           patientPhone={patient.phone ?? null}
           authHeaders={authHeaders}
           onClose={() => setShowReverseTransfer(false)}
           onDone={setTransferMsg}
         />
       )}
{showEditModal && patient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-3xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-white">{t('patientRecord.editPatient')}</h2>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="rounded-full border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
              >
                {t('patientRecord.close')}
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="sm:col-span-2 text-sm text-slate-300">
                {t('patientRecord.name')}
                <input
                  value={editForm.name}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
              <label className="text-sm text-slate-300">
                {t('patientRecord.phone')}
                <input
                  value={editForm.phone}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, phone: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
              <label className="text-sm text-slate-300">
                {t('profilePage.email')}
                <input
                  value={editForm.email}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, email: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
              <label className="text-sm text-slate-300">
                {t('patientRecord.birthDate')}
                <input
                  type="date"
                  value={editForm.date_of_birth}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, date_of_birth: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
              <div className="sm:col-span-2 text-sm text-slate-300">
                <span className="mb-2 block text-sm text-slate-300">{t('patientRecord.gender')}</span>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    { value: 'male', label: t('patientRecord.male'), icon: '👨' },
                    { value: 'female', label: t('patientRecord.female'), icon: '👩' },
                    { value: 'mr', label: t('patientRecord.mr'), icon: '🧔' },
                    { value: 'mrs', label: t('patientRecord.mrs'), icon: '👩‍🦰' },
                  ].map((option) => {
                    const active = editForm.gender === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setEditForm((prev) => ({ ...prev, gender: option.value as 'male' | 'female' | 'mr' | 'mrs' }))}
                        className={`flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-right transition ${
                          active
                            ? 'border-cyan-400 bg-cyan-500/10 text-cyan-100 ring-2 ring-cyan-500/30'
                            : 'border-slate-700 bg-slate-950/70 text-slate-200 hover:border-slate-500 hover:bg-slate-800/80'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-xl">{option.icon}</span>
                          <span className="font-medium">{option.label}</span>
                        </span>
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                            active ? 'border-cyan-400 bg-cyan-500 text-slate-950' : 'border-slate-500 bg-transparent'
                          }`}
                        >
                          {active ? '✓' : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="sm:col-span-2 text-sm text-slate-300">
                {t('patientRecord.notes')}
                <textarea
                  rows={4}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, notes: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700"
              >
                {t('patientRecord.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void savePatientEdits()}
                disabled={savingPatient}
                className="rounded-xl bg-cyan-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingPatient ? t('patientRecord.saving') : t('patientRecord.saveChanges')}
              </button>
            </div>
          </div>
        </div>
      )}

      {treatmentModal && patient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            className="w-full max-w-md rounded-[28px] border border-amber-500/30 bg-slate-900/95 p-5 text-slate-100 shadow-2xl shadow-amber-950/30"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">{t('patientRecord.confirm')}</p>
                <h3 className="mt-1 text-xl font-black text-white">
                  {treatmentModal.mode === 'complete'
                    ? 'تأكيد إنهاء العلاج سريرياً'
                    : treatmentModal.mode === 'close'
                      ? 'تأكيد إغلاق ملف المريض'
                      : 'تأكيد إعادة فتح الملف'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTreatmentModal(null)}
                className="rounded-full border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
              >
                {t('patientRecord.close')}
              </button>
            </div>

            <div className="mt-4 space-y-3 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-100">
              {treatmentModal.mode === 'complete' ? (
                <>
                  <p className="font-semibold text-cyan-200">راجع الإجراءات المنفذة قبل الاعتماد السريري.</p>
                  <ul className="space-y-2 text-cyan-100/90">
                    <li>• إجراءات معلقة: {treatmentClosureSummary.pending_item_count}</li>
                    <li>• ستُسجل هوية المستخدم الذي اعتمد الإنهاء وتاريخ الاعتماد.</li>
                  </ul>
                  {treatmentClosureSummary.pending_items.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {treatmentClosureSummary.pending_items.map((item) => {
                        const itemId = String(item.id ?? item.plan_item_id ?? '');
                        const canDocumentException = item.status === 'deferred' || item.status === 'cancelled';
                        if (!canDocumentException) {
                          return (
                            <div key={itemId} className="rounded-lg border border-cyan-500/20 p-2 text-xs text-cyan-100">
                              إجراء معلّق: {itemId} — يجب إتمامه قبل الاعتماد السريري.
                            </div>
                          );
                        }
                        return (
                          <label key={itemId} className="block text-xs text-cyan-100">
                            سبب التأجيل أو الإلغاء للإجراء {itemId}
                            <textarea
                              value={treatmentExceptions[itemId] ?? ''}
                              onChange={(event) => setTreatmentExceptions((current) => ({
                                ...current,
                                [itemId]: event.target.value,
                              }))}
                              className="mt-1 min-h-16 w-full rounded-lg border border-cyan-500/30 bg-slate-950 p-2 text-sm text-white"
                              placeholder="اكتب سبباً معتمداً للإجراء المؤجل أو الملغى"
                            />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : treatmentModal.mode === 'close' ? (
                <>
                  <p className="font-semibold text-amber-200">
                    {requiresClinicalCompletion && treatmentClosureSummary.treatment_status !== 'completed'
                      ? 'لا يمكن إغلاق الملف قبل اكتمال العلاج سريرياً.'
                      : treatmentClosureSummary.pending_imaging_count > 0
                        ? `يوجد ${treatmentClosureSummary.pending_imaging_count} طلبات تصوير غير مكتملة.`
                        : treatmentClosureSummary.upcoming_appointment_count > 0
                          ? `توجد ${treatmentClosureSummary.upcoming_appointment_count} مواعيد قادمة.`
                          : treatmentClosureSummary.balance_missing
                            ? 'لا يوجد سجل رصيد موثوق؛ تلزم مراجعة مالية.'
                      : outstandingDebt > 0
                        ? 'العلاج مكتمل، لكن الملف بانتظار التسوية المالية.'
                        : requiresClinicalCompletion && treatmentClosureSummary.invoice_count === 0
                          ? 'لا توجد فاتورة أو مراجعة مالية موثقة؛ راجع الفواتير قبل الإغلاق.'
                        : 'جميع الشروط السريرية والمالية مكتملة.'}
                  </p>
                  <ul className="space-y-2 text-amber-100/90">
                    <li>• الرصيد المستحق: {outstandingDebt.toFixed(2)}</li>
                    <li>• الفواتير غير الملغاة: {treatmentClosureSummary.invoice_count}</li>
                    <li>• المواعيد القادمة: {upcomingAppointmentsCount}</li>
                  </ul>
                </>
              ) : (
                <p className="font-medium text-emerald-100">{t('patientRecord.createNewTreatment')}</p>
              )}
            </div>

            {treatmentError && (
              <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
                {treatmentError}
              </p>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setTreatmentError(null);
                  setTreatmentModal(null);
                }}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700"
              >
                {t('patientRecord.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void confirmTreatmentAction()}
                disabled={treatmentModal.blocked}
                className={`rounded-xl px-4 py-2 text-sm font-bold text-slate-950 ${
                  treatmentModal.mode === 'reopen'
                    ? 'bg-emerald-400 hover:bg-emerald-300'
                    : treatmentModal.mode === 'complete'
                      ? 'bg-cyan-400 hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50'
                      : 'bg-amber-400 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50'
                }`}
              >
                {treatmentModal.mode === 'complete'
                  ? 'اعتماد إنهاء العلاج'
                  : treatmentModal.mode === 'close'
                    ? 'تأكيد إغلاق الملف'
                    : 'تأكيد إعادة الفتح'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
