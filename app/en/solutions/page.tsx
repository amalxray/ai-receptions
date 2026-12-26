import Link from 'next/link';
import EnglishPublicShell from '@/components/english/EnglishPublicShell';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';

export const metadata = englishPublicMetadata('/solutions', '/en/solutions', {
  title: 'Dentairec solutions — digital reception and appointment requests',
  description: 'Explore Dentairec’s web chat and appointment-request flow for dental clinics.',
});

export default function EnglishSolutionsPage() {
  return (
    <EnglishPublicShell>
      <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-cyan-300">Dentairec solutions</p>
        <h1 className="mt-5 max-w-4xl text-4xl font-black sm:text-6xl">Digital reception and appointment requests for dental clinics</h1>
        <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-300">
          Dentairec helps organize recurring patient questions and appointment requests through the clinic’s web page and chat.
          It does not receive phone calls.
        </p>

        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <article className="rounded-3xl border border-slate-800 bg-slate-900/60 p-8">
            <h2 className="text-2xl font-bold">Patient reception chat</h2>
            <p className="mt-4 leading-7 text-slate-300">
              Answers common questions based on clinic-published information and directs patients to the available appointment flow.
            </p>
            <Link href="/en/solutions/after-hours-reception" className="mt-6 inline-block font-bold text-cyan-300 hover:text-cyan-200">
              Read the reception solution →
            </Link>
          </article>
          <article className="rounded-3xl border border-slate-800 bg-slate-900/60 p-8">
            <h2 className="text-2xl font-bold">Appointment request flow</h2>
            <p className="mt-4 leading-7 text-slate-300">
              Uses the clinic’s published services and schedule to organize a request and confirm it only when the configured booking flow succeeds.
            </p>
            <Link href="/en/pricing" className="mt-6 inline-block font-bold text-cyan-300 hover:text-cyan-200">
              Review current pricing →
            </Link>
          </article>
        </div>

        <p className="mt-10 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-5 leading-7 text-amber-100">
          WhatsApp and other integrations require separate setup by the clinic. A separate setup does not mean that phone-call reception is included.
        </p>
      </main>
    </EnglishPublicShell>
  );
}
