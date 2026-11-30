'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useClinicContext } from '@/lib/useClinicContext';
import MessagingInterface from '@/components/dashboard/messaging/MessagingInterface';
import DashboardSection from '@/components/dashboard/DashboardSection';
import Skeleton from '@/components/ui/Skeleton';

export default function MessagesPage() {
  const t = useTranslations('dashboard');
  const { clinicId, clinicSlug, loading, error } = useClinicContext();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (clinicId && !loading) setReady(true);
  }, [clinicId, loading]);

  if (loading) {
    return (
      <DashboardSection title={t('messaging.title')}>
        <Skeleton className="mx-auto h-5 w-40" />
      </DashboardSection>
    );
  }

  if (error) {
    return (
      <DashboardSection title={t('messaging.title')} subtitle={t('messaging.unknownError')}>
        <div className="text-center text-rose-400">{error}</div>
      </DashboardSection>
    );
  }

  if (!ready || !clinicId) return null;

  return (
    <div className="p-4 lg:p-6">
      <MessagingInterface clinicId={clinicId} clinicSlug={clinicSlug} />
    </div>
  );
}
