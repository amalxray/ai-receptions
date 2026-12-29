import { describe, expect, it } from 'vitest';
import { patientFileClosureBlocker, requiresClinicalTreatmentCompletion } from '../../lib/services/patientLifecyclePolicy';

const neutral = {
  treatmentCompleted: false,
  balanceMissing: false,
  outstandingBalance: 0,
  invoiceCount: 0,
  pendingImagingCount: 0,
  upcomingAppointmentCount: 0,
};

describe('file closure follows enabled units', () => {
  it('does not require clinical treatment completion for an independent imaging center', () => {
    expect(requiresClinicalTreatmentCompletion(['imaging_center'])).toBe(false);
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['imaging_center'],
      pendingImagingCount: 0,
      upcomingAppointmentCount: 0,
    })).toBeNull();
  });

  it('requires clinical treatment completion when clinic is enabled, including combined activities', () => {
    expect(requiresClinicalTreatmentCompletion(['clinic'])).toBe(true);
    expect(requiresClinicalTreatmentCompletion(['clinic', 'imaging_center'])).toBe(true);
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['clinic', 'imaging_center'],
      pendingImagingCount: 0,
      upcomingAppointmentCount: 0,
    })).toBe('TREATMENT_NOT_COMPLETE');
  });

  it('allows imaging-only closure without a dental treatment plan or invoice', () => {
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['imaging_center'],
    })).toBeNull();
  });

  it('keeps clinical completion and financial review for a treatment clinic', () => {
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['clinic'],
    })).toBe('TREATMENT_NOT_COMPLETE');
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['clinic'],
      treatmentCompleted: true,
      invoiceCount: 1,
      outstandingBalance: 5,
    })).toBe('OUTSTANDING_BALANCE:5.00');
  });

  it('does not infer an enabled imaging unit from a request when only clinic is enabled', () => {
    expect(patientFileClosureBlocker({
      ...neutral,
      enabledActivities: ['clinic'],
      treatmentCompleted: true,
      invoiceCount: 1,
      pendingImagingCount: 1,
      upcomingAppointmentCount: 1,
    })).toBeNull();
  });

  it('requires both enabled units while allowing completed imaging requests', () => {
    const combined = {
      ...neutral,
      enabledActivities: ['clinic', 'imaging_center'] as const,
      treatmentCompleted: true,
      invoiceCount: 1,
    };
    expect(patientFileClosureBlocker(combined)).toBeNull();
    expect(patientFileClosureBlocker({ ...combined, pendingImagingCount: 1 }))
      .toBe('IMAGING_REQUESTS_INCOMPLETE:1');
    expect(patientFileClosureBlocker({ ...combined, upcomingAppointmentCount: 1 }))
      .toBe('UPCOMING_APPOINTMENTS:1');
  });
});
