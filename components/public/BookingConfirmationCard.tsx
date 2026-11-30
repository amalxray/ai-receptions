'use client';

import { CheckCircle, Clock3, Copy } from 'lucide-react';
import { toast } from '@/components/ui/Toast';
import { useLocale, useTranslations } from 'next-intl';

interface Props {
  appointmentId: string;
  serviceName: string;
  appointmentDate: string;
  patientName: string;
  appointmentStatus?: string;
  clinicPhone?: string | null;
  clinicName?: string | null;
}

export default function BookingConfirmationCard({
  appointmentId,
  serviceName,
  appointmentDate,
  patientName,
  appointmentStatus,
}: Props) {
  const locale = useLocale();
  const t = useTranslations('booking');
  const isPending = appointmentStatus !== 'confirmed';
  const statusTitle = isPending ? t('requestReceived') : t('confirmedSuccess');

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(appointmentId);
      toast.success(t('copiedBookingId'));
    } catch {
      toast.error(t('copyBookingIdError'));
    }
  };

  return (
    <section
      dir={locale === 'en' ? 'ltr' : 'rtl'}
      aria-label={t('confirm')}
      className={`rounded-2xl border bg-gradient-to-br p-5 text-right backdrop-blur-xl ${
        isPending
          ? 'border-amber-500/30 from-amber-950/30 to-slate-900/40'
          : 'border-emerald-500/30 from-emerald-950/40 to-slate-900/40'
      }`}
    >
      <div className="mb-3 flex items-center gap-3">
        {isPending
          ? <Clock3 className="h-8 w-8 shrink-0 text-amber-300" aria-hidden="true" />
          : <CheckCircle className="h-8 w-8 shrink-0 text-emerald-400" aria-hidden="true" />}
        <h3 className="text-lg font-bold text-white">{statusTitle}</h3>
      </div>

      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">{t('bookingNumber')}:</span>
          <span className="flex items-center gap-2">
            <span className="break-all text-left font-mono text-white">{appointmentId}</span>
            <button
              type="button"
              onClick={() => void copyId()}
              className="shrink-0 text-cyan-400 hover:text-cyan-300"
              aria-label={`${t('copyBookingId')} ${appointmentId}`}
              title={t('copyBookingId')}
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-slate-400">{t('service')}:</span>
          <span className="text-white">{serviceName}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-slate-400">{t('date')}:</span>
          <span className="text-white">{appointmentDate}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="shrink-0 text-slate-400">{t('fullName')}:</span>
          <span className="text-white">{patientName}</span>
        </div>
      </div>

    </section>
  );
}
