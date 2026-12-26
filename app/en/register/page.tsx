import type { Metadata } from 'next';
import RegisterPage from '@/app/(auth)/register/page';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';

const publicMetadata = englishPublicMetadata('/register', '/en/register', {
  title: 'Create a Dentairec account',
  description: 'Create your clinic account and start the 30-day Dentairec free trial.',
});

export const metadata: Metadata = {
  ...publicMetadata,
  robots: { index: false, follow: true, noarchive: true },
};

export default function EnglishRegisterPage() {
  return <RegisterPage />;
}
