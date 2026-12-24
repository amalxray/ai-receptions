import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  retrieveContext: vi.fn(),
  keywordSearchKnowledgeBase: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock('@/lib/ai/contextRetrieval', () => ({
  retrieveContext: mocks.retrieveContext,
}));

vi.mock('@/lib/services/knowledge/retrieval', () => ({
  keywordSearchKnowledgeBase: mocks.keywordSearchKnowledgeBase,
}));

import { getClinicMarketingContext } from '@/lib/services/marketing/clinicContext';

const services = [
  {
    name: 'Cleaning',
    description: 'Dental cleaning service',
    pricing_type: 'fixed',
    price: '70.00',
    price_min: null,
    price_max: null,
    price_visible_to_patients: true,
  },
  {
    name: 'Implant consultation',
    description: null,
    pricing_type: 'range',
    price: null,
    price_min: '120.50',
    price_max: 250,
    price_visible_to_patients: true,
  },
  {
    name: 'Private service',
    description: null,
    pricing_type: 'fixed',
    price: 30,
    price_min: null,
    price_max: null,
    price_visible_to_patients: false,
  },
];

class QueryBuilder {
  constructor(private readonly table: string) {}

  select() { return this; }
  eq() { return this; }
  is() { return this; }
  order() { return this; }

  maybeSingle() {
    return Promise.resolve({
      data: { name: 'Al Noor Clinic', city: 'Nablus' },
      error: null,
    });
  }

  limit() {
    return Promise.resolve({
      data: this.table === 'clinic_services' ? services : [],
      error: null,
    });
  }
}

describe('getClinicMarketingContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockImplementation((table: string) => new QueryBuilder(table));
    mocks.retrieveContext.mockResolvedValue({ chunks: [] });
    mocks.keywordSearchKnowledgeBase.mockResolvedValue([]);
  });

  it('formats visible service prices in shekels and omits hidden prices', async () => {
    const context = await getClinicMarketingContext('clinic-1', 'dental services');

    expect(context.services).toEqual([
      {
        name: 'Cleaning',
        description: 'Dental cleaning service',
        publicPricing: {
          pricingType: 'fixed',
          price: '70 ₪',
          minimum: null,
          maximum: null,
        },
      },
      {
        name: 'Implant consultation',
        description: null,
        publicPricing: {
          pricingType: 'range',
          price: null,
          minimum: '120.5 ₪',
          maximum: '250 ₪',
        },
      },
      {
        name: 'Private service',
        description: null,
      },
    ]);
  });
});
