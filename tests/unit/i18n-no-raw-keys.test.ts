import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const projectRoot = process.cwd();
const profileSource = readFileSync(
  resolve(projectRoot, 'components/dashboard/patients/SmartPatientProfile.tsx'),
  'utf8'
);
const arabicMessages = JSON.parse(
  readFileSync(resolve(projectRoot, 'messages/dashboard/ar.json'), 'utf8')
) as Record<string, any>;
const englishMessages = JSON.parse(
  readFileSync(resolve(projectRoot, 'messages/dashboard/en.json'), 'utf8')
) as Record<string, any>;

function getMessage(messages: Record<string, any>, path: string): unknown {
  return path.split('.').reduce<unknown>((value, part) => {
    if (!value || typeof value !== 'object') return undefined;
    return (value as Record<string, unknown>)[part];
  }, messages);
}

describe('dashboard translation key coverage', () => {
  it('has Arabic messages for every literal patientRecord key used by SmartPatientProfile', () => {
    const keys: string[] = [];
    profileSource.replace(/t\(['"](patientRecord\.[^'"]+)['"]/g, (match, key: string) => {
      keys.push(key);
      return match;
    });

    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(getMessage(arabicMessages, key), `Missing Arabic message: ${key}`).toBeDefined();
      expect(getMessage(englishMessages, key), `Missing English message: ${key}`).toBeDefined();
    }
  });

  it('does not request the obsolete smartPatient namespace', () => {
    expect(profileSource).not.toMatch(/t\(['"]smartPatient\./);
  });

  it('defines the confirmed appointment label in both locales', () => {
    expect(getMessage(arabicMessages, 'appointmentsPage.confirmed')).toBe('مؤكد');
    expect(getMessage(englishMessages, 'appointmentsPage.confirmed')).toBe('Confirmed');
  });
});
