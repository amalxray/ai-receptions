import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  foundingCount: 0,
  foundingCountError: false,
}));

vi.mock('@/lib/config/paddle', () => ({
  PADDLE_PRICES: {
    basic: { regular: 'pri_basic_regular', founding: 'pri_basic_founding' },
    advanced: { regular: 'pri_advanced_regular', founding: 'pri_advanced_founding' },
    center: { regular: 'pri_center_regular', founding: 'pri_center_founding' },
  },
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'not', 'eq']) query[method] = () => query;
      query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({
        count: mockState.foundingCount,
        error: mockState.foundingCountError ? new Error('test database failure') : null,
      }));
      return query;
    }),
  },
}));

import { POST } from '@/app/api/paddle/checkout-eligibility/route';

describe('Paddle founding-price eligibility', () => {
  beforeEach(() => {
    mockState.foundingCount = 0;
    mockState.foundingCountError = false;
  });

  async function checkBasicPrice() {
    const response = await POST(new Request('http://localhost/api/paddle/checkout-eligibility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier: 'basic' }),
    }));
    return response.json();
  }

  it('offers the founding price for subscriber 20 and switches to regular at the limit', async () => {
    mockState.foundingCount = 19;
    expect(await checkBasicPrice()).toMatchObject({
      priceId: 'pri_basic_founding',
      mode: 'founding',
    });

    mockState.foundingCount = 20;
    expect(await checkBasicPrice()).toMatchObject({
      priceId: 'pri_basic_regular',
      mode: 'regular',
    });
  });

  it('fails closed to the regular price when the founding count cannot be read', async () => {
    mockState.foundingCountError = true;
    expect(await checkBasicPrice()).toMatchObject({
      priceId: 'pri_basic_regular',
      mode: 'regular',
    });
  });
});
