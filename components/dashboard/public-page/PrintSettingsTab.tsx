'use client';

import React from 'react';
import {
  DEFAULT_CLINIC_RECEIPT_LABELS,
  PRINT_LOGO_ALIGNMENTS,
  PRINT_LOGO_SIZES,
  PRINT_FONT_FAMILIES,
  type ClinicReceiptLabels,
  type ClinicPrintConfig,
} from '@/lib/services/clinicPrintConfig';

type Props = {
  value: ClinicPrintConfig;
  saving: boolean;
  onChange: (value: ClinicPrintConfig) => void;
  onSave: () => void;
};

export default function PrintSettingsTab({ value, saving, onChange, onSave }: Props) {
  const receiptLabels = { ...DEFAULT_CLINIC_RECEIPT_LABELS, ...value.labels };
  const update = <K extends keyof ClinicPrintConfig>(key: K, next: ClinicPrintConfig[K]) => {
    onChange({ ...value, [key]: next });
  };
  const updateReceiptLabel = (key: keyof ClinicReceiptLabels, next: string) => {
    update('labels', { ...receiptLabels, [key]: next });
  };

  return (
    <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div>
        <h2 className="text-base font-bold text-white">تخصيص المطبوعات</h2>
        <p className="mt-1 text-sm text-slate-400">
          اختر شكل ترويسة الفاتورة وسند القبض والبيانات الظاهرة فيهما.
        </p>
        <p className="mt-2 text-sm text-slate-400">
          لتغيير شعار العيادة، انتقل إلى{' '}
          <a href="?tab=identity" className="font-semibold text-cyan-400 hover:text-cyan-300">
            تبويب الهوية وارفَع الشعار
          </a>
          .
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 p-4">
          <span>
            <span className="block text-sm font-medium text-slate-200">لون الترويسة</span>
            <span className="mt-1 block text-xs text-slate-500">{value.header_color}</span>
          </span>
          <input
            type="color"
            aria-label="لون الترويسة"
            value={value.header_color}
            onChange={(event) => update('header_color', event.target.value)}
            className="h-10 w-14 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </label>

        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">الخط</span>
          <select
            value={value.font_family}
            onChange={(event) => {
              const font = PRINT_FONT_FAMILIES.find((item) => item === event.target.value);
              if (font) update('font_family', font);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            {PRINT_FONT_FAMILIES.map((font) => <option key={font} value={font}>{font}</option>)}
          </select>
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">النص السفلي (التذييل)</span>
          <input
            type="text"
            value={value.footer_text}
            onChange={(event) => update('footer_text', event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </label>

        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">الرقم الضريبي</span>
          <input
            type="text"
            value={value.tax_number ?? ''}
            onChange={(event) => update('tax_number', event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </label>

        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">السجل التجاري</span>
          <input
            type="text"
            value={value.commercial_register ?? ''}
            onChange={(event) => update('commercial_register', event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </label>

        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">محاذاة الشعار</span>
          <select
            value={value.logo_align}
            onChange={(event) => {
              const align = PRINT_LOGO_ALIGNMENTS.find((item) => item === event.target.value);
              if (align) update('logo_align', align);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="right">يمين</option>
            <option value="center">وسط</option>
            <option value="left">يسار</option>
          </select>
        </label>

        <label className="block rounded-xl border border-slate-800 p-4">
          <span className="mb-2 block text-sm font-medium text-slate-200">حجم الشعار</span>
          <select
            value={value.logo_size}
            onChange={(event) => {
              const size = PRINT_LOGO_SIZES.find((item) => item === event.target.value);
              if (size) update('logo_size', size);
            }}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          >
            <option value="small">صغير</option>
            <option value="medium">متوسط</option>
            <option value="large">كبير</option>
          </select>
        </label>
      </div>

      <fieldset className="space-y-3 rounded-xl border border-slate-800 p-4">
        <legend className="px-1 text-sm font-medium text-slate-200">عناوين صفوف سند القبض</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {([
            ['name', 'عنوان صف الاسم'],
            ['service', 'عنوان صف الخدمة'],
            ['amount', 'عنوان صف المبلغ'],
            ['date', 'عنوان صف التاريخ'],
            ['receipt_number', 'عنوان صف رقم السند'],
            ['invoice_number', 'عنوان صف رقم الفاتورة'],
            ['remaining', 'عنوان صف المبلغ المتبقي'],
          ] as const).map(([key, label]) => (
            <label key={key} className="block rounded-xl border border-slate-800 p-4">
              <span className="mb-2 block text-sm font-medium text-slate-200">{label}</span>
              <input
                type="text"
                maxLength={100}
                value={receiptLabels[key]}
                onChange={(event) => updateReceiptLabel(key, event.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-slate-200">الحقول الظاهرة</legend>
        {([
          ['show_phone', 'إظهار الهاتف'],
          ['show_address', 'إظهار العنوان'],
          ['show_footer', 'إظهار التذييل'],
        ] as const).map(([key, label]) => (
          <label
            key={key}
            className="flex items-center justify-between rounded-xl border border-slate-800 px-4 py-3 text-sm text-slate-300"
          >
            <span>{label}</span>
            <input
              type="checkbox"
              checked={value[key]}
              onChange={(event) => update(key, event.target.checked)}
              className="h-4 w-4 accent-cyan-500"
            />
          </label>
        ))}
      </fieldset>

      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="rounded-full bg-gradient-to-l from-cyan-500 to-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition hover:shadow-[0_0_20px_rgba(34,211,238,0.35)] disabled:opacity-50"
      >
        {saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'}
      </button>
    </section>
  );
}
