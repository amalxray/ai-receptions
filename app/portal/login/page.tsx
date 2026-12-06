'use client';

import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { getSupabasePortalBrowserClient } from '@/lib/supabase/portalBrowser';

export default function PortalLoginPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);

  async function signInWithGoogle() {
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      const supabase = getSupabasePortalBrowserClient();
      const redirectTo = new URL('/portal/auth/callback', window.location.origin);
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: redirectTo.toString() },
      });
      if (oauthError) throw oauthError;
    } catch {
      setGoogleError('تعذر بدء تسجيل الدخول باستخدام Google. حاول مرة أخرى.');
      setGoogleBusy(false);
    }
  }

  async function sendMagicLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabasePortalBrowserClient();
      const emailRedirectTo = new URL('/portal/auth/callback', window.location.origin);
      emailRedirectTo.searchParams.set('next', '/portal');
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: { emailRedirectTo: emailRedirectTo.toString() },
      });
      if (otpError) throw otpError;
      setSent(true);
    } catch {
      setError('تعذر إرسال رابط الدخول. تأكد من البريد الإلكتروني وحاول مجددًا.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main dir="rtl" className="relative isolate min-h-[calc(100vh-3.5rem)] overflow-hidden px-4 py-10 sm:px-6 sm:py-16">
      <div aria-hidden="true" className="pointer-events-none absolute -top-28 left-1/4 -z-10 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 right-1/4 -z-10 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl" />

      <div className="mx-auto w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 flex size-16 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-300/10 text-cyan-200 shadow-lg shadow-cyan-950/20">
            <Mail aria-hidden="true" size={28} />
          </div>
          <p className="text-sm font-semibold text-cyan-200">بوابة المراجع</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">أهلاً بك مجدداً</h1>
          <p className="mt-3 max-w-sm text-sm leading-6 text-slate-300 sm:text-base">
            سجّل الدخول لمتابعة مواعيدك وتفضيلاتك الطبية.
          </p>
        </div>

        <section className="rounded-3xl border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-slate-950/40 backdrop-blur sm:p-8">
          {sent ? (
            <div className="text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-300">
                <CheckCircle2 aria-hidden="true" size={30} />
              </div>
              <h2 className="mt-4 text-xl font-bold text-white">تحقق من بريدك الإلكتروني</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                أرسلنا رابط الدخول الآمن إلى:
              </p>
              <p dir="ltr" className="mt-2 break-all rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm font-semibold text-cyan-200">
                {email.trim().toLowerCase()}
              </p>
              <div className="mt-5 space-y-3 rounded-2xl bg-white/[0.03] p-4 text-right text-sm text-slate-300">
                <p>افتح الرسالة واضغط على الرابط لإكمال تسجيل الدخول.</p>
                <p className="text-slate-400">لم تجدها؟ تحقق من مجلد الرسائل غير المرغوب فيها.</p>
              </div>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-slate-200 transition hover:border-cyan-300/40 hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                استخدام بريد إلكتروني آخر
                <ArrowLeft aria-hidden="true" size={16} />
              </button>
            </div>
          ) : (
            <>
              <div className="mb-6 flex items-start gap-3 rounded-2xl border border-cyan-300/15 bg-cyan-300/[0.06] p-4">
                <ShieldCheck aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-200" size={20} />
                <div>
                  <p className="text-sm font-semibold text-white">اختر طريقة تسجيل الدخول</p>
                  <p className="mt-1 text-sm leading-6 text-slate-300">
                    سجّل الدخول باستخدام Google، أو استخدم بريدك الإلكتروني لاستلام رابط آمن.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={googleBusy || busy}
                aria-busy={googleBusy}
                className="inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-xl bg-white px-4 font-bold text-slate-800 shadow-lg shadow-slate-950/20 transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {googleBusy ? (
                  <Loader2 aria-hidden="true" className="animate-spin" size={20} />
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 48 48" className="size-5 shrink-0">
                    <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.6-4.3 6v5h7c4.1-3.8 5.9-9.3 5.9-14.7z" />
                    <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-7-5c-1.9 1.3-4.3 2.1-6.5 2.1-5 0-9.2-3.4-10.7-8H6v5.2C9.4 39.8 16.2 44 24 44z" />
                    <path fill="#FBBC05" d="M13.3 28.3a12 12 0 0 1 0-8.6v-5.2H6a20 20 0 0 0 0 19l7.3-5.2z" />
                    <path fill="#EA4335" d="M24 11.8c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 5.8 29.5 4 24 4 16.2 4 9.4 8.2 6 14.5l7.3 5.2c1.5-4.5 5.7-7.9 10.7-7.9z" />
                  </svg>
                )}
                {googleBusy ? 'جارٍ التوجيه إلى Google…' : 'تسجيل الدخول باستخدام Google'}
              </button>
              {googleError && (
                <p role="alert" className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                  {googleError}
                </p>
              )}

              <div className="my-6 flex items-center gap-3" aria-hidden="true">
                <div className="h-px flex-1 bg-white/10" />
                <span className="text-xs font-medium text-slate-400">أو عبر البريد الإلكتروني</span>
                <div className="h-px flex-1 bg-white/10" />
              </div>

              <div className="mb-5 flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <Mail aria-hidden="true" className="mt-0.5 shrink-0 text-cyan-200" size={20} />
                <div>
                  <p className="text-sm font-semibold text-white">دخول آمن بدون كلمة مرور</p>
                  <p className="mt-1 text-sm leading-6 text-slate-300">
                    سنرسل لك رابطاً آمناً لتسجيل الدخول إلى بريدك الإلكتروني.
                  </p>
                </div>
              </div>

              <form onSubmit={sendMagicLink} className="space-y-5">
                <div>
                  <label htmlFor="portal-email" className="mb-2 block text-sm font-semibold text-slate-200">
                    البريد الإلكتروني المسجل لدى العيادة
                  </label>
                  <input
                    id="portal-email"
                    type="email"
                    required
                    dir="ltr"
                    autoComplete="email"
                    autoCapitalize="none"
                    inputMode="email"
                    value={email}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      setError(null);
                    }}
                    placeholder="name@example.com"
                    className="min-h-12 w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 text-left text-base text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/60 focus:ring-2 focus:ring-cyan-300/20"
                  />
                </div>

                {error && (
                  <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || googleBusy}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-800 px-4 font-bold text-white transition hover:border-cyan-300/40 hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? (
                    <>
                      <Loader2 aria-hidden="true" className="animate-spin" size={18} />
                      جارٍ إرسال الرابط…
                    </>
                  ) : (
                    <>
                      أرسل رابط الدخول
                      <ArrowLeft aria-hidden="true" size={18} />
                    </>
                  )}
                </button>
              </form>

              <p className="mt-5 text-center text-xs leading-5 text-slate-400">
                استخدم البريد الذي سجلته لدى العيادة. إذا لم يكن لديك حساب بوابة، تواصل مع العيادة لتفعيل وصولك.
              </p>
            </>
          )}
        </section>

        <p className="mt-6 text-center text-xs text-slate-500">
          رابط الدخول صالح لفترة محدودة ويُستخدم مرة واحدة.
        </p>
      </div>
    </main>
  );
}
