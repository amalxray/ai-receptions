import { describe, expect, it } from 'vitest';
import {
  evaluateProspectQuality,
  findDuplicateProspectIds,
  type ProspectQualityRow,
} from '@/lib/services/prospecting/prospectQuality';

function row(overrides: Partial<ProspectQualityRow> = {}): ProspectQualityRow {
  return {
    id: 'prospect-1',
    clinic_name: 'عيادة الأسنان',
    phone: '0592626644',
    email: 'clinic@example.com',
    website: 'https://clinic.example.com',
    city: 'نابلس',
    country: 'PS',
    metadata: {},
    ...overrides,
  };
}

describe('prospect quality', () => {
  it('reports complete and syntactically valid dental data separately', () => {
    const quality = evaluateProspectQuality(row(), new Set());

    expect(quality).toMatchObject({
      completenessScore: 100,
      validityStatus: 'valid',
      duplicateStatus: 'unique',
      activityStatus: 'dental',
      invalidFields: [],
      priorityStatus: 'high',
    });
  });

  it('does not turn missing optional fields into validity failures', () => {
    const quality = evaluateProspectQuality(row({ website: null }), new Set());

    expect(quality.completenessScore).toBe(85);
    expect(quality.validityStatus).toBe('partial');
    expect(quality.priorityStatus).toBe('medium');
    expect(quality.invalidFields).toEqual([]);
  });

  it('flags malformed contact fields and unknown activity for review', () => {
    const quality = evaluateProspectQuality(row({
      clinic_name: 'Clinic A',
      phone: '+263) 100',
      email: 'not-an-email',
      website: 'not-a-url',
      metadata: {},
    }), new Set());

    expect(quality.validityStatus).toBe('needs_review');
    expect(quality.invalidFields).toEqual(['phone', 'email', 'website', 'activity']);
    expect(quality.priorityStatus).toBe('low');
  });

  it('marks duplicate phone, email, or website records without merging them', () => {
    const rows = [
      row({ id: 'p1', phone: '0592626644', email: 'clinic@example.com', website: 'https://clinic.example.com' }),
      row({ id: 'p2', phone: '970592626644', email: 'CLINIC@example.com', website: 'https://www.clinic.example.com/' }),
    ];
    const duplicateIds = new Set(findDuplicateProspectIds(rows));

    expect(Array.from(duplicateIds)).toEqual(['p1', 'p2']);
    expect(evaluateProspectQuality(rows[0], duplicateIds).duplicateStatus).toBe('duplicate_suspect');
    expect(evaluateProspectQuality(rows[0], duplicateIds).priorityStatus).toBe('low');
  });

  it('keeps Palestinian +972 and +970 numbers high priority when normalized', () => {
    const plus972 = evaluateProspectQuality(row({ phone: '+972 599 123 456' }), new Set());
    const plus970 = evaluateProspectQuality(row({ phone: '+970 599 123 456' }), new Set());

    expect(plus972.invalidFields).not.toContain('phone');
    expect(plus970.invalidFields).not.toContain('phone');
    expect(plus972.priorityStatus).toBe('high');
    expect(plus970.priorityStatus).toBe('high');
  });

  it('does not mark near-matching contact values as duplicates', () => {
    const rows = [
      row({ id: 'p1', phone: '0599123456', email: 'clinic@example.com', website: 'https://clinic.example.com/a' }),
      row({ id: 'p2', phone: '0599123457', email: 'clinic+other@example.com', website: 'https://clinic.example.com/b' }),
    ];

    expect(findDuplicateProspectIds(rows)).toEqual([]);
  });
});
