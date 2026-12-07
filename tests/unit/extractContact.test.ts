import { describe, expect, it } from 'vitest';
import { extractDeterministic } from '@/lib/services/prospecting/extractContact';

describe('extractDeterministic', () => {
  it('extracts tel links and phone numbers in visible text', () => {
    const result = extractDeterministic(
      '<html><body><a href="tel:+970 59 123 4567">Call</a><p>Office: +970 2 555 1234</p></body></html>',
    );

    expect(result.phones).toContain('+970 59 123 4567');
    expect(result.phones).toContain('+970 2 555 1234');
  });

  it('extracts mailto links and visible email addresses', () => {
    const result = extractDeterministic(
      '<html><body><a href="mailto:info@clinic.example.com?subject=Hello">Email</a><p>team@clinic.example.com</p></body></html>',
    );

    expect(result.emails).toContain('info@clinic.example.com');
    expect(result.emails).toContain('team@clinic.example.com');
  });

  it('parses JSON-LD contact data', () => {
    const result = extractDeterministic(
      '<script type="application/ld+json">{"@type":"Dentist","telephone":"+970 59 111 2233","email":"info@clinic.example.com"}</script>',
    );

    expect(result.jsonLd).toEqual([{
      '@type': 'Dentist',
      telephone: '+970 59 111 2233',
      email: 'info@clinic.example.com',
    }]);
  });
});
