'use client';

import { useCallback } from 'react';

export type SurveyAnswer = {
  usage: string;
  value_cases: string[];
  planning: string;
  cooperation: string;
  specifications: string[];
  adoption: string;
  monthly_cases: string;
  delivery_notes: string;
  suggestions: string;
};

export type SurveyResponse = {
  id: string;
  doctor_name: string;
  answers: SurveyAnswer;
  submitted_at: string;
};

export function SurveyTable({ responses }: { responses: SurveyResponse[] }) {
  const exportCSV = useCallback(() => {
    const headers = [
      'الطبيب',
      'الاهتمام',
      'عدد الحالات',
      'الحالات التي تضيف قيمة',
      'المواصفات',
      'التخطيط الحالي',
      'نوع التعاون',
      'العوامل العملية',
      'ملاحظات',
      'التاريخ',
    ];

    const escapeCell = (cell: unknown) => {
      const s = String(cell ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };

    const lines: string[] = [];
    lines.push(headers.join(','));
    for (const r of responses) {
      const a = r.answers;
      const row = [
        r.doctor_name,
        a.usage,
        a.monthly_cases,
        (a.value_cases ?? []).join('؛ '),
        (a.specifications ?? []).join('؛ '),
        a.planning,
        a.cooperation,
        a.adoption,
        [a.delivery_notes, a.suggestions].filter(Boolean).join(' / ').trim() || '—',
        new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(r.submitted_at)),
      ];
      lines.push(row.map(escapeCell).join(','));
    }

    const csv = lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `surgical-guides-responses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [responses]);

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/80 shadow-xl">
      <div className="overflow-x-auto border-b border-slate-800">
        <table className="min-w-full text-right text-sm">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-300">
            <tr>
              <th className="px-4 py-3">الطبيب</th>
              <th className="px-4 py-3">الاهتمام بالخدمة</th>
              <th className="px-4 py-3">عدد الحالات المتوقع</th>
              <th className="px-4 py-3">الحالات التي تضيف قيمة</th>
              <th className="px-4 py-3">المواصفات</th>
              <th className="px-4 py-3">التخطيط الحالي</th>
              <th className="px-4 py-3">نوع التعاون</th>
              <th className="px-4 py-3">العوامل العملية</th>
              <th className="px-4 py-3">ملاحظات</th>
              <th className="px-4 py-3">تاريخ الإرسال</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {responses.map((r) => {
              const a = r.answers;
              return (
                <tr key={r.id} className="text-slate-200">
                  <td className="px-4 py-3 font-semibold">{r.doctor_name}</td>
                  <td className="px-4 py-3">{a.usage || '—'}</td>
                  <td className="px-4 py-3">{a.monthly_cases || '—'}</td>
                  <td className="px-4 py-3 max-w-[220px] truncate">{a.value_cases?.join('، ') || '—'}</td>
                  <td className="px-4 py-3 max-w-[220px] truncate">{a.specifications?.join('، ') || '—'}</td>
                  <td className="px-4 py-3">{a.planning || '—'}</td>
                  <td className="px-4 py-3">{a.cooperation || '—'}</td>
                  <td className="px-4 py-3">{a.adoption || '—'}</td>
                  <td className="px-4 py-3 max-w-[260px] truncate">
                    {[a.delivery_notes, a.suggestions].filter(Boolean).join(' / ') || '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-400">
                    {new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' }).format(
                      new Date(r.submitted_at)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3 border-t border-slate-800 flex items-center justify-between">
        <button
          onClick={exportCSV}
          className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-900/20 px-3 py-2 text-sm text-emerald-300 hover:bg-emerald-900/40 transition"
        >
          <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          تصدير CSV
        </button>
        <span className="text-xs text-slate-500">{responses.length} إجابة</span>
      </div>
    </section>
  );
}
