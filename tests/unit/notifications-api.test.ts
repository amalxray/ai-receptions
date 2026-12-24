import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authorized: true,
  role: 'owner',
  userId: 'owner-user',
  notifications: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: 'owner-user',
      type: 'article_pending_review',
      title: 'مقال جديد بانتظار المراجعة',
      message: 'عنوان المقال',
      link: '/admin/articles?articleId=article-1',
      read_at: null as string | null,
      created_at: '2026-12-08T10:00:00.000Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: 'other-user',
      type: 'article_pending_review',
      title: 'مقال خاص',
      message: null,
      link: '/admin/articles',
      read_at: null as string | null,
      created_at: '2026-12-08T09:00:00.000Z',
    },
  ],
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: vi.fn(async () => state.authorized
    ? {
      ok: true,
      admin: {
        id: 'admin',
        user_id: state.userId,
        email: 'owner@example.test',
        role: state.role,
      },
    }
    : { ok: false, status: 401 }),
}));

vi.mock('@/lib/server/logging', () => ({ logEvent: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let update: Record<string, unknown> | null = null;
      const query: any = {};
      query.select = () => query;
      query.order = () => query;
      query.limit = () => query;
      query.eq = (column: string, value: unknown) => {
        filters[column] = value;
        return query;
      };
      query.is = (column: string, value: unknown) => {
        filters[column] = value;
        return query;
      };
      query.update = (value: Record<string, unknown>) => {
        update = value;
        return query;
      };
      query.maybeSingle = async () => {
        const row = state.notifications.find((notification) =>
          Object.entries(filters).every(([key, value]) => notification[key as keyof typeof notification] === value),
        );
        if (row && update) Object.assign(row, update);
        return { data: row ? { id: row.id } : null, error: null };
      };
      query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        const rows = table === 'platform_notifications'
          ? state.notifications.filter((notification) =>
            Object.entries(filters).every(([key, value]) => notification[key as keyof typeof notification] === value),
          )
          : [];
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      };
      return query;
    },
  },
}));

import { GET, PATCH } from '@/app/api/admin/notifications/route';

function request(method = 'GET', body?: unknown) {
  return new Request('https://app.test/api/admin/notifications', {
    method,
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
}

describe('platform notifications API', () => {
  beforeEach(() => {
    state.authorized = true;
    state.role = 'owner';
    state.userId = 'owner-user';
    state.notifications[0].read_at = null;
    state.notifications[1].read_at = null;
  });

  it('returns only unread notifications belonging to the owner', async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: [{ id: state.notifications[0].id, user_id: 'owner-user' }],
    });
  });

  it('requires the owner role for reading and updating notifications', async () => {
    state.role = 'admin';
    const getResponse = await GET(request());
    const patchResponse = await PATCH(request('PATCH', { id: state.notifications[0].id }));

    expect(getResponse.status).toBe(403);
    expect(patchResponse.status).toBe(403);
  });

  it('marks only the owner notification as read', async () => {
    const response = await PATCH(request('PATCH', { id: state.notifications[0].id }));

    expect(response.status).toBe(200);
    expect(state.notifications[0].read_at).toBeTruthy();
    expect(state.notifications[1].read_at).toBeNull();
  });

  it('rejects invalid IDs and does not update another user notification', async () => {
    const invalid = await PATCH(request('PATCH', { id: 'not-a-uuid' }));
    const foreign = await PATCH(request('PATCH', { id: state.notifications[1].id }));

    expect(invalid.status).toBe(400);
    expect(foreign.status).toBe(404);
    expect(state.notifications[1].read_at).toBeNull();
  });
});
