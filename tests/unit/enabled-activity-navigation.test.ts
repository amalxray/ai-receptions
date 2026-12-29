import { describe, expect, it } from 'vitest';
import { addEnabledActivityWorkflows } from '../../lib/services/activityNavigation';

const base = [
  { module: 'overview', label: 'Overview' },
  { module: 'appointments', label: 'Appointments' },
  { module: 'patients', label: 'Patients' },
];
const workflows = {
  imaging_center: [
    { module: 'imaging', label: 'Imaging' },
    { module: 'imaging-requests', label: 'Requests' },
    { module: 'referring-clinics', label: 'Referring clinics' },
  ],
  dental_lab: [
    { module: 'referring-clinics', label: 'Referring clinics' },
    { module: 'lab', label: 'Lab' },
  ],
};

describe('enabled activity navigation', () => {
  it('shows both work areas for a combined clinic and imaging center', () => {
    const modules = addEnabledActivityWorkflows(base, ['clinic', 'imaging_center'], workflows);
    expect(modules.map((item) => item.module)).toEqual([
      'overview', 'imaging', 'imaging-requests', 'referring-clinics', 'appointments', 'patients',
    ]);
  });

  it('does not show a disabled imaging unit', () => {
    expect(addEnabledActivityWorkflows(base, ['clinic'], workflows).map((item) => item.module))
      .toEqual(['overview', 'appointments', 'patients']);
  });

  it('does not duplicate modules already present for the primary activity', () => {
    const primaryImaging = [
      { module: 'overview', label: 'Overview' },
      { module: 'imaging', label: 'Imaging' },
      { module: 'imaging-requests', label: 'Requests' },
    ];
    const modules = addEnabledActivityWorkflows(primaryImaging, ['imaging_center', 'dental_lab'], workflows);
    expect(modules.filter((item) => item.module === 'imaging')).toHaveLength(1);
    expect(modules.map((item) => item.module)).toContain('lab');
  });
});
