import type { Metadata } from 'next';
import LoginPage from '@/app/(auth)/login/page';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';

export const metadata: Metadata = {
  ...englishPublicMetadata('/login', '/en/login', {
  title: 'Sign in to Dentairec',
  description: 'Sign in to your Dentairec clinic account.',
  }),
  robots: { index: false, follow: false, noarchive: true },
};

export default function EnglishLoginPage() {
  return <LoginPage />;
}
