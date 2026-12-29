import { describe, expect, it } from 'vitest';
import { resolveEnabledActivities, validateEnabledActivities } from '../../lib/services/activityTypes';
import { filesTabKey, isImagingFile, patientFileTabs } from '../../lib/services/imagingPatientFile';

describe('enabled clinic activities', () => {
  it('backfills legacy records to their primary activity only', () => {
    expect(resolveEnabledActivities(null, 'imaging_center')).toEqual(['imaging_center']);
    expect(resolveEnabledActivities([], 'dental_lab')).toEqual(['dental_lab']);
  });

  it('keeps valid multi-activity selections when they include the primary activity', () => {
    const selection = ['clinic', 'imaging_center'];
    expect(resolveEnabledActivities(selection, 'clinic')).toEqual(selection);
    expect(validateEnabledActivities(selection, 'clinic')).toBe(true);
  });

  it('rejects empty, duplicate, unknown, or primary-mismatched selections', () => {
    expect(validateEnabledActivities([], 'clinic')).toBe(false);
    expect(validateEnabledActivities(['clinic', 'clinic'], 'clinic')).toBe(false);
    expect(validateEnabledActivities(['clinic', 'other'], 'clinic')).toBe(false);
    expect(validateEnabledActivities(['imaging_center'], 'clinic')).toBe(false);
  });

  it('renders combined patient files with both clinical and imaging tabs', () => {
    const keys = patientFileTabs(['clinic', 'imaging_center']).map((tab) => tab.key);
    expect(keys).toContain('sessions');
    expect(keys).toContain('prescriptions');
    expect(keys).toContain('requests');
    expect(keys).toContain('studies');
    expect(filesTabKey(['clinic', 'imaging_center'])).toBe('files');
    expect(isImagingFile(['clinic', 'imaging_center'])).toBe(false);
  });
});
