'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import ReviewPromptModal from '@/components/public/ReviewPromptModal';
import { toast } from '@/components/ui/Toast';
import GoogleReviewButton from '@/components/public/GoogleReviewButton';
import { useLocale, useTranslations } from 'next-intl';

/**
 * Phase 3b — client island on /{slug}/reviews + main public page.
 * "قيّمنا" button (pulsing gradient) + "انسخ رابط التقييم" + shared modal (source='public').
 */
export default function ReviewsPageClient({
  clinicSlug,
  showReviewerCategory = false,
  googleReviewUrl,
  googleReviewLabel = 'قيّمنا على Google',
}: {
  clinicSlug: string;
  showReviewerCategory?: boolean;
  googleReviewUrl?: string | null;
  googleReviewLabel?: string;
}) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  const [open, setOpen] = useState(false);

  async function copyReviewsLink() {
    try {
      await navigator.clipboard.writeText(`https://${clinicSlug}.dentairec.com/reviews`);
      toast.success(t('reviewLinkCopied'));
    } catch {
      toast.error(t('reviewLinkCopyError'));
    }
  }

  return (
    <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
      <motion.button
        type="button"
        onClick={() => setOpen(true)}
        animate={{ scale: [1, 1.03, 1] }}
        transition={{ duration: 2, repeat: Infinity, repeatDelay: 3 }}
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.98 }}
        className="w-full rounded-2xl bg-gradient-to-l from-cyan-500 to-emerald-500 px-6 py-3 text-center text-lg font-bold text-slate-950 transition-all hover:shadow-[0_0_30px_rgba(34,211,238,0.6)] sm:w-auto"
      >
        ⭐ {t('rateUs')}
      </motion.button>
      <button
        type="button"
        onClick={() => void copyReviewsLink()}
        className="w-full rounded-2xl border border-slate-700 bg-slate-950 px-6 py-3 text-center text-sm font-semibold text-slate-200 transition-all hover:border-cyan-500/50 hover:text-white sm:w-auto"
      >
        🔗 {t('copyReviewLink')}
      </button>
      {googleReviewUrl && (
        <GoogleReviewButton href={googleReviewUrl} label={locale === 'en' ? t('rateUs') : googleReviewLabel} />
      )}
      <ReviewPromptModal
        open={open}
        clinicSlug={clinicSlug}
        source="public"
        showReviewerCategory={showReviewerCategory}
        onClose={() => setOpen(false)}
      />
    </div>
  );
}

