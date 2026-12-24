'use client';

import { useState } from 'react';
import { MessageCircle, RotateCcw, Send } from 'lucide-react';
import { saudiCopy } from '@/lib/landing/saudi-copy';

export default function SaudiConversationDemo() {
  const [started, setStarted] = useState(false);

  return (
    <div className="mx-auto max-w-3xl overflow-hidden rounded-[2rem] border border-white/10 bg-slate-950 text-white shadow-2xl shadow-emerald-950/20">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.04] px-5 py-4 sm:px-7">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-400/15 text-emerald-300">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-bold">مساعد عيادة الأسنان</p>
            <p className="text-xs text-emerald-300">محاكاة تفاعلية · متصل</p>
          </div>
        </div>
        <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-400">باللهجة السعودية</span>
      </div>

      <div className="min-h-72 space-y-4 p-5 sm:p-7" aria-live="polite">
        <div className="flex justify-start">
          <p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-400 px-4 py-3 text-sm leading-7 text-slate-950">
            {saudiCopy.conversation.patientMessage}
          </p>
        </div>

        {started ? (
          <>
            <div className="flex justify-end">
              <p className="max-w-[88%] rounded-2xl rounded-tl-sm border border-white/10 bg-white/[0.07] px-4 py-3 text-sm leading-7 text-slate-100">
                {saudiCopy.conversation.assistantReply}
              </p>
            </div>
            <div className="flex justify-start">
              <p className="max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-400 px-4 py-3 text-sm leading-7 text-slate-950">
                {saudiCopy.conversation.patientFollowUp}
              </p>
            </div>
            <div className="flex justify-end">
              <p className="max-w-[88%] rounded-2xl rounded-tl-sm border border-emerald-300/20 bg-emerald-300/10 px-4 py-3 text-sm leading-7 text-emerald-50">
                {saudiCopy.conversation.bookingReply}
              </p>
            </div>
          </>
        ) : (
          <div className="flex justify-end">
            <p className="rounded-2xl rounded-tl-sm border border-dashed border-white/15 px-4 py-3 text-sm text-slate-400">
              اضغط الزر لعرض رد المساعد وخطوة الموعد التجريبي.
            </p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-white/[0.03] p-4 sm:px-6">
        <span className="flex items-center gap-2 text-xs text-slate-500">
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          معاينة توضيحية، لا ترسل بيانات حقيقية
        </span>
        <button
          type="button"
          onClick={() => setStarted((value) => !value)}
          className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-400 px-5 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-200"
          aria-expanded={started}
        >
          {started ? <RotateCcw className="h-4 w-4" aria-hidden="true" /> : <MessageCircle className="h-4 w-4" aria-hidden="true" />}
          {started ? saudiCopy.conversation.resetButton : saudiCopy.conversation.startButton}
        </button>
      </div>
    </div>
  );
}
