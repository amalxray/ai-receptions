export const IMAGING_MEDIA_SPECS = [
  {
    section_key: 'imaging_hero',
    label: 'صورة المقدمة',
    description: 'صورة الطبيب أو محاكاة ملف المريض',
    alt_text: 'معاينة ملف مريض في منصة AI-Receptions',
  },
  {
    section_key: 'imaging_problem',
    label: 'صورة المشكلة',
    description: 'توضيح تشتت الصور بين واتساب والأقراص والبريد',
    alt_text: 'طرق متعددة ومبعثرة لاستلام صور الأشعة',
  },
  {
    section_key: 'imaging_diagram',
    label: 'رسم خطوات الحل',
    description: 'مركز تصوير ثم المنصة ثم ملف المريض والطبيب',
    alt_text: 'رسم يوضح انتقال الأشعة من مركز التصوير إلى ملف المريض',
  },
  {
    section_key: 'imaging_preview',
    label: 'معاينة الملف',
    description: 'لقطة أو محاكاة عربية لملف المريض',
    alt_text: 'محاكاة تفاعلية لملف المريض أحمد سالم',
  },
  {
    section_key: 'imaging_tab_overview',
    label: 'تبويب نظرة عامة',
    description: 'لقطة توضح بيانات المريض وبطاقات النشاط والخط الزمني',
    alt_text: 'لقطة توضيحية لنظرة عامة على ملف مريض تجريبي',
  },
  {
    section_key: 'imaging_tab_panorama',
    label: 'تبويب بانوراما',
    description: 'صورة بانوراما معروضة في معاينة ملف المريض',
    alt_text: 'صورة بانوراما توضيحية في ملف مريض تجريبي',
  },
  {
    section_key: 'imaging_tab_cbct',
    label: 'تبويب طبقي CT',
    description: 'مقطع طبقي CBCT معروض في معاينة ملف المريض',
    alt_text: 'صورة طبقي CT توضيحية في ملف مريض تجريبي',
  },
  {
    section_key: 'imaging_tab_report',
    label: 'تبويب تقرير',
    description: 'تقرير أشعة تجريبي يتضمن التاريخ واسم الطبيب',
    alt_text: 'لقطة توضيحية لتقرير أشعة تجريبي',
  },
  {
    section_key: 'imaging_tab_treatment',
    label: 'تبويب خطة علاج',
    description: 'خطة علاج تجريبية وخطواتها وحالاتها',
    alt_text: 'لقطة توضيحية لخطة علاج تجريبية',
  },
  {
    section_key: 'imaging_panorama_preview',
    label: 'معاينة صورة البانوراما',
    description: 'صورة بانورامية توضيحية لملف المريض',
    alt_text: 'صورة أشعة بانورامية تجريبية',
  },
  {
    section_key: 'imaging_cbct_preview',
    label: 'معاينة صورة طبقي CT',
    description: 'صورة CBCT توضيحية لملف المريض',
    alt_text: 'صورة CBCT تجريبية',
  },
  {
    section_key: 'imaging_for_clinics',
    label: 'بطاقة عيادات الأسنان',
    description: 'صورة توضيحية لعيادات الأسنان',
    alt_text: 'ميزة الأشعة والملف الطبي لعيادات الأسنان',
  },
  {
    section_key: 'imaging_for_centers',
    label: 'بطاقة مراكز التصوير',
    description: 'صورة توضيحية لمراكز التصوير',
    alt_text: 'ميزة الأشعة والملف الطبي لمراكز التصوير',
  },
  {
    section_key: 'imaging_cta_bg',
    label: 'خلفية الدعوة للتواصل',
    description: 'خلفية قسم الدعوة لاتخاذ إجراء',
    alt_text: 'خلفية زخرفية لقسم التواصل',
  },
  {
    section_key: 'imaging_ai_analysis',
    label: 'محاكاة فحص الأشعة بالذكاء الاصطناعي',
    description: 'صورة توضيحية للعلامات المرئية في واجهة الفحص',
    alt_text: 'محاكاة توضيحية لعلامات فحص الأشعة',
  },
] as const;

export type ImagingMediaKey = (typeof IMAGING_MEDIA_SPECS)[number]['section_key'];

export type LandingPageMedia = {
  section_key: ImagingMediaKey;
  image_url: string | null;
  alt_text: string;
  is_active: boolean;
};

export function createDefaultImagingMedia(): Record<ImagingMediaKey, LandingPageMedia> {
  return Object.fromEntries(
    IMAGING_MEDIA_SPECS.map((item) => [
      item.section_key,
      {
        section_key: item.section_key,
        image_url: null,
        alt_text: item.alt_text,
        is_active: true,
      },
    ]),
  ) as Record<ImagingMediaKey, LandingPageMedia>;
}

export const IMAGING_IMAGE_MIME_EXTENSIONS: Record<string, string> = {
  'image/avif': 'avif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const IMAGING_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

export function isImagingMediaKey(value: string): value is ImagingMediaKey {
  return IMAGING_MEDIA_SPECS.some((item) => item.section_key === value);
}

export function canUploadImagingImage(mimeType: string, size: number): boolean {
  return mimeType in IMAGING_IMAGE_MIME_EXTENSIONS && size > 0 && size < IMAGING_IMAGE_MAX_BYTES;
}
