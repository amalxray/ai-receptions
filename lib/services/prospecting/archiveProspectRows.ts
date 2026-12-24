import { supabaseAdmin } from '@/lib/supabase/admin';

export async function archiveProspectRows(ids: string[]): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('prospects')
    .update({ status: 'archived' })
    .in('id', ids)
    .neq('status', 'archived')
    .select('id');

  if (error) throw new Error(`تعذّر أرشفة العيادات المحددة: ${error.message}`);
  return data?.length ?? 0;
}
