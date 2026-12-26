import Link from 'next/link';
import EnglishPublicShell from '@/components/english/EnglishPublicShell';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';
import { buildSoftwareApplicationSchema } from '@/lib/seo/softwareApplicationSchema';

export const metadata = englishPublicMetadata('/', '/en', {
  title: 'Dentairec — AI reception and appointment requests for dental clinics',
  description: 'Dentairec helps dental clinics organize patient questions and appointment requests using the clinic’s published information and settings.',
});

export default function EnglishHomePage() {
  return (
    <EnglishPublicShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(buildSoftwareApplicationSchema('en')).replace(/</g, '\\u003c'),
        }}
      />
      <main>
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <p className="text-sm font-bold uppercase tracking-widest text-cyan-300">Dentairec for dental clinics</p>
          <h1 className="mt-5 max-w-4xl text-4xl font-black leading-tight sm:text-6xl">
            Organize patient questions and appointment requests with a digital receptionist.
          </h1>
          <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-300">
            Dentairec answers patient questions from the information a clinic publishes and helps organize appointment
            requests according to the clinic’s services, schedule, and settings.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/en/register" className="rounded-full bg-cyan-400 px-6 py-3 font-bold text-slate-950 hover:bg-cyan-300">
              Start the 30-day free trial
            </Link>
            <Link href="/en/solutions" className="rounded-full border border-cyan-400 px-6 py-3 font-semibold text-cyan-200 hover:bg-cyan-400/10">
              Explore the solutions
            </Link>
          </div>
          <p className="mt-5 text-sm text-slate-400">30-day trial · No credit card required · Setup follows your clinic information</p>
        </section>

        <section className="border-y border-slate-800 bg-slate-900/50">
          <div className="mx-auto grid max-w-6xl gap-6 px-4 py-16 sm:px-6 md:grid-cols-3">
            {[
              ['Patient chat', 'Answers common questions using the clinic’s published information.'],
              ['Appointment requests', 'Organizes requests according to published services and availability.'],
              ['Clinic setup', 'Uses the clinic’s own profile, services, schedules, and policies.'],
            ].map(([title, text]) => (
              <article key={title} className="rounded-2xl border border-slate-800 bg-slate-950 p-6">
                <h2 className="text-xl font-bold">{title}</h2>
                <p className="mt-3 leading-7 text-slate-400">{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-3xl font-black">Important scope</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <p className="rounded-2xl border border-slate-800 p-6 leading-7 text-slate-300">
              Dentairec does not receive phone calls. The public chat and appointment flows are web-based.
            </p>
            <p className="rounded-2xl border border-slate-800 p-6 leading-7 text-slate-300">
              WhatsApp and other integrations require separate setup by the clinic. Availability depends on the clinic’s configuration.
            </p>
          </div>
        </section>
      </main>
    </EnglishPublicShell>
  );
}
