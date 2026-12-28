/** Presentation-only Arabic labels for known synthetic demo values. Stored records remain unchanged. */
const SYNTHETIC_LABELS: Record<string, string> = {
  "Previous Synthetic Plan": "خطة علاج تجريبية سابقة",
  "Synthetic Filling": "حشوة تجريبية",
  "Synthetic Case Service": "خدمة حالات تجريبية",
  "Previous synthetic treatment for FDI 46": "علاج تجريبي سابق للسن FDI 46",
  "Synthetic full-mouth procedure": "إجراء تجريبي شامل الفم",
  "Synthetic full-mouth service": "خدمة تجريبية شاملة الفم",
  "Synthetic diagnosis": "تشخيص تجريبي",
  "Synthetic test": "اختبار تجريبي",
  "Demo diagnosis only": "تشخيص تجريبي فقط",
  "Existing approved plan for UI testing": "خطة علاج معتمدة لاختبار الواجهة",
  "Synthetic staged visit": "زيارة تجريبية مرحلية",
  "Synthetic multi-tooth partial execution": "تنفيذ جزئي تجريبي لعدة أسنان",
  "Only tooth 21 completed": "اكتمل علاج السن 21 فقط",
  "Synthetic diagnosis snapshot": "نسخة تشخيص تجريبية",
  "synthetic-attachment.png": "مرفق-تجريبي.png",
  "synthetic-consent.pdf": "موافقة-تجريبية.pdf"
};

export function arabicPatientDisplay(value: unknown): string {
  if (typeof value !== 'string') return '';
  let display = value;
  for (const [stored, arabic] of Object.entries(SYNTHETIC_LABELS)) {
    if (display.includes(stored)) display = display.replaceAll(stored, arabic);
  }
  return display;
}
