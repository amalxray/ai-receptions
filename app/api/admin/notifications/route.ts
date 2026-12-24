import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { logEvent } from '@/lib/server/logging';

const announceSchema = z.object({
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(2000),
  /** Optional clinic ids; when omitted, every active clinic receives it. */
  clinic_ids: z.array(z.string().uuid()).optional(),
});

const markReadSchema = z.object({
  id: z.string().uuid(),
}).strict();

function requireOwner(req: Request) {
  return requirePlatformAdmin(req).then((gate) => {
    if (!gate.ok) return { ok: false as const, status: gate.status };
    if (gate.admin.role !== 'owner') return { ok: false as const, status: 403 };
    return { ok: true as const, admin: gate.admin };
  });
}

/** GET /api/admin/notifications — unread in-app notifications for the owner. */
export async function GET(req: Request) {
  const gate = await requireOwner(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const { data, error } = await supabaseAdmin
    .from('platform_notifications')
    .select('id, type, title, message, link, created_at')
    .eq('user_id', gate.admin.user_id)
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    logEvent('platform_notifications_list_failed', { error: error.message }, 'error');
    return NextResponse.json({ error: 'NOTIFICATIONS_LIST_FAILED' }, { status: 500 });
  }
  return NextResponse.json({ data: data ?? [] });
}

/** PATCH /api/admin/notifications — mark one of the owner's notifications read. */
export async function PATCH(req: Request) {
  const gate = await requireOwner(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'INVALID_NOTIFICATION_ID' }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from('platform_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', parsed.data.id)
    .eq('user_id', gate.admin.user_id)
    .is('read_at', null)
    .select('id')
    .maybeSingle();

  if (error) {
    logEvent('platform_notification_mark_read_failed', { error: error.message }, 'error');
    return NextResponse.json({ error: 'NOTIFICATION_UPDATE_FAILED' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'NOTIFICATION_NOT_FOUND' }, { status: 404 });
  return NextResponse.json({ data });
}

/** POST /api/admin/notifications — platform announcement to clinics. */
export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const body = await req.json().catch(() => null);
  const parsed = announceSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });

  let targets: string[] = [];
  if (parsed.data.clinic_ids && parsed.data.clinic_ids.length > 0) {
    targets = parsed.data.clinic_ids;
  } else {
    const { data: clinics } = await supabaseAdmin
      .from('clinics')
      .select('id')
      .is('deleted_at', null)
      .limit(500);
    targets = (clinics ?? []).map((c) => c.id);
  }

  const rows = targets.map((clinic_id) => ({
    clinic_id,
    channel: 'inapp',
    type: 'platform_announcement',
    payload: { title: parsed.data.title, body: parsed.data.body },
    sent_at: new Date().toISOString(),
  }));

  let error: { message: string } | null = null;
  if (rows.length > 0) {
    const res = await supabaseAdmin.from('notifications').insert(rows);
    error = res.error;
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  logEvent('admin_announcement_sent', { targets: targets.length });
  return NextResponse.json({ data: { sent_to: targets.length } }, { status: 201 });
}