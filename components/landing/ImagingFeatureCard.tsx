import Image from 'next/image';
import Link from 'next/link';
import type { LandingPageMedia } from '@/lib/landing/imaging-media';

export default function ImagingFeatureCard({
  media,
  fallbackMedia,
}: {
  media: LandingPageMedia | null;
  fallbackMedia: LandingPageMedia | null;
}) {
  const imageUrl = media?.is_active && media.image_url
    ? media.image_url
    : fallbackMedia?.is_active && fallbackMedia.image_url
      ? fallbackMedia.image_url
      : null;
  const imageAlt = media?.is_active && media.image_url
    ? media.alt_text
    : fallbackMedia?.is_active && fallbackMedia.image_url
      ? fallbackMedia.alt_text
      : 'معاينة صورة أشعة بانورامية';

  return (
    <section
      aria-labelledby="imaging-feature-card-title"
      className="relative overflow-hidden bg-[#0A0A0A] px-4 pb-20 pt-4 sm:px-6 lg:px-8"
      dir="rtl"
    >
      <Link
        href="/imaging"
        dir="ltr"
        className="group relative isolate mx-auto grid max-w-6xl grid-cols-1 items-center gap-4 overflow-hidden rounded-[2rem] border border-white/10 bg-[#171421] p-4 text-white shadow-[0_24px_70px_-45px_rgba(139,92,246,0.55)] transition duration-300 ease-out hover:-translate-y-0.5 hover:border-violet-200/25 hover:shadow-[0_28px_75px_-38px_rgba(139,92,246,0.7)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-300/40 sm:p-8 md:grid-cols-[2fr_3fr] md:gap-8"
      >
        <span className="relative block w-full overflow-hidden rounded-2xl border border-white/10 bg-slate-950/70 p-2 shadow-xl shadow-black/30">
          <span className="relative block aspect-[16/9] overflow-hidden rounded-xl bg-slate-950 md:aspect-[4/3]">
            {imageUrl ? (
              <Image
                src={imageUrl}
                alt={imageAlt}
                fill
                sizes="(max-width: 768px) 100vw, 40vw"
                className="scale-x-[1.6] scale-y-[1.45] object-cover object-[0%_0%] origin-[50%_15%] transition-transform duration-500 group-hover:scale-x-[1.65] group-hover:scale-y-[1.5] md:scale-[1.65] md:group-hover:scale-[1.72]"
              />
            ) : (
              <span className="flex h-full items-center justify-center px-5 text-center text-sm text-slate-400" dir="rtl">
                معاينة صورة الأشعة
              </span>
            )}
          </span>
        </span>

        <span className="relative flex flex-col items-start text-right sm:p-3" dir="rtl">
          <h2 id="imaging-feature-card-title" className="text-2xl font-black leading-tight text-white sm:text-3xl md:text-4xl">
            ملف مريض واحد — كل شيء فيه
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300 sm:text-base sm:leading-8">
            صور الأشعة البانورامية والطبقية تُرفع تلقائياً إلى ملف المريض — مع وصول فوري للطبيب.
          </p>
          <span className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-violet-300 px-5 py-2.5 text-sm font-bold text-violet-950 transition-colors duration-300 group-hover:bg-violet-200 md:mt-6 sm:text-base">
            استكشف صفحة الأشعة
            <span aria-hidden="true" className="transition-transform duration-300 group-hover:-translate-x-1">
              ←
            </span>
          </span>
        </span>
      </Link>
    </section>
  );
}
