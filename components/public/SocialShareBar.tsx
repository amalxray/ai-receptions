'use client';

import { motion } from 'framer-motion';
import { Facebook, Instagram, MessageCircle, Share2, Twitter } from 'lucide-react';
import { useTranslations } from 'next-intl';

const itemVariants = {
  hidden: { opacity: 0, y: 8, scale: 0.9 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.25, ease: 'easeOut' as const },
  },
};

const buttonClass =
  'group relative inline-flex h-14 w-14 items-center justify-center rounded-full border border-slate-300/80 bg-white/85 text-slate-700 shadow-sm backdrop-blur-md transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600';

function Tooltip({ children }: { children: string }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-950/90 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
    >
      {children}
    </span>
  );
}

export default function SocialShareBar() {
  const t = useTranslations('publicPage');
  const getPageDetails = () => ({
    url: window.location.href,
    title: document.title,
  });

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
      console.error('Unable to share or copy the current page URL.', error);
    }
  };

  const openShareWindow = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <motion.div
      role="group"
      aria-label={t('shareGroup')}
      className="mx-auto mt-5 inline-flex items-center justify-center gap-2 rounded-full border border-slate-200/90 bg-white/75 p-2 shadow-lg shadow-slate-900/10 backdrop-blur-md"
      initial="hidden"
      animate="visible"
      variants={{ hidden: {}, visible: { transition: { staggerChildren: 0.08 } } }}
    >
      <motion.button
        type="button"
        aria-label={t('share')}
        title={t('share')}
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => void sharePage()}
      >
        <Share2 aria-hidden="true" className="h-9 w-9 text-cyan-700 transition-colors group-hover:text-cyan-800" />
        <Tooltip>{t('share')}</Tooltip>
      </motion.button>
      <motion.button
        type="button"
        aria-label={t('whatsapp')}
        title={t('whatsapp')}
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => {
          const { url } = getPageDetails();
          openShareWindow(`https://wa.me/?text=${encodeURIComponent(url)}`);
        }}
      >
        <MessageCircle aria-hidden="true" className="h-9 w-9 text-emerald-700 transition-colors group-hover:text-emerald-800" />
        <Tooltip>{t('whatsapp')}</Tooltip>
      </motion.button>
      <motion.button
        type="button"
        aria-label={t('facebook')}
        title={t('facebook')}
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => {
          const { url } = getPageDetails();
          openShareWindow(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`);
        }}
      >
        <Facebook aria-hidden="true" className="h-9 w-9 text-blue-700 transition-colors group-hover:text-blue-800" />
        <Tooltip>{t('facebook')}</Tooltip>
      </motion.button>
      <motion.a
        href="https://www.instagram.com/xrayamal"
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t('instagram')}
        title={t('instagram')}
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
      >
        <Instagram aria-hidden="true" className="h-9 w-9 text-fuchsia-700 transition-colors group-hover:text-fuchsia-800" />
        <Tooltip>{t('instagram')}</Tooltip>
      </motion.a>
      <motion.button
        type="button"
        aria-label="X"
        title="X"
        className={buttonClass}
        variants={itemVariants}
        whileHover={{ scale: 1.1 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => {
          const { url, title } = getPageDetails();
          openShareWindow(
            `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`
          );
        }}
      >
        <Twitter aria-hidden="true" className="h-9 w-9 text-slate-900 transition-colors group-hover:text-black" />
        <Tooltip>X</Tooltip>
      </motion.button>
    </motion.div>
  );
}
