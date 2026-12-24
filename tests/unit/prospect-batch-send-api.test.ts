import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  sendProspectEmail: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/services/prospecting/prospectEmail', () => ({
  ProspectEmailError: class ProspectEmailError extends Error {
    status: number;
    code?: string;
    constructor(status: number, message: string, code?: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  sendProspectEmail: mocks.sendProspectEmail,
}));

import { maxDuration, POST } from '@/app/api/admin/prospects/batch-send/route';
import { ProspectEmailError } from '@/lib/services/prospecting/prospectEmail';

describe('prospect batch-send API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: true });
    mocks.sendProspectEmail.mockResolvedValue({});
  });

  it('uses the 120-second route duration and allows only new or contacted prospects', async () => {
    const id = 'a4e328d6-0d21-4756-b369-8dc86bb85ef7';
    const response = await POST(new Request('http://localhost/api/admin/prospects/batch-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [id] }),
    }));

    expect(maxDuration).toBe(120);
    expect(response.status).toBe(200);
    expect(mocks.sendProspectEmail).toHaveBeenCalledWith(
      id,
      { generateDraft: true },
      { type: 'initial', allowedStatuses: ['new', 'contacted'] },
    );
  });

  it('returns the shared needs-enrichment code for blocked batch entries', async () => {
    const id = 'a4e328d6-0d21-4756-b369-8dc86bb85ef7';
    mocks.sendProspectEmail.mockRejectedValueOnce(new ProspectEmailError(
      409,
      'هذه العيادة بحاجة إلى إثراء بياناتها قبل التواصل. أضف وسيلة تواصل أولاً.',
      'NEEDS_ENRICHMENT',
    ));

    const response = await POST(new Request('http://localhost/api/admin/prospects/batch-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [id] }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      failed: 1,
      results: [{
        id,
        ok: false,
        error: 'هذه العيادة بحاجة إلى إثراء بياناتها قبل التواصل. أضف وسيلة تواصل أولاً.',
        code: 'NEEDS_ENRICHMENT',
      }],
    });
  });
});
