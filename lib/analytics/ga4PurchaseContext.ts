import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';

type PaymentProvider = 'stripe' | 'lahza';

export async function storeGa4PurchaseContext(
  provider: PaymentProvider,
  transactionId: string,
  clientId: string | null,
): Promise<void> {
  if (!clientId || !/^\d{1,20}\.\d{1,20}$/.test(clientId)) return;

  const { error } = await supabaseAdmin.from('ga4_purchase_context').upsert(
    { provider, transaction_id: transactionId, client_id: clientId },
    { onConflict: 'provider,transaction_id', ignoreDuplicates: true },
  );
  if (error) {
    logEvent('ga4_purchase_context_store_failed', {
      provider,
      transaction_id: transactionId,
      error: error.message,
    }, 'error');
  }
}

export async function getGa4PurchaseClientId(
  provider: PaymentProvider,
  transactionId: string,
): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('ga4_purchase_context')
    .select('client_id')
    .eq('provider', provider)
    .eq('transaction_id', transactionId)
    .maybeSingle();

  if (error) {
    logEvent('ga4_purchase_context_lookup_failed', {
      provider,
      transaction_id: transactionId,
      error: error.message,
    }, 'error');
    return null;
  }

  return typeof data?.client_id === 'string' && /^\d{1,20}\.\d{1,20}$/.test(data.client_id)
    ? data.client_id
    : null;
}

export async function deleteGa4PurchaseContext(
  provider: PaymentProvider,
  transactionId: string,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from('ga4_purchase_context')
    .delete()
    .eq('provider', provider)
    .eq('transaction_id', transactionId);

  if (error) {
    logEvent('ga4_purchase_context_delete_failed', {
      provider,
      transaction_id: transactionId,
      error: error.message,
    }, 'error');
  }
}
