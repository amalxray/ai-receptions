import { currencyExponent } from '@/lib/payments/provider';
import { supabaseAdmin } from '@/lib/supabase/admin';

const PURCHASE_SOURCES = new Set(['ask_article', 'landing_page', 'pricing_page', 'buyer_intent']);
const BUYER_INTENT_SLUGS = new Set(['after-hours-reception', 'dental-appointment-booking']);

export type VerifiedPaidTransaction = {
  provider: 'stripe' | 'lahza';
  transactionId: string;
  clinicId: string;
  planId: string;
  amountMinor: number;
  currency: string;
  clientId: string | null;
};

export async function enqueueVerifiedPurchase(transaction: VerifiedPaidTransaction): Promise<boolean> {
  const currency = transaction.currency.toLowerCase();
  if (
    !transaction.transactionId ||
    transaction.transactionId.length > 200 ||
    !transaction.clinicId ||
    !transaction.planId ||
    !Number.isSafeInteger(transaction.amountMinor) ||
    transaction.amountMinor <= 0 ||
    !/^[a-z]{3}$/.test(currency)
  ) {
    throw new Error('Invalid verified purchase details');
  }

  const value = transaction.amountMinor / 10 ** currencyExponent(currency);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('Invalid verified purchase amount');
  }

  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('settings')
    .eq('id', transaction.clinicId)
    .maybeSingle();
  if (clinicError) throw new Error(`PURCHASE_ATTRIBUTION_LOOKUP_FAILED: ${clinicError.message}`);

  const settings = clinic?.settings;
  const growthAttribution =
    settings && typeof settings === 'object' && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).growth_attribution
      : null;
  const attribution =
    growthAttribution && typeof growthAttribution === 'object' && !Array.isArray(growthAttribution)
      ? (growthAttribution as Record<string, unknown>)
      : {};
  const rawSource = typeof attribution.source === 'string' ? attribution.source : null;
  const acquisitionSource = rawSource && PURCHASE_SOURCES.has(rawSource) ? rawSource : null;
  const rawSlug = typeof attribution.utm_content === 'string' ? attribution.utm_content : null;
  const solutionSlug =
    acquisitionSource === 'buyer_intent' && rawSlug && BUYER_INTENT_SLUGS.has(rawSlug) ? rawSlug : null;
  const clientId =
    transaction.clientId && /^\d{1,20}\.\d{1,20}$/.test(transaction.clientId)
      ? transaction.clientId
      : null;

  const { error } = await supabaseAdmin.from('ga4_purchase_outbox').insert({
    provider: transaction.provider,
    transaction_id: transaction.transactionId,
    clinic_id: transaction.clinicId,
    plan_id: transaction.planId,
    value,
    currency: currency.toUpperCase(),
    client_id: clientId,
    acquisition_source: acquisitionSource,
    solution_slug: solutionSlug,
  });

  if (error?.code === '23505') return false;
  if (error) throw new Error(`PURCHASE_OUTBOX_INSERT_FAILED: ${error.message}`);
  return true;
}
