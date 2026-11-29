export const PRINT_FONT_FAMILIES = ['Tajawal', 'Cairo', 'IBM Plex Sans Arabic'] as const;

export type PrintFontFamily = (typeof PRINT_FONT_FAMILIES)[number];

export const PRINT_LOGO_ALIGNMENTS = ['right', 'center', 'left'] as const;

export type PrintLogoAlign = (typeof PRINT_LOGO_ALIGNMENTS)[number];

export const PRINT_LOGO_SIZES = ['small', 'medium', 'large'] as const;

export type PrintLogoSize = (typeof PRINT_LOGO_SIZES)[number];

export function resolvePrintLogoUrl(logoUrl: string | null, baseUrl: string): string | null {
  return logoUrl ? new URL(logoUrl, baseUrl).toString() : null;
}

export type ClinicReceiptLabels = {
  name: string;
  service: string;
  amount: string;
  date: string;
  receipt_number: string;
  invoice_number: string;
  remaining: string;
};

export type ClinicPrintConfig = {
  header_color: string;
  font_family: PrintFontFamily;
  show_phone: boolean;
  show_address: boolean;
  show_footer: boolean;
  footer_text: string;
  tax_number?: string;
  commercial_register?: string;
  logo_align: PrintLogoAlign;
  logo_size: PrintLogoSize;
  labels?: Partial<ClinicReceiptLabels>;
};

export const DEFAULT_CLINIC_RECEIPT_LABELS: ClinicReceiptLabels = {
  name: 'وصلني من السيد/ة',
  service: 'وذلك عن',
  amount: 'مبلغ وقدره',
  date: 'التاريخ',
  receipt_number: 'رقم السند',
  invoice_number: 'رقم الفاتورة الأصلية',
  remaining: 'المتبقي',
};

export const DEFAULT_CLINIC_PRINT_CONFIG: ClinicPrintConfig = {
  header_color: '#1e40af',
  font_family: 'Tajawal',
  show_phone: true,
  show_address: true,
  show_footer: true,
  footer_text: 'صدر إلكترونياً من Dentairec',
  tax_number: '',
  commercial_register: '',
  logo_align: 'right',
  logo_size: 'medium',
  labels: DEFAULT_CLINIC_RECEIPT_LABELS,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readClinicPrintConfig(settings: unknown): ClinicPrintConfig {
  const rawSettings = isRecord(settings) ? settings : {};
  const raw = isRecord(rawSettings.print_config) ? rawSettings.print_config : {};
  const rawLabels = isRecord(raw.labels) ? raw.labels : {};
  const fontFamily = PRINT_FONT_FAMILIES.find((font) => font === raw.font_family);
  const logoAlign = PRINT_LOGO_ALIGNMENTS.find((align) => align === raw.logo_align);
  const logoSize = PRINT_LOGO_SIZES.find((size) => size === raw.logo_size);

  return {
    header_color: typeof raw.header_color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.header_color)
      ? raw.header_color
      : DEFAULT_CLINIC_PRINT_CONFIG.header_color,
    font_family: fontFamily ?? DEFAULT_CLINIC_PRINT_CONFIG.font_family,
    show_phone: typeof raw.show_phone === 'boolean' ? raw.show_phone : true,
    show_address: typeof raw.show_address === 'boolean' ? raw.show_address : true,
    show_footer: typeof raw.show_footer === 'boolean' ? raw.show_footer : true,
    footer_text: typeof raw.footer_text === 'string'
      ? raw.footer_text
      : DEFAULT_CLINIC_PRINT_CONFIG.footer_text,
    tax_number: typeof raw.tax_number === 'string' ? raw.tax_number : '',
    commercial_register: typeof raw.commercial_register === 'string' ? raw.commercial_register : '',
    logo_align: logoAlign ?? DEFAULT_CLINIC_PRINT_CONFIG.logo_align,
    logo_size: logoSize ?? DEFAULT_CLINIC_PRINT_CONFIG.logo_size,
    labels: {
      name: typeof rawLabels.name === 'string' ? rawLabels.name : DEFAULT_CLINIC_RECEIPT_LABELS.name,
      service: typeof rawLabels.service === 'string' ? rawLabels.service : DEFAULT_CLINIC_RECEIPT_LABELS.service,
      amount: typeof rawLabels.amount === 'string' ? rawLabels.amount : DEFAULT_CLINIC_RECEIPT_LABELS.amount,
      date: typeof rawLabels.date === 'string' ? rawLabels.date : DEFAULT_CLINIC_RECEIPT_LABELS.date,
      receipt_number: typeof rawLabels.receipt_number === 'string'
        ? rawLabels.receipt_number
        : DEFAULT_CLINIC_RECEIPT_LABELS.receipt_number,
      invoice_number: typeof rawLabels.invoice_number === 'string'
        ? rawLabels.invoice_number
        : DEFAULT_CLINIC_RECEIPT_LABELS.invoice_number,
      remaining: typeof rawLabels.remaining === 'string'
        ? rawLabels.remaining
        : DEFAULT_CLINIC_RECEIPT_LABELS.remaining,
    },
  };
}

export function isClinicPrintConfig(value: unknown): value is ClinicPrintConfig {
  if (!isRecord(value)) return false;
  const labelKeys: (keyof ClinicReceiptLabels)[] = [
    'name', 'service', 'amount', 'date', 'receipt_number', 'invoice_number', 'remaining',
  ];
  const labelsAreValid = value.labels === undefined || (
    isRecord(value.labels)
    && Object.entries(value.labels).every(([key, label]) =>
      labelKeys.includes(key as keyof ClinicReceiptLabels) && typeof label === 'string'
    )
  );
  return typeof value.header_color === 'string'
    && /^#[0-9a-fA-F]{6}$/.test(value.header_color)
    && PRINT_FONT_FAMILIES.some((font) => font === value.font_family)
    && typeof value.show_phone === 'boolean'
    && typeof value.show_address === 'boolean'
    && typeof value.show_footer === 'boolean'
    && typeof value.footer_text === 'string'
    && (value.tax_number === undefined || typeof value.tax_number === 'string')
    && (value.commercial_register === undefined || typeof value.commercial_register === 'string')
    && PRINT_LOGO_ALIGNMENTS.some((align) => align === value.logo_align)
    && PRINT_LOGO_SIZES.some((size) => size === value.logo_size)
    && labelsAreValid;
}
