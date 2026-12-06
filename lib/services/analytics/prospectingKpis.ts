import { supabaseAdmin } from '@/lib/supabase/admin';
import { type KPI, type Period, withComparison } from './types';

type EmailRow = { prospect_id: string; status: string | null };
type ProspectRow = { status: string | null };

export type ProspectingKpis = {
  sent: KPI;
  delivered: KPI;
  opened: KPI;
  clicked: KPI;
  bounced: KPI;
  replyRate: KPI;
};

type ProspectingRaw = {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  replyRate: number | null;
};

const SENT_STATUSES = new Set(['sent', 'delivered', 'opened', 'clicked']);
const REPLIED_STATUSES = new Set(['replied', 'meeting', 'converted']);

function roundPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

export function calculateReplyRate(sentProspects: number, repliedProspects: number): number | null {
  return sentProspects > 0 ? roundPercent((repliedProspects / sentProspects) * 100) : null;
}

export function buildProspectingKpis(current: ProspectingRaw, previous: ProspectingRaw): ProspectingKpis {
  const count = (key: string, label: string, value: number, previousValue: number): KPI =>
    withComparison({ key, label, value, unit: 'count', source: 'prospecting' }, previousValue);

  return {
    sent: count('emails_sent', 'Emails sent', current.sent, previous.sent),
    delivered: count('emails_delivered', 'Emails delivered', current.delivered, previous.delivered),
    opened: count('emails_opened', 'Emails opened', current.opened, previous.opened),
    clicked: count('emails_clicked', 'Emails clicked', current.clicked, previous.clicked),
    bounced: count('emails_bounced', 'Emails bounced', current.bounced, previous.bounced),
    replyRate: withComparison(
      { key: 'prospect_reply_rate', label: 'Prospect reply rate', value: current.replyRate, unit: 'percent', source: 'prospecting' },
      previous.replyRate,
    ),
  };
}

async function loadProspectingRaw(period: Period): Promise<ProspectingRaw> {
  const [emails, prospects] = await Promise.all([
    supabaseAdmin
      .from('prospect_emails')
      .select('prospect_id, status')
      .gte('created_at', period.from)
      .lte('created_at', period.to),
    supabaseAdmin
      .from('prospects')
      .select('status')
      .gte('updated_at', period.from)
      .lte('updated_at', period.to),
  ]);

  if (emails.error) throw new Error(`prospect emails: ${emails.error.message}`);
  if (prospects.error) throw new Error(`prospects: ${prospects.error.message}`);

  const emailRows = (emails.data ?? []) as EmailRow[];
  const prospectRows = (prospects.data ?? []) as ProspectRow[];
  const sentProspectIds = new Set(emailRows.filter((row) => SENT_STATUSES.has(row.status ?? '')).map((row) => row.prospect_id));
  const repliedProspects = prospectRows.filter((row) => REPLIED_STATUSES.has(row.status ?? '')).length;

  return {
    sent: emailRows.filter((row) => SENT_STATUSES.has(row.status ?? '')).length,
    delivered: emailRows.filter((row) => ['delivered', 'opened', 'clicked'].includes(row.status ?? '')).length,
    opened: emailRows.filter((row) => ['opened', 'clicked'].includes(row.status ?? '')).length,
    clicked: emailRows.filter((row) => row.status === 'clicked').length,
    bounced: emailRows.filter((row) => row.status === 'bounced').length,
    replyRate: calculateReplyRate(sentProspectIds.size, repliedProspects),
  };
}

export async function getProspectingKpis(period: Period, previousPeriod: Period): Promise<ProspectingKpis> {
  const [current, previous] = await Promise.all([loadProspectingRaw(period), loadProspectingRaw(previousPeriod)]);
  return buildProspectingKpis(current, previous);
}
