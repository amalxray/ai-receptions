import webpush from 'web-push';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';

export type WebPushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  icon?: string;
  badge?: string;
};

export type StoredPushSubscription = {
  id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

function configureWebPush() {
  const subject = process.env.VAPID_SUBJECT;
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!subject || !publicKey || !privateKey) throw new Error('Web Push VAPID configuration is missing');
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export async function sendPushToSubscription(subscription: StoredPushSubscription, payload: WebPushPayload): Promise<void> {
  configureWebPush();
  try {
    await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload));
    await supabaseAdmin.from('push_subscriptions').update({ last_used_at: new Date().toISOString(), is_active: true }).eq('endpoint', subscription.endpoint);
  } catch (error: any) {
    const statusCode = error?.statusCode;
    if (statusCode === 404 || statusCode === 410) {
      await supabaseAdmin.from('push_subscriptions').update({ is_active: false }).eq('endpoint', subscription.endpoint);
    }
    throw error;
  }
}

export async function sendReminderToPatient(patientId: string, appointment: { id: string; clinic_id: string; scheduled_at?: string | null; service?: string | null }): Promise<{ sent: number; expired: number }> {
  const { data: subscriptions, error } = await supabaseAdmin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('clinic_id', appointment.clinic_id)
    .eq('patient_id', patientId)
    .eq('is_active', true);
  if (error) throw error;
  if (!subscriptions?.length) return { sent: 0, expired: 0 };

  const date = appointment.scheduled_at ? new Date(appointment.scheduled_at).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' }) : 'قريباً';
  const payload: WebPushPayload = {
    title: 'تذكير بالموعد',
    body: `لديك موعد${appointment.service ? ` (${appointment.service})` : ''} بتاريخ ${date}.`,
    url: '/portal',
    tag: `appointment-reminder-${appointment.id}`,
  };
  let sent = 0;
  let expired = 0;
  for (const subscription of subscriptions) {
    try {
      await sendPushToSubscription(subscription, payload);
      sent += 1;
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) expired += 1;
      else logEvent('web_push_send_failed', { patient_id: patientId, appointment_id: appointment.id, error: error instanceof Error ? error.message : String(error) }, 'warn');
    }
  }
  return { sent, expired };
}
