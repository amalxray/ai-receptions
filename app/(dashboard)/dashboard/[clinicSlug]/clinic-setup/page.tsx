import DashboardSection from '@/components/dashboard/DashboardSection';
import ClinicSetupManager from '@/components/dashboard/clinic/ClinicSetupManager';
import { getTranslations } from 'next-intl/server';

export const metadata = { title: 'Clinic Setup' };

export default async function ClinicSetupPage() {
  const t = await getTranslations('dashboard');
  return (
    <DashboardSection title={t('clinicSetupPage.title')} subtitle={t('clinicSetupPage.subtitle')}>
      <ClinicSetupManager />
    </DashboardSection>
  );
}
