'use client';

import { motion } from 'framer-motion';
import { Facebook, Instagram, MessageCircle, Share2, Twitter } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  normalizeSocialShareSettings,
  type SocialShareItem,
  type SocialShareSettings,
} from '@/lib/services/socialShareSettings';

export type { SocialShareSettings } from '@/lib/services/socialShareSettings';

export interface SocialShareBarProps {
  clinicSlug: string;
  clinicName: string;
  settings?: SocialShareSettings;
  className?: string;
  variant?: 'default' | 'compact';
}

const itemVariants = {
  hidden: { opacity: 0, y: 8, scale: 0.9 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.25, ease: 'easeOut' as const },
  },
};

const labels: Record<Exclude<SocialShareItem, 'share'>, string> = {
  facebook: 'فيسبوك',
  x: 'X',
  instagram: 'إنستغرام',
  whatsapp: 'واتساب',
};

export default function SocialShareBar({
  clinicSlug,
  clinicName,
  settings,
  className,
  variant = 'default',
}: SocialShareBarProps) {
  const t = useTranslations('publicPage');
  const resolved = normalizeSocialShareSettings(settings);
  const items = resolved.order.filter((item) => resolved.enabled[item]);
  const itemLabels: Record<SocialShareItem, string> = {
    ...labels,
    share: t('share'),
  };
  if (items.length === 0) return null;

  const compact = variant === 'compact';
  const buttonClass = `group relative inline-flex ${compact ? 'h-10 w-10' : 'h-14 w-14'} items-center justify-center rounded-full border border-slate-300/80 bg-white/85 text-slate-700 shadow-sm backdrop-blur-md transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600`;
  const iconClass = compact ? 'h-6 w-6' : 'h-9 w-9';

  const getPageDetails = () => {
    const slug = encodeURIComponent(clinicSlug);
    const hostname = window.location.hostname.toLowerCase();
    const isClinicSubdomain = hostname.startsWith(`${clinicSlug.toLowerCase()}.`);
    const url = new URL(isClinicSubdomain ? '/' : `/${slug}`, window.location.origin).toString();
    return { url, title: clinicName };
  };

  const sharePage = async () => {
    const { url, title } = getPageDetails();
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
      } else {
        await navigator.clipboard.writeText(url);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      console.error('Unable to share or copy the clinic page URL.', error);
    }
  };

  const openShareWindow = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const renderItem = (item: SocialShareItem) => {
    const iconClassName = `${iconClass} transition-colors`;
    const tooltip = (
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-950/90 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {itemLabels[item]}
      </span>
    );

    if (item === 'instagram') {
      let instagramHref = 'https://www.instagram.com/';
      if (settings?.instagramUrl) {
        try {
          const parsed = new URL(settings.instagramUrl);
          if (['https:', 'http:'].includes(parsed.protocol) && ['instagram.com', 'www.instagram.com'].includes(parsed.hostname.toLowerCase())) {
            instagramHref = parsed.toString();
          }
        } catch {
          // Invalid or non-Instagram URLs fall back to the platform home.
        }
      }
      return (
        <motion.a
          key={item}
          href={instagramHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={itemLabels[item]}
          title={itemLabels[item]}
          className={buttonClass}
          variants={itemVariants}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.95 }}
        >
          <Instagram aria-hidden="true" className={`${iconClassName} text-fuchsia-700 group-hover:text-fuchsia-800`} />
          {tooltip}
        </motion.a>
      );
    }

    const onClick = () => {
      if (item === 'share') {
        void sharePage();
        return;
      }
      const { url, title } = getPageDetails();
      if (item === 'whatsapp') {
        openShareWindow(`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`);
      } else if (item === 'facebook') {
        openShareWindow(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
      } else if (item === 'x') {
        openShareWindow(`https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`);
      }
    };

    const Icon = item === 'share' ? Share2
      : item === 'whatsapp' ? MessageCircle
        : item === 'facebook' ? Facebook
          : Twitter;
    const colorClass = item === 'share' ? 'text-cyan-700 group-hover:text-cyan-800'
      : item === 'whatsapp' ? 'text-emerald-700 group-hover:text-emerald-800'
        : item === 'facebook' ? 'text-blue-700 group-hover:text-blue-800'
          : 'text-slate-900 group-hover:text-black';

    return (
      <motion.button
        key={item}
        type="button"
        aria-label={itemLabels[item]}
        title={itemLabels[item]}
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={onClick}
      >
        <Icon aria-hidden="true" className={`${iconClassName} ${colorClass}`} />
        {tooltip}
      </motion.button>
    );
  };

  return (
    <motion.div
      role="group"
      aria-label={t('shareGroup')}
      className={[
        'mx-auto mt-5 inline-flex items-center justify-center gap-2 rounded-full border border-slate-200/90 bg-white/75 shadow-lg shadow-slate-900/10 backdrop-blur-md',
        compact ? 'p-1.5' : 'p-2',
        className,
      ].filter(Boolean).join(' ')}
      initial="hidden"
      animate="visible"
      variants={{ hidden: {}, visible: { transition: { staggerChildren: 0.08 } } }}
    >
      {items.map(renderItem)}
    </motion.div>
  );
}
