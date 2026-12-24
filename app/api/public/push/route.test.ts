import { describe, expect, it } from 'vitest';
import { POST } from './subscribe/route';
import { DELETE } from './unsubscribe/route';

describe('public push subscription routes', () => {
  it('rejects malformed subscription input', async () => {
    const response = await POST(new Request('http://localhost/api/public/push/subscribe', {
      method: 'POST',
      body: JSON.stringify({ clinic_id: 'not-a-uuid' }),
      headers: { 'content-type': 'application/json' },
    }));
    expect(response.status).toBe(400);
  });

  it('rejects malformed unsubscribe input', async () => {
    const response = await DELETE(new Request('http://localhost/api/public/push/unsubscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint: 'not-a-url' }),
      headers: { 'content-type': 'application/json' },
    }));
    expect(response.status).toBe(400);
  });
});
