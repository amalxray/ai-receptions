import Link from 'next/link';

export default function EnglishPublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100" dir="ltr">
      <header className="border-b border-slate-800 bg-slate-950/95">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/en" className="text-xl font-black text-cyan-300">Dentairec</Link>
          <div className="flex flex-wrap items-center gap-5 text-sm font-semibold text-slate-300">
            <Link href="/en" className="hover:text-cyan-300">Home</Link>
            <Link href="/en/solutions" className="hover:text-cyan-300">Solutions</Link>
            <Link href="/en/pricing" className="hover:text-cyan-300">Pricing</Link>
            <Link href="/en/register" className="rounded-full bg-cyan-400 px-4 py-2 text-slate-950 hover:bg-cyan-300">
              Start free trial
            </Link>
          </div>
        </nav>
      </header>
      {children}
      <footer className="border-t border-slate-800 px-4 py-8 text-sm text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4">
          <p>© 2026 Dentairec. Digital reception for dental clinics.</p>
          <div className="flex gap-5">
            <Link href="/terms" className="hover:text-cyan-300">Terms</Link>
            <Link href="/privacy" className="hover:text-cyan-300">Privacy</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
