import Image from 'next/image';
import Link from 'next/link';

export default function ImagingFeatureCard() {
  return (
    <section
      aria-labelledby="imaging-feature-card-title"
      className="relative overflow-hidden bg-[#0A0A0A] px-4 pb-20 pt-4 sm:px-6 lg:px-8"
      dir="rtl"
    >
      <Link
        href="/imaging"
        className="group relative isolate mx-auto grid max-w-6xl items-center gap-8 overflow-hidden rounded-[2rem] border border-white/15 bg-gradient-to-br from-violet-950 via-violet-900 to-cyan-800 p-5 text-white shadow-[0_24px_70px_-35px_rgba(34,211,238,0.3)] transition duration-300 ease-out hover:-translate-y-1 hover:border-cyan-100/40 hover:shadow-[0_28px_80px_-30px_rgba(34,211,238,0.5)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cyan-300/50 sm:p-8 md:grid-cols-[minmax(0,1.3fr)_minmax(220px,0.7fr)]"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 -top-20 -z-10 h-64 w-64 rounded-full bg-cyan-300/20 blur-3xl transition-opacity duration-300 group-hover:opacity-100"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-12 -z-10 h-64 w-64 rounded-full bg-fuchsia-400/20 blur-3xl transition-opacity duration-300 group-hover:opacity-100"
        />

        <span className="relative flex flex-col items-start">
          <span className="mb-5 inline-flex items-center gap-3">
            <span
              aria-hidden="true"
              className="grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-white/10 text-2xl shadow-inner shadow-white/10"
            >
              🦷
            </span>
            <span className="rounded-full border border-cyan-100/25 bg-cyan-100/10 px-3 py-1.5 text-xs font-bold tracking-wide text-cyan-50 sm:text-sm">
              DICOM · بانوراما · CBCT
            </span>
          </span>

          <h2 id="imaging-feature-card-title" className="text-2xl font-black leading-tight sm:text-3xl md:text-4xl">
            ملف مريض واحد — كل شيء فيه
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-violet-50/85 sm:text-base">
            صور الأشعة البانورامية والطبقية تُرفع تلقائياً من مركز التصوير إلى ملف المريض.
          </p>

          <span className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/20 bg-white/10 px-5 py-2.5 text-sm font-bold text-white transition-colors duration-300 group-hover:bg-white/20 sm:text-base">
            استكشف ميزة الأشعة
            <span aria-hidden="true" className="transition-transform duration-300 group-hover:-translate-x-1">
              ←
            </span>
          </span>
        </span>

        <span className="relative mx-auto block w-full max-w-[360px] overflow-hidden rounded-2xl border border-white/15 bg-slate-950/60 p-2 shadow-2xl shadow-cyan-950/40 transition-transform duration-300 group-hover:scale-[1.02]">
          <Image
            src="/imaging/imaging_panorama_preview.svg"
            alt="معاينة توضيحية لصورة أشعة بانورامية"
            width={480}
            height={260}
            className="h-auto w-full rounded-xl"
            sizes="(max-width: 768px) 90vw, 360px"
          />
        </span>
      </Link>
    </section>
  );
}
