import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PatientTreatmentPlansPanel from '@/components/dashboard/patients/PatientTreatmentPlansPanel';

describe('patient treatment plan panel', () => {
  it('keeps the first-procedure action enabled for a new empty draft', () => {
    const markup = renderToStaticMarkup(createElement(PatientTreatmentPlansPanel, {
      clinicId: 'clinic-test',
      patientId: 'patient-test',
      authHeaders: async () => ({}),
    }));
    const buttonTextIndex = markup.indexOf('إضافة إجراء</button>');
    expect(buttonTextIndex).toBeGreaterThan(-1);
    const buttonStart = markup.lastIndexOf('<button', buttonTextIndex);
    expect(markup.slice(buttonStart, buttonTextIndex)).not.toContain('disabled=""');
  });
});
