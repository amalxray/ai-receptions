'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { AnimatePresence, motion } from 'framer-motion';
import { useClinicContext } from '@/lib/useClinicContext';
import { formatMoney as formatClinicMoney } from '@/lib/clinic/formatting';
import {
  getMedicalClientUploadId,
  startMedicalTusUpload,
} from '@/lib/services/medicalFileTusUpload';
import {
  detectFileCategory,
  inferMimeFromFilename,
  resolveUploadFileType,
} from '@/components/dashboard/patients/PatientMedicalFilesTab';
import PatientPdfPreviewButton, { isPdfMedicalFile } from '@/components/dashboard/patients/PatientPdfPreviewButton';
import {
  DEFAULT_CLINIC_RECEIPT_LABELS,
  DEFAULT_CLINIC_PRINT_CONFIG,
  PRINT_FONT_FAMILIES,
  PRINT_LOGO_ALIGNMENTS,
  PRINT_LOGO_SIZES,
  resolvePrintLogoUrl,
  type ClinicPrintConfig,
} from '@/lib/services/clinicPrintConfig';

/**
 * PHASE I — Unified patient financial + medical file panel.
 *
 * Reusable panel inside the patient page when a patient is selected.
 * Reads only; all mutations go through the authoritative RPCs
 * (issue_invoice / record_payment) and the medical-file upload route.
 *
 * B50 — the owner once saw the raw Postgres text
 * `insert or update on table "invoice_items" violates foreign key constraint
 * "invoice_items_clinic_id_service_id_fkey"` here. Two layers now prevent that:
 * the server maps catalog mismatches to a friendly Arabic code, and
 * `humanizePanelError` below is the last line of defence for any other route.
 */

/**
 * B50 — never render SQL at the owner. Anything that still looks like Postgres
 * (a constraint name, `violates`, a column error) becomes one clear sentence
 * plus the action that fixes it.
 */
function humanizePanelError(message: string, locale = 'ar'): string {
  if (!message) return locale === 'en' ? 'An unexpected error occurred. Please try again.' : 'حدث خطأ غير متوقع. أعد المحاولة.';
  if (/foreign key|violates|constraint|duplicate key|syntax error|column .* does not exist|relation .* does not exist/i.test(message)) {
    if (/service/i.test(message)) {
      return locale === 'en'
        ? "The selected service is not in this clinic's catalog. Refresh and select a catalog service, or enter a description manually."
        : 'الخدمة المختارة ليست ضمن كتالوج خدمات هذا المركز: حدّث الصفحة واختر الخدمة من قائمة الكتالوج، أو اكتب وصف البند يدويًا.';
    }
    return locale === 'en'
      ? 'The operation could not be saved because linked data conflicts. Reload the page and try again; contact support if it continues.'
      : 'تعذّر حفظ العملية بسبب تعارض في البيانات المرتبطة. أعد تحميل الصفحة ثم حاول مرة أخرى — ولو تكرر الخطأ فأبلغ الدعم.';
  }
  if (locale === 'en' && /[\u0600-\u06FF]/.test(message)) return 'An error occurred. Please try again.';
  return message;
}

type InvoiceRow = {
  id: string;
  invoice_number?: string | null;
  patient_id?: string | null;
  total?: number;
  total_amount?: number;
  total_due?: number;
  outstanding_amount?: number;
  invoiced_total?: number;
  paid_total?: number;
  balance_due?: number;
  paid_amount?: number;
  description?: string | null;
  status?: string;
  created_at?: string | null;
  currency?: string | null;
};

type PaymentRow = {
  id: string;
  invoice_id?: string | null;
  amount?: number;
  method?: string | null;
  status?: string;
  receipt_number?: string | null;
  created_at?: string | null;
  currency?: string | null;
};

type BalanceRow = {
  outstanding_amount?: number;
  credit_amount?: number;
  invoiced_total?: number;
  paid_total?: number;
  balance_due?: number;
};

type MedicalFileRow = {
  id: string;
  file_type?: string | null;
  mime_type?: string | null;
  original_filename?: string | null;
  size_bytes?: number | null;
  created_at?: string | null;
};

type ClinicPrintProfile = {
  logo_url: string | null;
  phone: string | null;
  address: string | null;
  print_config: ClinicPrintConfig;
};

type PrintDocumentBase = {
  clinicName: string | null;
  profile: ClinicPrintProfile;
  patientName: string | null;
};

type PrintDocumentData =
  | (PrintDocumentBase & {
      type: 'invoice';
      invoice: InvoiceRow;
      items: InvoiceItemRow[];
    })
  | (PrintDocumentBase & {
      type: 'receipt';
      invoice?: InvoiceRow;
      items: InvoiceItemRow[];
      payment: PaymentRow;
      remainingAmount: number | null;
    });

/** One billable row of the clinic catalog. */
type ServiceOption = {
  id: string;
  name: string;
  price?: number | null;
  price_min?: number | null;
  active?: boolean;
};

/** A draft invoice line (all numeric inputs stay strings while editing). */
type InvoiceLineDraft = {
  key: string;
  service_id: string;
  description: string;
  quantity: string;
  unit_price: string;
};

/** Line item as returned by GET /api/clinic/accounting/invoices/[id]. */
type InvoiceItemRow = {
  id: string;
  service_id?: string | null;
  description?: string | null;
  quantity: number | string;
  unit_price: number | string;
  line_total: number | string;
};

type Props = {
  patientId: string;
  patientName?: string | null;
};

const METHODS = ['cash', 'card', 'bank_transfer', 'insurance', 'other'] as const;
const methodLabel = (method: string | null | undefined, t: ReturnType<typeof useTranslations>) => {
  const key = method === 'cash' ? 'cash' : method === 'card' ? 'card' : method === 'bank_transfer' ? 'bankTransfer' : method === 'insurance' ? 'insurance' : method === 'other' ? 'other' : null;
  return key ? t(`patientFinancial.${key}`) : method ?? '—';
};

/** Minimal HTML escaping for values interpolated into the print document. */
const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function buildPrintHtml(data: PrintDocumentData, t: ReturnType<typeof useTranslations>, locale: string): string {
  const currency = data.invoice?.currency
    ?? (data.type === 'receipt' ? data.payment.currency : null)
    ?? 'ILS';
  const formatMoney = (amount: number) => formatClinicMoney(amount, currency, locale === 'en' ? 'en' : 'ar');
  const isReceipt = data.type === 'receipt';
  const printConfig = data.profile.print_config ?? DEFAULT_CLINIC_PRINT_CONFIG;
  const headerColor = /^#[0-9a-fA-F]{6}$/.test(printConfig.header_color)
    ? printConfig.header_color
    : DEFAULT_CLINIC_PRINT_CONFIG.header_color;
  const fontFamily = PRINT_FONT_FAMILIES.find((font) => font === printConfig.font_family)
    ?? DEFAULT_CLINIC_PRINT_CONFIG.font_family;
  const logoAlign = PRINT_LOGO_ALIGNMENTS.find((align) => align === printConfig.logo_align)
    ?? DEFAULT_CLINIC_PRINT_CONFIG.logo_align;
  const logoSize = PRINT_LOGO_SIZES.find((size) => size === printConfig.logo_size)
    ?? DEFAULT_CLINIC_PRINT_CONFIG.logo_size;
  const receiptLabels = { ...DEFAULT_CLINIC_RECEIPT_LABELS, ...printConfig.labels };
  const title = isReceipt
    ? t('patientFinancial.receipt')
    : `${t('patientFinancial.invoiceFallback')} ${data.invoice.invoice_number ?? ''}`.trim();
  const logoUrl = resolvePrintLogoUrl(data.profile.logo_url, window.location.origin);
  const logo = logoUrl
    ? `<img class="logo logo-${logoSize}" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(t('patientFinancial.clinicLogo', { name: data.clinicName ?? t('patientFinancial.clinic') }))}">`
    : '';
  const clinicDetails = [
    printConfig.show_phone && data.profile.phone
      ? `<span>${escapeHtml(t('patientFinancial.phone'))} ${escapeHtml(data.profile.phone)}</span>`
      : '',
    printConfig.show_address && data.profile.address
      ? `<span>${escapeHtml(data.profile.address)}</span>`
      : '',
    printConfig.tax_number?.trim()
      ? `<span>${escapeHtml(t('patientFinancial.taxNumber'))} ${escapeHtml(printConfig.tax_number.trim())}</span>`
      : '',
    printConfig.commercial_register?.trim()
      ? `<span>${escapeHtml(t('patientFinancial.commercialRegister'))} ${escapeHtml(printConfig.commercial_register.trim())}</span>`
      : '',
  ].filter(Boolean).join('<span class="contact-separator">•</span>');
  const header = `
    <header class="clinic-header logo-align-${logoAlign}">
      ${logo}
      <div class="clinic-details">
        <div class="clinic-name">${escapeHtml(data.clinicName ?? t('patientFinancial.clinic'))}</div>
        ${clinicDetails ? `<div class="clinic-contact">${clinicDetails}</div>` : ''}
      </div>
    </header>
    <div class="header-rule"></div>`;
  const receiptHeader = `
    <header class="receipt-clinic-header">${logo}</header>
    <div class="header-rule"></div>`;

  let body: string;
  if (isReceipt) {
    const payment = data.payment;
    const date = payment.created_at ? new Date(payment.created_at).toLocaleDateString('en-GB') : '—';
    const method = methodLabel(payment.method, t);
    const amount = formatMoney(Number(payment.amount ?? 0));
    const remaining = data.remainingAmount;
    const services = data.items
      .map((item) => item.description?.trim())
      .filter((description): description is string => Boolean(description))
      .join(locale === 'en' ? ', ' : '، ')
      || data.invoice?.description?.trim()
      || (data.invoice ? t('patientFinancial.invoiceServices', { number: data.invoice.invoice_number ?? data.invoice.id.slice(0, 8) }) : t('patientFinancial.clinicServices'));
    const invoiceNumber = data.invoice
      ? data.invoice.invoice_number ?? data.invoice.id.slice(0, 8)
      : '—';
    body = `
      <h1 class="receipt-title">${title}</h1>
      <h2 class="receipt-table-title">${escapeHtml(t('patientFinancial.receiptDetails'))}</h2>
      <table class="receipt-details">
        <tbody>
          <tr><th>${escapeHtml(receiptLabels.name)}</th><td>${escapeHtml(data.patientName ?? '—')}</td></tr>
          <tr><th>${escapeHtml(receiptLabels.service)}</th><td>${escapeHtml(services)}</td></tr>
          <tr class="receipt-amount-row"><th>${escapeHtml(receiptLabels.amount)}</th><td><span class="receipt-amount">${escapeHtml(amount)} — ${escapeHtml(method)}</span></td></tr>
          <tr><th>${escapeHtml(receiptLabels.date)}</th><td>${escapeHtml(date)}</td></tr>
          <tr><th>${escapeHtml(receiptLabels.receipt_number)}</th><td>${escapeHtml(payment.receipt_number ?? '—')}</td></tr>
          <tr><th>${escapeHtml(receiptLabels.invoice_number)}</th><td>${escapeHtml(invoiceNumber)}</td></tr>
          ${remaining !== null && Number.isFinite(remaining) && remaining > 0
            ? `<tr><th>${escapeHtml(receiptLabels.remaining)}</th><td>${escapeHtml(formatMoney(remaining))}</td></tr>`
            : ''}
        </tbody>
      </table>
      <div class="receipt-signature-rule"></div>
      <div class="receipt-signatures">
        <div class="clinic-signature">
          <div class="stamp-space"></div>
          <span class="signature-label">${escapeHtml(t('patientFinancial.clinicSignature'))}</span>
        </div>
      </div>`;
  } else {
    const invoice = data.invoice;
    const total = Number(invoice.total_amount ?? invoice.total ?? invoice.total_due ?? 0);
    const date = invoice.created_at ? new Date(invoice.created_at).toLocaleDateString(locale) : '—';
    const status = invoiceStatusLabel(invoice.status, t);
    const items = data.items ?? [];
    const itemRows = items.map((item) => `
      <tr>
        <td>${escapeHtml(item.description ?? '—')}</td>
        <td>${Number(item.quantity)}</td>
        <td>${escapeHtml(formatMoney(Number(item.unit_price)))}</td>
        <td>${escapeHtml(formatMoney(Number(item.line_total)))}</td>
      </tr>`).join('');
    body = `
      <h1>${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(t('patientFinancial.serviceInvoice'))}</p>
      <table class="details">
        <tr><th>${escapeHtml(t('patientFinancial.patient'))}</th><td>${escapeHtml(data.patientName ?? '')}</td></tr>
        <tr><th>${escapeHtml(t('patientFinancial.invoiceNumber'))}</th><td>${escapeHtml(invoice.invoice_number ?? invoice.id.slice(0, 8))}</td></tr>
        <tr><th>${escapeHtml(t('patientFinancial.date'))}</th><td>${escapeHtml(date)}</td></tr>
        <tr><th>${escapeHtml(t('patientFinancial.status'))}</th><td>${escapeHtml(status)}</td></tr>
      </table>
      ${items.length
        ? `<table class="items">
            <thead><tr><th>${escapeHtml(t('patientFinancial.service'))}</th><th>${escapeHtml(t('patientFinancial.quantity'))}</th><th>${escapeHtml(t('patientFinancial.price'))}</th><th>${escapeHtml(t('patientFinancial.total'))}</th></tr></thead>
            <tbody>${itemRows}
              <tr class="total-row"><td colspan="3">${escapeHtml(t('patientFinancial.total'))}</td><td>${escapeHtml(formatMoney(total))}</td></tr>
            </tbody>
          </table>`
        : `<table class="items">
            <tr><th>${escapeHtml(t('patientFinancial.service'))}</th><td>${escapeHtml(t('patientFinancial.clinicInvoiceRecord'))}</td></tr>
            <tr class="total-row"><th>${escapeHtml(t('patientFinancial.total'))}</th><td>${escapeHtml(formatMoney(total))}</td></tr>
          </table>`}
      `;
  }

  const issuerDetails = [
    data.clinicName?.trim(),
    printConfig.show_phone ? data.profile.phone?.trim() : null,
  ].filter(Boolean).join(' — ');
  const receiptFooterText = t('patientFinancial.issuedBy', { issuer: issuerDetails || t('patientFinancial.clinic') });
  const footerText = isReceipt
    ? receiptFooterText
    : typeof printConfig.footer_text === 'string'
      ? printConfig.footer_text
      : DEFAULT_CLINIC_PRINT_CONFIG.footer_text;
  const footer = printConfig.show_footer
    ? `<p class="footer">${escapeHtml(footerText)}</p>`
    : '';
  const printContent = isReceipt
    ? `<div class="receipt-document">${receiptHeader}${body}${footer}</div>`
    : `${header}${body}${footer}`;
  return `<!doctype html>
<html lang="${locale}" dir="${locale === 'en' ? 'ltr' : 'rtl'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Tajawal:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; color: #172033; background: #fff; font-family: '${fontFamily}', Arial, sans-serif; }
    .paper { max-width: 720px; margin: 0 auto; }
    .clinic-header { min-height: 84px; display: flex; align-items: center; gap: 18px; }
    .clinic-header.logo-align-left { flex-direction: row-reverse; }
    .clinic-header.logo-align-center { flex-direction: column; justify-content: center; gap: 8px; padding: 8px 0; text-align: center; }
    .logo { width: auto; object-fit: contain; }
    .logo-small { max-width: 100px; max-height: 48px; }
    .logo-medium { max-width: 130px; max-height: 72px; }
    .logo-large { max-width: 180px; max-height: 96px; }
    .clinic-details { flex: 1; }
    .clinic-header.logo-align-center .clinic-details { flex: none; }
    .clinic-name { color: ${headerColor}; font-size: 23px; font-weight: 700; }
    .clinic-contact { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 7px; color: #526078; font-size: 12px; }
    .clinic-header.logo-align-center .clinic-contact { justify-content: center; }
    .contact-separator { color: #a4aec0; }
    .header-rule { height: 3px; margin: 14px 0 22px; background: ${headerColor}; border-radius: 2px; }
    h1 { margin: 0 0 6px; color: ${headerColor}; font-size: 22px; }
    .paper.receipt-paper { max-width: 800px; }
    .receipt-document { padding: 30px; border: 1px solid #d1d5db; border-radius: 8px; }
    .receipt-clinic-header { display: flex; align-items: flex-start; justify-content: center; }
    .receipt-clinic-header .logo-small { max-width: 130px; max-height: 50px; }
    .receipt-clinic-header .logo-medium { max-width: 180px; max-height: 80px; }
    .receipt-clinic-header .logo-large { max-width: 240px; max-height: 120px; }
    .receipt-document .header-rule { height: 0; border-bottom: 2px solid ${headerColor}; background: transparent; border-radius: 0; }
    .receipt-title { margin: 20px 0; color: ${headerColor}; font-size: 24px; font-weight: 700; text-align: center; }
    .receipt-table-title { margin: 0; color: ${headerColor}; font-size: 15px; font-weight: 700; text-align: right; }
    .receipt-details { width: 100%; margin: 20px 0; border-collapse: collapse; }
    .receipt-details th, .receipt-details td { padding: 10px 15px; border: 0; border-bottom: 1px solid #e5e7eb; font-size: 15px; text-align: right; }
    .receipt-details th { width: 35%; background-color: #f3f4f6; color: ${headerColor}; font-weight: 700; }
    .receipt-details td { width: 65%; background: #fff; }
    .receipt-details .receipt-amount-row th, .receipt-details .receipt-amount-row td { background: #fef9c3; }
    .receipt-amount { color: ${headerColor}; font-size: 18px; font-weight: 700; }
    .receipt-signature-rule { margin-top: 24px; border-top: 1px solid #e5e7eb; }
    .receipt-signatures { display: flex; justify-content: center; margin-top: 20px; }
    .clinic-signature { width: 260px; text-align: center; }
    .stamp-space { min-height: 60px; border-bottom: 1px solid #738099; }
    .signature-label { display: block; margin-top: 8px; font-size: 13px; }
    .subtitle { margin: 0 0 16px; color: #64748b; font-size: 12px; }
    table { width: 100%; margin-top: 12px; border-collapse: collapse; }
    th, td { padding: 10px 12px; border: 1px solid ${headerColor}; text-align: right; font-size: 14px; }
    th { width: 30%; background: #f1f5fb; font-weight: 600; }
    .items thead th { background: #e8eef9; }
    .total-row td, .total-row th { background: #f1f5fb; font-weight: 700; }
    .amount { color: ${headerColor}; font-size: 18px; font-weight: 700; }
    .signature { display: flex; align-items: end; gap: 16px; margin-top: 56px; font-size: 13px; }
    .signature-line { width: 190px; border-bottom: 1px solid #738099; }
    .footer { margin-top: 32px; color: #64748b; font-size: 11px; text-align: center; }
    .receipt-document .footer { margin-top: 24px; font-size: 12px; }
    @media print {
      body { padding: 0; }
      .paper { max-width: none; }
      tr, .clinic-header { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <main class="paper${isReceipt ? ' receipt-paper' : ''}">
    ${printContent}
  </main>
  <script>
    window.onload = function () {
      var images = Array.prototype.slice.call(document.images);
      var assetsReady = images.map(function (image) {
        if (image.complete) return Promise.resolve();
        return new Promise(function (resolve) {
          image.onload = resolve;
          image.onerror = resolve;
        });
      });
      if (document.fonts && document.fonts.ready) assetsReady.push(document.fonts.ready);
      Promise.all(assetsReady).then(function () {
        setTimeout(function () { window.print(); }, 250);
      });
    };
  <\/script>
</body>
</html>`;
}

/** Strict UUID v4-shape guard — invoice ids must be UUIDs before hitting the RPC. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const normalizeStatusValue = (value?: string | null) => String(value ?? '').trim().toLowerCase();

const isVoidedStatus = (value?: string | null) => {
  const normalized = normalizeStatusValue(value);
  return ['voided', 'cancelled', 'canceled', 'ملغاة', 'ملغية', 'ملغي', 'ملغى'].includes(normalized);
};

const invoiceStatusLabel = (value: string | undefined | null, t: ReturnType<typeof useTranslations>): string => {
  const normalized = normalizeStatusValue(value);
  if (isVoidedStatus(value)) return t('patientFinancial.voided');
  if (normalized === 'paid') return t('patientFinancial.paid');
  if (normalized === 'partially_paid') return t('patientFinancial.partiallyPaid');
  return t('patientFinancial.unpaid');
};

export default function PatientFinancialFilesPanel({ patientId, patientName }: Props) {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const { clinicId, authHeaders, clinicName } = useClinicContext();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [files, setFiles] = useState<MedicalFileRow[]>([]);
  const [filesCursor, setFilesCursor] = useState<{ created_at: string; id: string } | null>(null);
  const [loadingMoreFiles, setLoadingMoreFiles] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Line-item invoicing: the patient must see WHAT they paid for, so an invoice
  // is built from catalog services (service_id + quantity + unit_price) rather
  // than one free-text line.
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [invLines, setInvLines] = useState<InvoiceLineDraft[]>([
    { key: 'l1', service_id: '', description: '', quantity: '1', unit_price: '' },
  ]);

  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'insurance' | 'other'>('cash');
  const [payDate, setPayDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  // Void + reissue — the RPC (void_invoice) keeps the invoice numbered with
  // status 'voided'; correction happens by issuing a NEW invoice (reissue).
  const [voidingInvoice, setVoidingInvoice] = useState<InvoiceRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidingPayment, setVoidingPayment] = useState<PaymentRow | null>(null);
  const [paymentVoidReason, setPaymentVoidReason] = useState('');
  const [paymentVoidBusy, setPaymentVoidBusy] = useState(false);
  const [paymentVoidError, setPaymentVoidError] = useState<string | null>(null);
  const [reissueFrom, setReissueFrom] = useState<string | null>(null);
  const [reissueBusy, setReissueBusy] = useState(false);

  const [uploadBusy, setUploadBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelTusUploadRef = useRef<(() => void) | null>(null);

  // ── Invoice line helpers ─────────────────────────────────────────────────
  const serviceName = (serviceId: string): string =>
    services.find((s) => s.id === serviceId)?.name ?? '';

  const addLine = () => {
    setInvLines((prev) => [
      ...prev,
      { key: `l${Date.now()}`, service_id: '', description: '', quantity: '1', unit_price: '' },
    ]);
  };

  const removeLine = (key: string) => {
    setInvLines((prev) => (prev.length === 1 ? prev : prev.filter((line) => line.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<InvoiceLineDraft>) => {
    setInvLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  /** Picking a catalog service prefills its price (editable, e.g. discounts). */
  const pickService = (key: string, serviceId: string) => {
    const service = services.find((s) => s.id === serviceId);
    const suggested = service?.price ?? service?.price_min ?? null;
    updateLine(key, {
      service_id: serviceId,
      description: service?.name ?? '',
      unit_price: suggested != null && Number(suggested) > 0 ? String(suggested) : '',
    });
  };

  const draftTotal = invLines.reduce((sum, line) => {
    const quantity = Number(line.quantity);
    const price = Number(line.unit_price);
    if (!Number.isFinite(quantity) || !Number.isFinite(price) || quantity <= 0 || price <= 0) return sum;
    return sum + quantity * price;
  }, 0);

  const loadInvoices = useCallback(async () => {
    if (!clinicId) return;
    const headers = await authHeaders();
    const response = await fetch(
      `/api/clinic/accounting/invoices?clinic_id=${clinicId}&patient_id=${patientId}`,
      { headers }
    );
    const payload = await response.json();
    if (!response.ok) throw new Error(t('patientFinancial.loadInvoicesFailed'));
    const invoicesList: InvoiceRow[] = (payload.data ?? []).map((row: Record<string, unknown>) => ({
      ...row,
      id: String(row.invoice_id ?? row.id ?? ''),
    })).filter((row: InvoiceRow) => UUID_RE.test(row.id));
    setInvoices(invoicesList);
  }, [clinicId, patientId, authHeaders]);

  const loadBalances = useCallback(async () => {
    if (!clinicId) return;
    const headers = await authHeaders();
    const response = await fetch(
      `/api/clinic/accounting/balances?clinic_id=${clinicId}&patient_id=${patientId}`,
      { headers }
    );
    const payload = await response.json();
    if (!response.ok) throw new Error(t('patientFinancial.loadBalanceFailed'));
    setBalances(payload.data ?? []);
  }, [clinicId, patientId, authHeaders]);

  const loadAll = useCallback(async () => {
    if (!clinicId) return;
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const [invRes, payRes, balRes, fileRes, svcRes] = await Promise.all([
        fetch(`/api/clinic/accounting/invoices?clinic_id=${clinicId}&patient_id=${patientId}`, { headers }),
        fetch(`/api/clinic/accounting/payments?clinic_id=${clinicId}&patient_id=${patientId}`, { headers }),
        fetch(`/api/clinic/accounting/balances?clinic_id=${clinicId}&patient_id=${patientId}`, { headers }),
        fetch(`/api/clinic/medical-files/list?clinic_id=${clinicId}&patient_id=${patientId}&limit=50`, { headers }),
        // Catalog for the invoice line items. A failure here must not break the
        // panel: free-text lines stay available as a fallback.
        fetch(`/api/clinic/services?clinic_id=${clinicId}`, { headers }),
      ]);
      const inv = await invRes.json();
      const pay = await payRes.json();
      const bal = await balRes.json();
      const fl = await fileRes.json();
      if (!invRes.ok) throw new Error(t('patientFinancial.loadInvoicesFailed'));
      if (!payRes.ok) throw new Error(t('patientFinancial.loadPaymentsFailed'));
      if (!balRes.ok) throw new Error(t('patientFinancial.loadBalanceFailed'));
      if (!fileRes.ok) throw new Error(t('patientFinancial.loadFilesFailed'));
      if (svcRes.ok) {
        const svc = await svcRes.json();
        setServices(
          ((svc.data ?? []) as ServiceOption[]).filter((s) => s.active !== false)
        );
      }

      const invoicesList: InvoiceRow[] = (inv.data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        // invoice_balances exposes `invoice_id` (not `id`) — normalize so every
        // row carries a real UUID. Prevents "invalid input syntax for type uuid"
        // when recording a payment against an invoice.
        id: String(r.invoice_id ?? r.id ?? ''),
      })).filter((r: InvoiceRow) => UUID_RE.test(r.id));
      const invoiceIds = new Set(invoicesList.map((r) => r.id));
      const paymentsList = (pay.data ?? []).filter((p: PaymentRow) => p.invoice_id && invoiceIds.has(p.invoice_id));

      setInvoices(invoicesList);
      setPayments(paymentsList);
      setBalances(bal.data ?? []);
      setFiles(fl.data ?? []);
      setFilesCursor(fl.next_cursor ?? null);
    } catch (err) {
      setError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.loadDataFailed'), locale));
    } finally {
      setLoading(false);
    }
  }, [clinicId, patientId, authHeaders]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, patientId]);

  useEffect(() => () => {
    cancelTusUploadRef.current?.();
    cancelTusUploadRef.current = null;
  }, []);

  const loadMoreMedicalFiles = async () => {
    if (!clinicId || !filesCursor || loadingMoreFiles) return;
    setLoadingMoreFiles(true);
    try {
      const headers = await authHeaders();
      const params = new URLSearchParams({
        clinic_id: clinicId,
        patient_id: patientId,
        limit: '50',
        cursor_created_at: filesCursor.created_at,
        cursor_id: filesCursor.id,
      });
      const response = await fetch(`/api/clinic/medical-files/list?${params.toString()}`, { headers });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(t('patientFinancial.loadMoreFilesFailed'));
      setFiles((previous) => [...previous, ...(payload?.data ?? [])]);
      setFilesCursor(payload?.next_cursor ?? null);
    } catch (loadError) {
      setActionError(humanizePanelError(loadError instanceof Error ? loadError.message : t('patientFinancial.loadMoreFilesFailed'), locale));
    } finally {
      setLoadingMoreFiles(false);
    }
  };

  const openFile = useCallback(
    async (fileId: string) => {
      if (!clinicId) return;
      try {
        const headers = await authHeaders();
        const res = await fetch(`/api/clinic/medical-files/${fileId}?clinic_id=${clinicId}`, { headers });
        const json = await res.json();
        if (!res.ok) throw new Error(t('patientFinancial.openFileFailed'));
        window.open(json.data.signed_url, '_blank', 'noopener,noreferrer');
      } catch (err) {
        setActionError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.openFileFailed'), locale));
      }
    },
    [clinicId, authHeaders]
  );

  const issueInvoice = async () => {
    if (!clinicId) return;
    // Only complete lines are billable: a catalog pick OR a free-text label,
    // plus a positive amount. `service_id` links the line to the catalog.
    const items = invLines
      .map((line) => ({
        service_id: line.service_id || null,
        description: line.description.trim() || serviceName(line.service_id),
        quantity: Number(line.quantity),
        unit_price: Number(line.unit_price),
      }))
      .filter(
        (item) =>
          Boolean(item.description) &&
          Number.isFinite(item.quantity) && item.quantity > 0 &&
          Number.isFinite(item.unit_price) && item.unit_price > 0
      );

    if (items.length === 0) {
      setActionError(t('patientFinancial.atLeastOneItem'));
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/clinic/accounting/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          clinic_id: clinicId,
          patient_id: patientId,
          items,
          notes: reissueFrom ? `إعادة إصدار من: ${reissueFrom}` : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(t('patientFinancial.issueInvoiceFailed'));
      setActionSuccess(t('patientFinancial.invoiceIssued', { details: json.data?.invoiceNumber ? ` (${json.data.invoiceNumber})` : '', count: items.length }));
      setShowInvoiceForm(false);
      setInvLines([{ key: 'l1', service_id: '', description: '', quantity: '1', unit_price: '' }]);
      setReissueFrom(null);
      const refreshResults = await Promise.allSettled([loadInvoices(), loadBalances()]);
      const failedRefresh = refreshResults.find((result) => result.status === 'rejected');
      if (failedRefresh?.status === 'rejected') {
        setError(humanizePanelError(
          failedRefresh.reason instanceof Error ? failedRefresh.reason.message : t('patientFinancial.refreshInvoiceFailed'), locale
        ));
      }
    } catch (err) {
      // B50 — the API answers with Arabic now; this guards any legacy path.
      setActionError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.genericError'), locale));
    } finally {
      setSubmitting(false);
    }
  };

  /** Opens the void dialog (reason required — matches the RPC contract). */
  const openVoidDialog = (inv: InvoiceRow) => {
    setVoidingInvoice(inv);
    setVoidReason('');
    setVoidError(null);
  };

  const openPaymentVoidDialog = (pay: PaymentRow) => {
    setVoidingPayment(pay);
    setPaymentVoidReason('');
    setPaymentVoidError(null);
  };

  /** POSTs to the existing void API (RPC void_invoice + audit log server-side). */
  const confirmVoid = async () => {
    if (!clinicId || !voidingInvoice) return;
    if (!voidReason.trim()) {
      setVoidError(t('patientFinancial.voidReasonRequired'));
      return;
    }
    setVoidBusy(true);
    setVoidError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/accounting/invoices/${voidingInvoice.id}/void?clinic_id=${clinicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(t('patientFinancial.voidInvoiceFailed'));
      setActionSuccess(t('patientFinancial.invoiceVoided', { number: voidingInvoice.invoice_number ?? '' }));
      setVoidingInvoice(null);
      await loadAll();
    } catch (err) {
      setVoidError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.genericError'), locale));
    } finally {
      setVoidBusy(false);
    }
  };

  const confirmPaymentVoid = async () => {
    if (!clinicId || !voidingPayment) return;
    if (!paymentVoidReason.trim()) {
      setPaymentVoidError(t('patientFinancial.voidPaymentReasonRequired'));
      return;
    }
    setPaymentVoidBusy(true);
    setPaymentVoidError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/accounting/payments/${voidingPayment.id}/void?clinic_id=${clinicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ reason: paymentVoidReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(t('patientFinancial.voidPaymentFailed'));
      setActionSuccess(t('patientFinancial.paymentVoided', { number: voidingPayment.receipt_number ?? '' }));
      setVoidingPayment(null);
      await loadAll();
    } catch (err) {
      setPaymentVoidError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.genericError'), locale));
    } finally {
      setPaymentVoidBusy(false);
    }
  };

  /** Prefills the invoice form from a voided invoice — amount stays editable. */
  const startReissue = async (inv: InvoiceRow) => {
    if (!clinicId) return;
    setReissueBusy(true);
    setActionError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/accounting/invoices/${inv.id}?clinic_id=${clinicId}`, { headers });
      const json = await res.json();
      const items = Array.isArray(json?.data?.items) ? (json.data.items as InvoiceItemRow[]) : [];
      // Prefill the line builder with the VOIDED invoice's own lines — the
      // correction usually keeps the services and changes amounts.
      const prefilled: InvoiceLineDraft[] = items.length > 0
        ? items.map((item, index) => ({
            key: `r${index}`,
            service_id: item.service_id ?? '',
            description: item.description ?? '',
            quantity: String(Number(item.quantity) || 1),
            unit_price: String(Number(item.unit_price) || ''),
          }))
        : [{ key: 'r0', service_id: '', description: '', quantity: '1', unit_price: String(Number(inv.total_amount ?? inv.total ?? 0) || '') }];
      setReissueFrom(inv.invoice_number ?? null);
      setInvLines(prefilled);
      setShowInvoiceForm(true);
      setActionSuccess(t('patientFinancial.reissueFrom', { number: inv.invoice_number ?? '' }));
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setActionError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.prepareReissueFailed'), locale));
    } finally {
      setReissueBusy(false);
    }
  };

  const recordPayment = async () => {
    if (!clinicId) return;
    const amount = Number(payAmount);
    if (!payInvoiceId || !Number.isFinite(amount) || amount <= 0) {
      setActionError(t('patientFinancial.chooseInvoiceAmount'));
      return;
    }
    if (!UUID_RE.test(payInvoiceId)) {
      setActionError(t('patientFinancial.invalidInvoice'));
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/clinic/accounting/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          clinic_id: clinicId,
          invoice_id: payInvoiceId,
          amount,
          method: payMethod,
          payment_date: payDate ? new Date(`${payDate}T12:00:00`).toISOString() : null,
          idempotency_key: crypto.randomUUID(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(t('patientFinancial.recordPaymentFailed'));
      setActionSuccess(t('patientFinancial.paymentRecorded', { details: json.data?.receiptNumber ? ` (${json.data.receiptNumber})` : '' }));
      setShowPaymentForm(false);
      setPayAmount('');
      setPayDate(new Date().toISOString().split('T')[0]);
      await loadAll();
    } catch (err) {
      setActionError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.genericError'), locale));
    } finally {
      setSubmitting(false);
    }
  };

  const uploadFile = async (file: File) => {
    if (!clinicId) return;
    setUploadBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const originalMimeType = file.type || inferMimeFromFilename(file.name);
      const category = detectFileCategory(file.type, file.name, originalMimeType);
      // Preserve the exact selected patient attachment, including image bytes.
      const fileToUpload = file;
      const mimeType = fileToUpload.type || inferMimeFromFilename(fileToUpload.name);
      const fileType = resolveUploadFileType(category, fileToUpload.name, mimeType);
      const headers = await authHeaders();
      const clientUploadId = await getMedicalClientUploadId(clinicId, patientId, fileToUpload, 'patient-financial');

      const startRes = await fetch('/api/clinic/medical-files/upload-start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          clinic_id: clinicId,
          patient_id: patientId,
          client_upload_id: clientUploadId,
          filename: fileToUpload.name,
          mime_type: mimeType,
          size_bytes: fileToUpload.size,
          file_type: fileType,
          medical_category: category,
        }),
      });
      const startJson = await startRes.json().catch(() => null);
      if (!startRes.ok || !startJson?.data?.storage_path) {
        throw new Error(t('patientFinancial.uploadSessionFailed'));
      }

      const { storage_path, file_type: confirmedFileType } = startJson.data;
      if (startJson.data.already_confirmed) {
        setActionSuccess(t('patientFinancial.fileAlreadySaved'));
        await loadAll();
        return;
      }

      if (startJson.data.upload_required !== false) {
        const tusUpload = startMedicalTusUpload({
          file: fileToUpload,
          endpoint: String(startJson.data.resumable_endpoint ?? ''),
          signatureToken: String(startJson.data.token ?? ''),
          storagePath: String(storage_path),
          clientUploadId: String(startJson.data.client_upload_id ?? clientUploadId),
          onProgress: () => {},
        });
        cancelTusUploadRef.current = tusUpload.cancel;
        await tusUpload.promise;
        cancelTusUploadRef.current = null;
      }

      const confirmRes = await fetch('/api/clinic/medical-files/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          clinic_id: clinicId,
          patient_id: patientId,
          storage_path,
          mime_type: mimeType,
          size_bytes: fileToUpload.size,
          filename: fileToUpload.name,
          file_type: confirmedFileType || fileType,
        }),
      });
      const confirmJson = await confirmRes.json().catch(() => null);
      if (!confirmRes.ok || !confirmJson?.data) {
        throw new Error(t('patientFinancial.fileUploadFailed'));
      }

      setActionSuccess(t('patientFinancial.fileSaved'));
      await loadAll();
    } catch (err) {
      setActionError(humanizePanelError(err instanceof Error ? err.message : t('patientFinancial.fileUploadFailed'), locale));
    } finally {
      cancelTusUploadRef.current = null;
      setUploadBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const openPrintWindow = () => {
    const printWindow = window.open('', '_blank', 'width=760,height=800');
    if (!printWindow) setActionError(t('patientFinancial.printPopupBlocked'));
    return printWindow;
  };

  const loadClinicPrintProfile = async (): Promise<ClinicPrintProfile> => {
    if (!clinicId) throw new Error(t('patientFinancial.clinicNotResolved'));
    const headers = await authHeaders();
    const res = await fetch(`/api/clinic/print-profile?clinic_id=${encodeURIComponent(clinicId)}`, {
      headers,
      cache: 'no-store',
    });
    const json = await res.json().catch(() => null) as
      | { data?: ClinicPrintProfile; error?: string }
      | null;
    if (!res.ok || !json?.data) {
      throw new Error(t('patientFinancial.clinicHeaderFailed'));
    }
    return json.data;
  };

  const writePrintDocument = (printWindow: Window, data: PrintDocumentData) => {
    printWindow.document.open();
    printWindow.document.write(buildPrintHtml(data, t, locale));
    printWindow.document.close();
  };

  const printInvoice = async (inv: InvoiceRow) => {
    setActionError(null);
    const printWindow = openPrintWindow();
    if (!printWindow) return;
    try {
      const profile = await loadClinicPrintProfile();
      let items: InvoiceItemRow[] = [];
      if (clinicId && inv.id) {
        const headers = await authHeaders();
        const res = await fetch(`/api/clinic/accounting/invoices/${inv.id}?clinic_id=${clinicId}`, { headers });
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          setActionError(t('patientFinancial.invoiceItemsFailed'));
        } else {
          items = (json?.data?.items ?? []) as InvoiceItemRow[];
        }
      }
      writePrintDocument(printWindow, {
        type: 'invoice',
        clinicName,
        profile,
        patientName: patientName ?? null,
        invoice: inv,
        items,
      });
    } catch (err) {
      printWindow.close();
      setActionError(err instanceof Error ? err.message : t('patientFinancial.prepareInvoicePrintFailed'));
    }
  };

  const printPaymentReceipt = async (payment: PaymentRow) => {
    setActionError(null);
    const printWindow = openPrintWindow();
    if (!printWindow) return;
    try {
      const profile = await loadClinicPrintProfile();
      let invoice = invoices.find((row) => row.id === payment.invoice_id);
      let items: InvoiceItemRow[] = [];
      if (payment.invoice_id && clinicId) {
        try {
          const headers = await authHeaders();
          const res = await fetch(
            `/api/clinic/accounting/invoices/${encodeURIComponent(payment.invoice_id)}?clinic_id=${encodeURIComponent(clinicId)}`,
            { headers },
          );
          const json = await res.json().catch(() => null);
          if (res.ok && json?.data) {
            invoice = invoice ?? json.data as InvoiceRow;
            items = Array.isArray(json.data.items) ? json.data.items as InvoiceItemRow[] : [];
          } else {
            setActionError(t('patientFinancial.invoiceServicesFailed'));
          }
        } catch {
          setActionError(t('patientFinancial.invoiceServicesFailed'));
        }
      }
      let remainingAmount: number | null = null;
      if (invoice) {
        const invoiceTotal = Number(
          invoice.total_amount ?? invoice.total ?? invoice.invoiced_total ?? invoice.total_due ?? 0
        );
        const paidTotal = payments
          .filter((row) => row.invoice_id === invoice.id && !isVoidedStatus(row.status))
          .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
        const remaining = invoice.balance_due ?? invoice.outstanding_amount;
        remainingAmount = Math.max(0, Number(remaining ?? invoiceTotal - paidTotal));
      }
      writePrintDocument(printWindow, {
        type: 'receipt',
        clinicName,
        profile,
        patientName: patientName ?? null,
        invoice,
        items,
        payment,
        remainingAmount,
      });
    } catch (err) {
      printWindow.close();
      setActionError(err instanceof Error ? err.message : t('patientFinancial.prepareReceiptFailed'));
    }
  };

  const invoiceTotal = useMemo(() => {
    const g = (r: InvoiceRow) => Number(r.total_amount ?? r.total ?? r.total_due ?? r.balance_due ?? 0);
    return invoices.filter((r) => !isVoidedStatus(r.status)).reduce((s, r) => s + g(r), 0);
  }, [invoices]);

  const paymentTotal = useMemo(
    () => payments.filter((p) => !isVoidedStatus(p.status)).reduce((s, p) => s + Number(p.amount ?? 0), 0),
    [payments]
  );

  const outstandingBalance = useMemo(() => {
    const fromView = Number(balances[0]?.outstanding_amount ?? balances[0]?.balance_due ?? 0);
    return Number.isFinite(fromView) ? fromView : Math.max(invoiceTotal - paymentTotal, 0);
  }, [balances, invoiceTotal, paymentTotal]);

  const creditBalance = useMemo(() => Number(balances[0]?.credit_amount ?? 0), [balances]);

  const primaryBalance = useMemo(() => {
    if (creditBalance > 0) return { kind: 'credit', label: 'رصيد زائد', value: `+${creditBalance.toFixed(2)}` };
    if (outstandingBalance > 0) return { kind: 'due', label: 'الرصيد المتبقي', value: outstandingBalance.toFixed(2) };
    return { kind: 'zero', label: 'الرصيد المتبقي', value: '0.00' };
  }, [creditBalance, outstandingBalance]);

  if (loading) {
    return (
      <div className="mt-6 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div key={key} className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="h-3 w-20 rounded bg-slate-700" />
              <div className="mt-3 h-6 w-24 rounded bg-slate-700" />
            </div>
          ))}
        </div>
      </div>
    );
  }
return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-white">{t('patientFinancial.panelTitle')} {patientName ? `— ${patientName}` : ''}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowInvoiceForm((v) => !v)}
            className="rounded-full bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30"
          >
            {t('patientFinancial.issueInvoice')}
          </button>
          <button
            type="button"
            onClick={() => setShowPaymentForm((v) => !v)}
            className="rounded-full bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
          >
            {t('patientFinancial.addPayment')}
          </button>
          <label
            className={`cursor-pointer rounded-full bg-violet-500/20 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/30 ${uploadBusy ? 'opacity-50' : ''}`}
          >
            {uploadBusy ? t('patientFinancial.uploading') : t('patientFinancial.attachFile')}
            <input
              type="file"
              hidden
              ref={fileInputRef}
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,video/mp4,video/webm,video/quicktime,application/dicom"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadFile(f);
              }}
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>
      )}
      <AnimatePresence initial={false}>
        {actionError && (
          <motion.div
            key="action-error"
            role="alert"
            aria-live="assertive"
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -6, height: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="flex items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200 shadow-[0_0_28px_-10px_rgba(244,63,94,0.55)]">
              <span aria-hidden className="mt-0.5 text-base leading-none">⚠️</span>
              <p className="leading-relaxed">{actionError}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {actionSuccess && (
          <motion.div
            key="action-success"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -6, height: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200 shadow-[0_0_28px_-10px_rgba(16,185,129,0.55)]">
              <span aria-hidden className="mt-0.5 text-base leading-none">✅</span>
              <p className="leading-relaxed">{actionSuccess}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Balance summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 transition-all duration-200 hover:border-cyan-500/40 hover:bg-slate-900">
          <p className="text-xs text-slate-400">{t('patientFinancial.totalInvoices')}</p>
          <p className="mt-1 text-lg font-bold text-white">{invoiceTotal.toFixed(2)}</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 transition-all duration-200 hover:border-emerald-500/40 hover:bg-slate-900">
          <p className="text-xs text-slate-400">{t('patientFinancial.paidAmount')}</p>
          <p className="mt-1 text-lg font-bold text-emerald-300">{paymentTotal.toFixed(2)}</p>
        </div>
        <motion.div
          whileHover={{ y: -2, scale: 1.01 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className={`rounded-2xl border p-4 shadow-[0_0_24px_-14px_rgba(15,23,42,0.8)] transition-all duration-200 ${
            primaryBalance.kind === 'credit'
              ? 'border-emerald-500/40 bg-emerald-500/5'
              : primaryBalance.kind === 'due'
                ? 'border-red-500/40 bg-red-500/5'
                : 'border-slate-800 bg-slate-900/60'
          }`}
        >
          <p className="text-xs text-slate-400">{primaryBalance.kind === 'credit' ? t('patientFinancial.creditBalance') : t('patientFinancial.remainingBalance')}</p>
          <p className={`mt-1 text-lg font-bold ${
            primaryBalance.kind === 'credit'
              ? 'text-emerald-300'
              : primaryBalance.kind === 'due'
                ? 'text-red-300'
                : 'text-slate-300'
          }`}>
            {primaryBalance.value} {primaryBalance.kind === 'credit' || primaryBalance.kind === 'due' ? t('patientFinancial.shekel') : ''}
          </p>
        </motion.div>
      </div>
{/* Invoice form */}
      {showInvoiceForm && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="mb-3 text-sm font-semibold text-white">
            {reissueFrom ? `🔄 ${t('patientFinancial.reissueFrom', { number: reissueFrom })}` : t('patientFinancial.newInvoice')}
          </p>
          {reissueFrom && (
            <p className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {t('patientFinancial.voidedInvoiceDetails', { number: reissueFrom })}
            </p>
          )}
          {/* Line items: the patient must see WHAT was billed, so each row is a
              catalog service (or a free-text label) with qty × price. */}
          <div className="space-y-2">
            {invLines.map((line, index) => (
              <div key={line.key} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <div className="space-y-1">
                  <select
                    value={line.service_id}
                    onChange={(e) => pickService(line.key, e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500/70 focus:outline-none"
                  >
                    <option value="">{t('patientFinancial.chooseServiceOrDescription')}</option>
                    {services.map((service) => (
                      <option key={service.id} value={service.id}>{service.name}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={line.description}
                    onChange={(e) => updateLine(line.key, { description: e.target.value })}
                    placeholder={t('patientFinancial.lineDescription', { number: index + 1 })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none"
                  />
                </div>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={line.quantity}
                  onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                  placeholder={t('patientFinancial.lineQuantity')}
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.unit_price}
                  onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                  placeholder={t('patientFinancial.linePrice')}
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  disabled={invLines.length === 1}
                  className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-40"
                >
                  {t('patientFinancial.delete')}
                </button>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={addLine}
              className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:border-cyan-500/60"
            >
              {t('patientFinancial.addLineItem')}
            </button>
            <p className="text-sm text-slate-300">
              {t('patientFinancial.preIssueTotal')}{' '}
              <span className="font-bold text-cyan-300">{draftTotal.toFixed(2)} ₪</span>
            </p>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void issueInvoice()}
              disabled={submitting}
              className="rounded-full bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {submitting ? t('patientFinancial.issuing') : t('patientFinancial.issueInvoiceButton')}
            </button>
            <button
              type="button"
              onClick={() => setShowInvoiceForm(false)}
              className="rounded-full bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              {t('patientRecord.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Payment form */}
      {showPaymentForm && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="mb-3 text-sm font-semibold text-white">{t('patientFinancial.recordPayment')}</p>
          <div className="grid gap-3 sm:grid-cols-5">
            <select
              value={payInvoiceId}
              onChange={(e) => setPayInvoiceId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500/70 focus:outline-none sm:col-span-2"
            >
              <option value="">{t('patientFinancial.chooseInvoice')}</option>
              {invoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoice_number ?? t('patientFinancial.invoiceFallback')} — {(inv.total_amount ?? inv.total ?? '')}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder={t('patientFinancial.paymentAmount')}
              className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none"
            />
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
              className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500/70 focus:outline-none"
            >
              {METHODS.map((method) => (
                <option key={method} value={method}>{methodLabel(method, t)}</option>
              ))}
            </select>
            <input
              type="date"
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 focus:border-cyan-500/70 focus:outline-none"
              aria-label={t('patientFinancial.paymentDate')}
            />
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void recordPayment()}
              disabled={submitting}
              className="rounded-full bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? t('patientFinancial.recording') : t('patientFinancial.recordPaymentButton')}
            </button>
            <button
              type="button"
              onClick={() => setShowPaymentForm(false)}
              className="rounded-full bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              {t('patientRecord.cancel')}
            </button>
          </div>
        </div>
      )}
{/* Invoices list */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <p className="mb-3 text-sm font-semibold text-white">{t('patientFinancial.invoices', { count: invoices.length })}</p>
        {invoices.length === 0 ? (
          <p className="text-sm text-slate-500">{t('patientFinancial.noInvoices')}</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {invoices.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="font-medium text-slate-200">{inv.invoice_number ?? inv.id.slice(0, 8)}</p>
                  {inv.created_at && <p className="text-xs text-slate-500">{new Date(inv.created_at).toLocaleDateString('ar')}</p>}
                </div>
                <div className="text-left">
                  <p className="font-bold text-white">{Number(inv.total_amount ?? inv.total ?? 0).toFixed(2)}</p>
                  <p className={`text-xs ${isVoidedStatus(inv.status) ? 'text-slate-400' : normalizeStatusValue(inv.status) === 'paid' ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {invoiceStatusLabel(inv.status, t)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void printInvoice(inv)}
                    className="rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 hover:text-white"
                    title={t('patientFinancial.printInvoice')}
                  >
                    🖨️ {t('patientFinancial.print')}
                  </button>
                  {!isVoidedStatus(inv.status) && (
                    <button
                      type="button"
                      onClick={() => openVoidDialog(inv)}
                      className="rounded-full bg-red-500/20 px-3 py-1 text-xs font-semibold text-red-300 transition hover:bg-red-500/30"
                      title={t('patientFinancial.cancelInvoiceTitle')}
                    >
                      ❌ {t('patientFinancial.cancelInvoice')}
                    </button>
                  )}
                  {isVoidedStatus(inv.status) && (
                    <button
                      type="button"
                      onClick={() => void startReissue(inv)}
                      disabled={reissueBusy}
                      className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/30 disabled:opacity-50"
                      title={t('patientFinancial.reissueInvoiceTitle')}
                    >
                      {reissueBusy ? '…' : `🔄 ${t('patientFinancial.reissue')}`}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Payments list */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <p className="mb-3 text-sm font-semibold text-white">{t('patientFinancial.payments', { count: payments.length })}</p>
        {payments.length === 0 ? (
          <p className="text-sm text-slate-500">{t('patientFinancial.noPayments')}</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {payments.map((p) => {
              const isVoided = isVoidedStatus(p.status);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div>
                    <p className="font-medium text-slate-200">
                      {methodLabel(p.method, t)} {p.receipt_number ? `· ${p.receipt_number}` : ''}
                    </p>
                    {p.created_at && <p className="text-xs text-slate-500">{new Date(p.created_at).toLocaleDateString('ar')}</p>}
                    {isVoided && <p className="mt-1 text-[11px] font-medium text-slate-400">{t('patientFinancial.voided')}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <p className={`font-bold ${isVoided ? 'text-slate-400' : 'text-emerald-300'}`}>
                      {isVoided ? '—' : `+${Number(p.amount ?? 0).toFixed(2)}`}
                    </p>
                    {!isVoided && (
                      <>
                        <button
                          type="button"
                          onClick={() => void printPaymentReceipt(p)}
                          className="rounded-full bg-blue-500/20 px-2.5 py-1 text-[10px] font-semibold text-blue-200 transition hover:bg-blue-500/30"
                        >
                          {t('patientFinancial.printReceipt')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openPaymentVoidDialog(p)}
                          className="rounded-full bg-red-500/20 px-2.5 py-1 text-[10px] font-semibold text-red-300 transition hover:bg-red-500/30"
                        >
                          {t('patientFinancial.cancelPayment')}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Medical files list */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <p className="mb-3 text-sm font-semibold text-white">{t('patientFinancial.medicalFiles', { count: files.length })}</p>
        {files.length === 0 ? (
          <p className="text-sm text-slate-500">{t('patientFinancial.noMedicalFiles')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {files.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-200">{f.original_filename ?? f.file_type ?? t('patientFinancial.fileFallback')}</p>
                  <p className="text-xs text-slate-500">
                    {f.file_type ?? ''} · {f.size_bytes != null ? `${(f.size_bytes / 1024).toFixed(1)} KB` : ''} ·{' '}
                    {f.created_at ? new Date(f.created_at).toLocaleDateString('ar') : ''}
                  </p>
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  {isPdfMedicalFile(f) && clinicId && (
                    <PatientPdfPreviewButton
                      fileId={f.id}
                      clinicId={clinicId}
                    filename={f.original_filename ?? t('patientFinancial.pdfFallback')}
                      authHeaders={authHeaders}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => void openFile(f.id)}
                    className="rounded-full bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30"
                  >
                  {t('patientFinancial.open')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {filesCursor && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => void loadMoreMedicalFiles()}
              disabled={loadingMoreFiles}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
            >
              {loadingMoreFiles ? t('patientFinancial.loadingMore') : t('patientFinancial.loadMoreFiles')}
            </button>
          </div>
        )}
      </div>

      {/* Void payment dialog — reason is mandatory for the payroll-safe RPC. */}
      {voidingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            role="presentation"
            onClick={() => {
              if (!paymentVoidBusy) setVoidingPayment(null);
            }}
            className="absolute inset-0 bg-slate-950/80"
          />
          <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-[2rem] border border-slate-800 bg-slate-950 p-6 shadow-2xl">
            <h2 className="text-base font-bold text-white">❌ {t('patientFinancial.cancelPaymentTitle')}</h2>
            <p className="mt-2 text-sm text-slate-300">
              {t('patientFinancial.paymentNumber')} <span className="font-mono">{voidingPayment.receipt_number ?? '—'}</span> —{' '}
              <span className="font-bold">{Number(voidingPayment.amount ?? 0).toFixed(2)} {t('patientFinancial.shekel')}</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">{t('patientFinancial.voidAccountingDetails')}</p>
            <label className="mt-4 block text-xs text-slate-400">{t('patientFinancial.voidReason')}</label>
            <textarea
              value={paymentVoidReason}
              onChange={(e) => setPaymentVoidReason(e.target.value)}
              rows={3}
              placeholder={t('patientFinancial.voidPaymentPlaceholder')}
              className="mt-1 w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-red-500/70 focus:outline-none"
            />
            {paymentVoidError && (
              <div role="alert" className="mt-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                {paymentVoidError}
              </div>
            )}
            <div className="mt-5 flex justify-start gap-3">
              <button
                type="button"
                onClick={() => void confirmPaymentVoid()}
                disabled={!paymentVoidReason.trim() || paymentVoidBusy}
                className="rounded-full bg-red-500 px-5 py-2 text-sm font-semibold text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {paymentVoidBusy ? t('expensesPage.voiding') : t('patientFinancial.confirmVoidPayment')}
              </button>
              <button
                type="button"
                onClick={() => setVoidingPayment(null)}
                disabled={paymentVoidBusy}
                className="rounded-full border border-slate-700 px-5 py-2 text-sm font-semibold text-slate-300 transition hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('patientFinancial.back')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Void invoice dialog — reason is mandatory (RPC: VOID_REASON_REQUIRED). */}
      {voidingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            role="presentation"
            onClick={() => {
              if (!voidBusy) setVoidingInvoice(null);
            }}
            className="absolute inset-0 bg-slate-950/80"
          />
          <div role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-[2rem] border border-slate-800 bg-slate-950 p-6 shadow-2xl">
            <h2 className="text-base font-bold text-white">❌ {t('patientFinancial.cancelInvoiceModalTitle')}</h2>
            <p className="mt-2 text-sm text-slate-300">
              {t('patientFinancial.invoiceReference')} <span className="font-mono">{voidingInvoice.invoice_number ?? ''}</span> —{' '}
              <span className="font-bold">{Number(voidingInvoice.total_amount ?? voidingInvoice.total ?? 0).toFixed(2)} {t('patientFinancial.shekel')}</span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {t('patientFinancial.invoiceVoidDetails')}
            </p>
            <label className="mt-4 block text-xs text-slate-400">{t('patientFinancial.voidReason')}</label>
            <textarea
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              rows={3}
              placeholder={t('patientFinancial.voidInvoicePlaceholder')}
              className="mt-1 w-full rounded-2xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-red-500/70 focus:outline-none"
            />
            {voidError && (
              <div role="alert" className="mt-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                {voidError}
              </div>
            )}
            <div className="mt-5 flex justify-start gap-3">
              <button
                type="button"
                onClick={() => void confirmVoid()}
                disabled={!voidReason.trim() || voidBusy}
                className="rounded-full bg-red-500 px-5 py-2 text-sm font-semibold text-white transition hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {voidBusy ? t('expensesPage.voiding') : t('patientFinancial.confirmVoidInvoice')}
              </button>
              <button
                type="button"
                onClick={() => setVoidingInvoice(null)}
                disabled={voidBusy}
                className="rounded-full border border-slate-700 px-5 py-2 text-sm font-semibold text-slate-300 transition hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {t('patientFinancial.back')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
