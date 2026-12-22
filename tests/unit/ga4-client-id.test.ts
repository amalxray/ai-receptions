import { describe, expect, it } from 'vitest';
import { getGa4ClientIdFromRequest } from '@/lib/analytics/ga4ClientId';

describe('GA4 Measurement Protocol client ID extraction', () => {
  it('extracts only the pseudonymous client ID from the GA cookie', () => {
    const request = new Request('https://dentairec.com/api/payments/checkout', {
      headers: { cookie: '_ga=GA1.1.123456789.987654321; theme=dark' },
    });

    expect(getGa4ClientIdFromRequest(request)).toBe('123456789.987654321');
  });

  it('does not accept personal or malformed cookie values as a client ID', () => {
    const request = new Request('https://dentairec.com/api/payments/checkout', {
      headers: { cookie: '_ga=user@example.com' },
    });

    expect(getGa4ClientIdFromRequest(request)).toBeNull();
  });

  it('returns null when the GA cookie is absent', () => {
    const request = new Request('https://dentairec.com/api/payments/checkout');
    expect(getGa4ClientIdFromRequest(request)).toBeNull();
  });
});
