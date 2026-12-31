import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getPatientBalanceBadge } from '../../lib/utils/patientBalanceBadge';

describe('patient treatment completion and file closure', () => {
  it('uses the derived patient_balances view for file closure', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/treatment-close/route.ts'), 'utf8');
    expect(route).toContain(".from('patient_balances')");
    expect(route).toContain('patientFileClosureBlocker({');
    expect(route).toContain('outstandingBalance: billing.outstanding');
  });

  it('requires authorized clinical approval and a completed plan before treatment completion', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/treatment-close/route.ts'), 'utf8');
    expect(route).toContain("authorizeTreatmentSessionAction(request, clinicId, 'approve_clinical_sessions')");
    expect(route).toContain('TREATMENT_NOT_COMPLETE');
  });

  it('blocks direct writes of treatment lifecycle metadata through the patient API', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/route.ts'), 'utf8');
    expect(route).toContain('PATIENT_TREATMENT_LIFECYCLE_USE_CLOSE_API');
    expect(route).toContain("'treatment_closure'");
    expect(route).toContain("'file_closure'");
  });

  it('shows clinical completion and financial file closure as separate actions', () => {
    const page = readFileSync(resolve(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'), 'utf8');
    expect(page).toContain('إنهاء العلاج سريرياً');
    expect(page).toContain('إغلاق ملف المريض');
    expect(page).toContain('العلاج مكتمل');
  });

  it('does not present a missing balance as settled and refreshes the close-modal dependencies', () => {
    const page = readFileSync(resolve(process.cwd(), 'app/(dashboard)/dashboard/[clinicSlug]/patients/[patientId]/page.tsx'), 'utf8');
    expect(page).toContain('getPatientBalanceBadge(');
    expect(getPatientBalanceBadge('open', false, 0).label).toBe('الحساب مسوّى');
    expect(getPatientBalanceBadge('open', false, 32.5).label).toContain('حساب مديون');
    expect(getPatientBalanceBadge('open', true, 0).label).toContain('الرصيد غير متاح');
    expect(getPatientBalanceBadge('open', true, 0).label).not.toContain('مسوّى');
    expect(getPatientBalanceBadge('closed', true, 0).label).toBe('الملف مغلق');

    const modalCallback = page.slice(page.indexOf('const openTreatmentModal'), page.indexOf('const confirmTreatmentAction'));
    const dependencies = modalCallback.slice(modalCallback.lastIndexOf('['), modalCallback.lastIndexOf(']') + 1);
    expect(dependencies).toContain('treatmentClosureSummary.balance_missing');
    expect(dependencies).toContain('treatmentClosureSummary.invoice_count');
    expect(dependencies).toContain('requiresClinicalCompletion');
    expect(dependencies).toContain('outstandingDebt');
  });

  it('guards lifecycle writes against stale metadata and repeated close requests', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/treatment-close/route.ts'), 'utf8');
    expect(route).toContain(".eq('metadata', JSON.stringify(expectedMetadata))");
    expect(route).toContain(".is('metadata', null)");
    expect(route).toContain(".eq('clinic_id', clinicId)");
    expect(route).toContain(".eq('id', patientId)");
    expect(route).toContain('PATIENT_FILE_ALREADY_CLOSED');
  });

  it('keeps reopen authorization separate and records reopen actor metadata', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/treatment-close/route.ts'), 'utf8');
    expect(route).toContain("action === 'close_file'");
    expect(route).toContain("permissionDenied(request, clinicId, 'manage_invoices')");
    expect(route).toContain("permissionDenied(request, clinicId, 'manage_payments')");
    expect(route).toContain('reopened_by');
  });

  it('requires an invoice review before closing a patient with no invoice rows', () => {
    const policy = readFileSync(resolve(process.cwd(), 'lib/services/patientLifecyclePolicy.ts'), 'utf8');
    expect(policy).toContain('NO_INVOICE_REVIEW_REQUIRED');
    expect(policy).toContain('invoiceCount === 0');
  });

  it('fails closed when patient_balances has no matching patient row', () => {
    const route = readFileSync(resolve(process.cwd(), 'app/api/patients/[patientId]/treatment-close/route.ts'), 'utf8');
    expect(route).toContain('balanceMissing: !balanceResult.data');
    expect(route).toContain('PATIENT_BALANCE_REVIEW_REQUIRED');
  });
});
