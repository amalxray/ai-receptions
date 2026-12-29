import type { ActivityType } from '@/lib/services/activityTypes';

export type PatientFileClosureState = {
  enabledActivities: readonly ActivityType[];
  treatmentCompleted: boolean;
  balanceMissing: boolean;
  outstandingBalance: number;
  invoiceCount: number;
  pendingImagingCount: number;
  upcomingAppointmentCount: number;
};

export function requiresClinicalTreatmentCompletion(enabledActivities: readonly ActivityType[]): boolean {
  return enabledActivities.includes('clinic');
}

/** Returns the specific blocker while enforcing only enabled clinical units. */
export function patientFileClosureBlocker(state: PatientFileClosureState): string | null {
  if (state.balanceMissing) return 'PATIENT_BALANCE_REVIEW_REQUIRED';
  if (state.outstandingBalance > 0) return `OUTSTANDING_BALANCE:${state.outstandingBalance.toFixed(2)}`;

  if (requiresClinicalTreatmentCompletion(state.enabledActivities)) {
    if (!state.treatmentCompleted) return 'TREATMENT_NOT_COMPLETE';
    if (state.invoiceCount === 0) return 'NO_INVOICE_REVIEW_REQUIRED';
  }
  if (state.enabledActivities.includes('imaging_center')) {
    if (state.pendingImagingCount > 0) return `IMAGING_REQUESTS_INCOMPLETE:${state.pendingImagingCount}`;
    if (state.upcomingAppointmentCount > 0) return `UPCOMING_APPOINTMENTS:${state.upcomingAppointmentCount}`;
  }
  return null;
}
