import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  authorized: true,
  articles: [] as Array<Record<string, unknown>>,
  schedules: [] as Array<Record<string, unknown>>,
  nextId: 1,
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: vi.fn(async () => state.authorized
    ? { ok: true, admin: { id: 'admin', user_id: 'owner', email: 'owner@example.test', role: 'owner' } }
    : { ok: false, status: 403 }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let inserted: Record<string, unknown> | null = null;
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
      query.in = (column: string, value: unknown[]) => {
        filters[column] = value;
        return query;
      };
      query.insert = (value: Record<string, unknown>) => {
        inserted = value;
        return query;
      };
      query.update = (value: Record<string, unknown>) => {
        update = value;
        return query;
      };
      query.maybeSingle = async () => {
        if (table === 'platform_articles') {
          const article = state.articles.find((row) => row.slug === filters.slug) ?? null;
          return { data: article, error: null };
        }
        const schedule = state.schedules.find((row) =>
          Object.entries(filters).every(([key, value]) =>
            Array.isArray(value) ? value.includes(row[key]) : row[key] === value,
          ),
        );
        if (schedule && update) Object.assign(schedule, update);
        return { data: schedule ? { ...schedule } : null, error: null };
      };
      query.single = async () => {
        const schedule = {
          id: `11111111-1111-4111-8111-${String(state.nextId++).padStart(12, '0')}`,
          status: 'pending',
          locked_at: null,
          ...inserted,
        };
        state.schedules.push(schedule);
        return { data: schedule, error: null };
      };
      return query;
    },
  },
}));

import { DELETE, PATCH } from '@/app/api/admin/articles/schedules/[id]/route';
import { POST } from '@/app/api/admin/articles/schedules/route';

const scheduleInput = {
  topic: 'تقويم الأسنان للبالغين',
  category: 'علاجات الأسنان',
  slug: 'adult-braces-treatment-options',
  scheduled_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  keywords: ['تقويم الأسنان', 'تقويم للبالغين'],
  target_audience: 'المرضى البالغون',
};

function request(path: string, method: string, body?: unknown) {
  return new Request(`https://app.test${path}`, {
    method,
    ...(body ? {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    } : {}),
  });
}

describe('article generation schedules API', () => {
  beforeEach(() => {
    state.authorized = true;
    state.articles = [];
    state.schedules = [];
    state.nextId = 1;
  });

  it('creates a future schedule for a platform article', async () => {
    const response = await POST(request('/api/admin/articles/schedules', 'POST', scheduleInput));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        id: '11111111-1111-4111-8111-000000000001',
        status: 'pending',
        slug: scheduleInput.slug,
        category: scheduleInput.category,
      },
    });
    expect(state.schedules[0]).toMatchObject({
      topic: scheduleInput.topic,
      keywords: scheduleInput.keywords,
      target_audience: scheduleInput.target_audience,
    });
  });

  it('enforces platform admin access and rejects past schedule times', async () => {
    state.authorized = false;
    const unauthorized = await POST(request('/api/admin/articles/schedules', 'POST', scheduleInput));
    expect(unauthorized.status).toBe(403);

    state.authorized = true;
    const past = await POST(request('/api/admin/articles/schedules', 'POST', {
      ...scheduleInput,
      scheduled_at: new Date(Date.now() - 60_000).toISOString(),
    }));
    expect(past.status).toBe(400);
    expect(state.schedules).toHaveLength(0);
  });

  it('rejects a slug already used by an article', async () => {
    state.articles.push({ id: 'existing', slug: scheduleInput.slug });

    const response = await POST(request('/api/admin/articles/schedules', 'POST', scheduleInput));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'ARTICLE_SLUG_ALREADY_EXISTS' });
  });

  it('cancels a pending, unclaimed schedule', async () => {
    const createResponse = await POST(request('/api/admin/articles/schedules', 'POST', scheduleInput));
    const { data } = await createResponse.json();
    const response = await DELETE(
      request(`/api/admin/articles/schedules/${data.id}`, 'DELETE'),
      { params: { id: data.id } },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { id: data.id, status: 'cancelled' },
    });
  });

  it('reschedules a failed schedule and returns it to pending', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    state.schedules.push({
      id,
      status: 'failed',
      locked_at: null,
      generated_article_id: null,
      scheduled_at: scheduleInput.scheduled_at,
      last_error: 'Previous attempt failed',
    });
    const scheduled_at = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();

    const response = await PATCH(
      request(`/api/admin/articles/schedules/${id}`, 'PATCH', { scheduled_at }),
      { params: { id } },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { id, status: 'pending', scheduled_at },
    });
    expect(state.schedules[0].last_error).toBeNull();
  });

  it('rejects a past reschedule time', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    state.schedules.push({
      id,
      status: 'pending',
      locked_at: null,
      generated_article_id: null,
      scheduled_at: scheduleInput.scheduled_at,
    });

    const response = await PATCH(
      request(`/api/admin/articles/schedules/${id}`, 'PATCH', {
        scheduled_at: new Date(Date.now() - 60_000).toISOString(),
      }),
      { params: { id } },
    );

    expect(response.status).toBe(400);
    expect(state.schedules[0].scheduled_at).toBe(scheduleInput.scheduled_at);
  });
});
