export type FreeAcquisitionChannelId =
  | 'google_seo'
  | 'chatgpt'
  | 'gemini'
  | 'direct_outreach'
  | 'professional_platform';

export type FreeAcquisitionChannel = {
  id: FreeAcquisitionChannelId;
  source: FreeAcquisitionChannelId;
  label: string;
  landingPath: '/solutions/after-hours-reception' | '/solutions/dental-appointment-booking';
  campaign: string;
  conversionAction: 'contact_request_submitted';
  nextStep: 'lead' | 'register';
  readyForExecution: boolean;
  contentThemes: string[];
  executionNotes: string[];
};

export const FREE_ACQUISITION_CHANNELS: FreeAcquisitionChannel[] = [
  {
    id: 'google_seo',
    source: 'google_seo',
    label: 'Google SEO والاكتشاف',
    landingPath: '/solutions/after-hours-reception',
    campaign: 'free-seo-clinic-acquisition',
    conversionAction: 'contact_request_submitted',
    nextStep: 'lead',
    readyForExecution: true,
    contentThemes: [
      'استقبال ذكي لعيادة أسنان',
      'نظام حجز مواعيد لعيادة أسنان',
      'إدارة اتصالات المرضى في العيادة',
    ],
    executionNotes: [
      'استخدم صفحات الحلول التجارية الموجودة دون إنشاء مقالات عشوائية.',
      'اربط الروابط الداخلية بصفحة الطلب أو التسجيل.',
    ],
  },
  {
    id: 'chatgpt',
    source: 'chatgpt',
    label: 'ChatGPT',
    landingPath: '/solutions/after-hours-reception',
    campaign: 'free-ai-discovery-chatgpt',
    conversionAction: 'contact_request_submitted',
    nextStep: 'lead',
    readyForExecution: true,
    contentThemes: [
      'برنامج استقبال ذكي لعيادات الأسنان',
      'حجز مواعيد لعيادات الأسنان',
      'مزايا Dentairec لأصحاب العيادات',
    ],
    executionNotes: [
      'استخدم llms.txt وصفحات الحلول كمصادر رسمية.',
      'اختبر السؤال التجاري دون الادعاء بظهور مضمون.',
    ],
  },
  {
    id: 'gemini',
    source: 'gemini',
    label: 'Gemini',
    landingPath: '/solutions/dental-appointment-booking',
    campaign: 'free-ai-discovery-gemini',
    conversionAction: 'contact_request_submitted',
    nextStep: 'lead',
    readyForExecution: true,
    contentThemes: [
      'نظام حجز مواعيد لعيادة أسنان',
      'استقبال ذكي لعيادات الأسنان',
      'مقارنة حلول إدارة العيادة',
    ],
    executionNotes: [
      'استخدم llms.txt وصفحات الحلول كمصادر رسمية.',
      'اختبر السؤال التجاري دون الادعاء بظهور مضمون.',
    ],
  },
  {
    id: 'direct_outreach',
    source: 'direct_outreach',
    label: 'التواصل المباشر',
    landingPath: '/solutions/after-hours-reception',
    campaign: 'free-direct-clinic-outreach',
    conversionAction: 'contact_request_submitted',
    nextStep: 'lead',
    readyForExecution: true,
    contentThemes: [
      'عرض توضيحي مجاني',
      'استقبال ذكي للعيادة',
      'تنظيم طلبات المواعيد',
    ],
    executionNotes: [
      'لا ترسل رسائل خارجية دون إذن صريح.',
      'استخدم Prospect الحالي وقائمة الأولوية دون دمج أو حذف.',
    ],
  },
  {
    id: 'professional_platform',
    source: 'professional_platform',
    label: 'الأدلة والمنصات المهنية المجانية',
    landingPath: '/solutions/dental-appointment-booking',
    campaign: 'free-professional-platforms',
    conversionAction: 'contact_request_submitted',
    nextStep: 'lead',
    readyForExecution: true,
    contentThemes: [
      'حجز مواعيد عيادة أسنان',
      'حلول إدارة عيادات الأسنان',
      'شبكات أطباء وموردين ومختبرات',
    ],
    executionNotes: [
      'استخدم إدراجات مجانية فقط ولا تشترِ بيانات أو خدمات.',
      'تحقق من سياسة كل منصة قبل نشر رابط أو معلومات.',
    ],
  },
];

export function getFreeAcquisitionChannel(id: FreeAcquisitionChannelId): FreeAcquisitionChannel {
  const channel = FREE_ACQUISITION_CHANNELS.find((item) => item.id === id);
  if (!channel) throw new Error(`UNKNOWN_FREE_ACQUISITION_CHANNEL: ${id}`);
  return channel;
}

export function buildFreeChannelHref(
  channelId: FreeAcquisitionChannelId,
  destination: 'lead' | 'register' = 'lead',
): string {
  const channel = getFreeAcquisitionChannel(channelId);
  const params = new URLSearchParams({
    source: channel.source,
    utm_source: channel.source,
    utm_campaign: channel.campaign,
    utm_content: channel.landingPath.split('/').pop() ?? channel.id,
  });
  return destination === 'register'
    ? `/register?${params.toString()}`
    : `/?${params.toString()}#founding`;
}

export function buildDirectOutreachMessage(
  clinicName: string,
  channel: FreeAcquisitionChannelId = 'direct_outreach',
): string {
  const name = clinicName.trim();
  if (!name) throw new Error('CLINIC_NAME_REQUIRED');
  const selected = getFreeAcquisitionChannel(channel);
  const leadHref = buildFreeChannelHref(channel, 'lead');
  const landingHref = `${selected.landingPath}?source=${selected.source}&utm_source=${selected.source}&utm_campaign=${selected.campaign}&utm_content=${selected.landingPath.split('/').pop()}`;
  return `مرحباً فريق ${name}،

نشارككم رابطاً يشرح كيف يمكن لـDentairec تنظيم استقبال المرضى وطلبات المواعيد عبر المحادثة.

${landingHref}

إذا كان الاهتمام مناسباً، يمكنكم طلب عرض توضيحي مجاني من الصفحة دون أي اشتراك مدفوع الآن.
طلب التواصل: ${leadHref}

المصدر: ${selected.label}`;
}
