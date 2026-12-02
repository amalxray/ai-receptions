'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import ChatInterface from '@/components/chat/ChatInterface';
import ChatInterfaceV2 from '@/components/chat/ChatInterfaceV2';
import { ChatPersonaAvatar } from '@/components/chat/ChatPersona';
import { useTranslations } from 'next-intl';

/**
 * Premium floating chat bubble + panel.
 *
 * Hosts the proven, unchanged ChatInterface (same public AI API it already
 * uses) inside an elegant, RTL premium wrapper:
 *  - floating bubble with a soft pulse/ripple showing availability
 *  - opens a panel that is desktop-sized on large screens and near-full on mobile
 *  - close returns to the landing page, never covering page content
 * The clinic identifier is resolved by the parent gate and passed here as a slug
 * (or uuid) — this component adds no data and no new API.
 */
export default function FloatingChatWidget({
  clinicId,
  clinicSlug = null,
  clinicName,
  externalOpenSignal,
  chatPrompt,
  activityType = null,
}: {
  clinicId: string;
  /** Phase 3a — clinic slug for the post-booking review prompt (clinicId is a UUID). */
  clinicSlug?: string | null;
  clinicName?: string | null;
  /** When this counter changes to a value > 0 the panel opens programmatically. */
  externalOpenSignal?: number;
  chatPrompt?: string | null;
  /** Business activity — forwarded to ChatInterface for activity-aware chips. */
  activityType?: string | null;
}) {
  const t = useTranslations('publicPage');
  const [open, setOpen] = useState(false);

  // ── Voice (Web Speech API) is TENANT-ONLY (mirrors app/chat/page.tsx) ──
  // SSR/first paint assumes main (false) to avoid hydration mismatch; the
  // effect decides right after mount — the panel (and therefore ChatInterface)
  // only mounts on open, so the correct component renders on first paint.
  const [isTenant, setIsTenant] = useState(false);

  useEffect(() => {
    const host = window.location.host.split(':')[0]; // strip :3001 in dev
    setIsTenant(
      /^(?!www\.)[^.]+\.dentairec\.com$/.test(host) ||
        /^[^.]+\.localhost$/.test(host),
    );
  }, []);

  // Honor an external "open chat" signal (e.g. a CTA on the public page).
  useEffect(() => {
    if (externalOpenSignal && externalOpenSignal > 0) setOpen(true);
  }, [externalOpenSignal]);

  // Prevent background scroll while the panel is open on mobile.
  useEffect(() => {
    if (open) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <>
      <style jsx global>{`
        @keyframes chat-pulse {
          0% { transform: scale(1); opacity: 0.45; }
          70% { transform: scale(1.7); opacity: 0; }
          100% { transform: scale(1.7); opacity: 0; }
        }
      `}</style>
      <AnimatePresence>
        {!open && (
          <motion.button
            key="bubble"
            type="button"
            onClick={() => setOpen(true)}
            aria-label={t('openReceptionChat')}
            className="pointer-events-auto fixed bottom-6 left-6 z-50 flex items-center gap-3"
            initial={{ opacity: 1, y: 30, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.8 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 260, damping: 22 }}
          >
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 via-teal-400 to-violet-500 text-white shadow-xl shadow-cyan-500/40">
              <span aria-hidden className="absolute inset-0 -z-10 rounded-full bg-cyan-400/50" style={{ animation: 'chat-pulse 2.4s ease-out infinite' }} />
              <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
              <span className="absolute -right-0.5 -top-0.5 h-4 w-4 rounded-full border-2 border-white bg-emerald-400" />
            </span>
            <span className="pointer-events-none hidden select-none sm:block">
              <span className="block rounded-2xl bg-white/95 px-4 py-2 text-right text-sm font-semibold text-slate-800 shadow-lg">
                {clinicName ? clinicName : t('clinicNameFallback')}
              </span>
              <span className="mt-1 flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                {t('availableNow')}
              </span>
            </span>
          </motion.button>
        )}
      </AnimatePresence>
      {/* /BUBBLE */}
        <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            className="pointer-events-auto fixed bottom-0 left-0 z-50 w-full sm:bottom-6 sm:left-6 sm:w-[28rem] md:w-[32rem] lg:w-[34rem]"
            initial={{ opacity: 0, y: 60, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 60, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 280, damping: 28 }}
          >
            <div className="flex h-[100dvh] flex-col overflow-hidden bg-white shadow-2xl shadow-slate-950/30 ring-1 ring-slate-200 sm:h-[min(76vh,44rem)] sm:rounded-t-[1.75rem] sm:rounded-l-[1.75rem]">
              {/* Panel header */}
              <div className="flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
                <div className="flex items-center gap-3">
                  <ChatPersonaAvatar persona="receptionist" size="small" />
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-slate-800 sm:text-lg">{t('smartReceptionist')}</p>
                    {/* Unified status line: emerald dot carries the "online" signal,
                        the text stays light-on-dark for readable contrast (was
                        text-emerald-300 on a cyan/violet wash → barely legible). */}
                    <p className="mt-0.5 flex items-center gap-2 text-sm text-slate-500">
                      <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                      {t('receptionistAvailable')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t('closeChat')}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {/* Chat body — voice (V2) on tenant hosts only; apex/www keep the original. */}
              <div className="min-h-0 flex-1">
                {isTenant ? (
                  <ChatInterfaceV2 clinicId={clinicId} clinicSlug={clinicSlug} clinicDisplayName={clinicName} activityType={activityType} initialPrompt={chatPrompt} embedded />
                ) : (
                  <ChatInterface clinicId={clinicId} clinicSlug={clinicSlug} clinicDisplayName={clinicName} activityType={activityType} initialPrompt={chatPrompt} embedded />
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {/* /PANEL */}
    </>
  );
}
