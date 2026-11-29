import { NextResponse } from 'next/server';
import { permissionDenied } from '@/lib/services/permissionGate';
import { readClinicLogo } from '@/lib/services/clinicPublicProfile';
import { readClinicPrintConfig } from '@/lib/services/clinicPrintConfig';
import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { localStorageImageUrl } from '@/lib/media/localStorageImages';

export const dynamic = 'force-dynamic';

/** GET /api/clinic/print-profile — minimal clinic branding for financial prints. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const clinicId = url.searchParams.get('clinic_id');
    if (!clinicId) {
      return NextResponse.json({ error: 'clinic_id required' }, { status: 400 });
    }

    const blocked = await permissionDenied(req, clinicId, ['view_financial', 'manage_payments']);
    if (blocked) return blocked;

    const { data, error } = await supabaseAdmin
      .from('clinics')
      .select('logo, phone, address, address_detail, settings')
      .eq('id', clinicId)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) {
      logEvent('clinic_print_profile_get_error', { clinicId, error: error.message }, 'error');
      return NextResponse.json({ error: 'تعذر تحميل بيانات ترويسة العيادة' }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 });

    return NextResponse.json(
      {
        data: {
          logo_url: localStorageImageUrl(readClinicLogo(data.settings, data.logo)),
          phone: data.phone ?? null,
          address: data.address_detail?.trim() || data.address?.trim() || null,
          print_config: readClinicPrintConfig(data.settings),
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('clinic_print_profile_get_error', { error: message }, 'error');
    return NextResponse.json({ error: 'تعذر تحميل بيانات ترويسة العيادة' }, { status: 500 });
  }
}
