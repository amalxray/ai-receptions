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
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  sendProspectEmail: mocks.sendProspectEmail,
}));

import { maxDuration, POST } from '@/app/api/admin/prospects/batch-send/route';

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
});
