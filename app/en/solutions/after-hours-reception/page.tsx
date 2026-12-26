import Link from 'next/link';
import EnglishPublicShell from '@/components/english/EnglishPublicShell';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';

export const metadata = englishPublicMetadata(
  '/solutions/after-hours-reception',
  '/en/solutions/after-hours-reception',
  {
    title: 'Dentairec after-hours reception — web chat for dental clinics',
    description: 'Organize patient questions and appointment requests through Dentairec’s clinic-configured web chat.',
  },
);

export default function EnglishAfterHoursReceptionPage() {
  return (
    <EnglishPublicShell>
      <main className="mx-auto max-w-5xl px-4 py-20 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-cyan-300">Reception solution</p>
        <h1 className="mt-5 text-4xl font-black sm:text-6xl">Web chat for patient questions and appointment requests</h1>
        <p className="mt-6 text-lg leading-8 text-slate-300">
          Dentairec helps a clinic organize common patient questions and appointment requests through a web chat that uses the clinic’s published information.
          It does not receive phone calls.
        </p>

        <section className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            ['Clinic information', 'Answers from the clinic’s published profile, services, and policies.'],
            ['Request organization', 'Collects the requested service and appointment details for the clinic’s configured flow.'],
            ['Confirmation', 'A booking is confirmed only when the configured availability and booking checks succeed.'],
          ].map(([title, text]) => (
            <article key={title} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
              <h2 className="text-xl font-bold">{title}</h2>
              <p className="mt-3 leading-7 text-slate-400">{text}</p>
            </article>
          ))}
        </section>

        <section className="mt-10 rounded-3xl border border-slate-800 p-8">
          <h2 className="text-2xl font-bold">Integration scope</h2>
          <p className="mt-4 leading-7 text-slate-300">
            WhatsApp and other integrations require separate setup by the clinic. Their availability and behavior depend on the clinic’s configuration.
          </p>
        </section>

        <div className="mt-10 flex flex-wrap gap-3">
          <Link href="/en/register" className="rounded-full bg-cyan-400 px-6 py-3 font-bold text-slate-950 hover:bg-cyan-300">
            Start the 30-day free trial
          </Link>
          <Link href="/en/pricing" className="rounded-full border border-cyan-400 px-6 py-3 font-semibold text-cyan-200 hover:bg-cyan-400/10">
            Review pricing
          </Link>
        </div>
      </main>
    </EnglishPublicShell>
  );
}
