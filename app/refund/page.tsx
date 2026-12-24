import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'سياسة الاسترداد — AI-Receptions',
  description: 'سياسة الإلغاء والاسترداد لاشتراكات منصة AI-Receptions.',
};

const sections = [
  {
    title: '1. التجربة المجانية لمدة 30 يوماً',
    paragraphs: [
      'تبدأ الاشتراكات المؤهلة بفترة تجربة مجانية مدتها 30 يوماً. لا يتم تحصيل أي مبلغ خلال فترة التجربة المجانية. قبل انتهاء التجربة، يمكنك الإلغاء دون أي رسوم.',
    ],
  },
  {
    title: '2. الاسترداد الكامل خلال 14 يوماً',
    paragraphs: [
      'إذا تم تحصيل أول دفعة منك، يمكنك طلب استرداد كامل خلال 14 يوماً من تاريخ أول دفعة. هذه السياسة تنطبق على أول دفعة للاشتراك المدفوع، ما لم ينص القانون الإلزامي على حق أوسع.',
    ],
  },
  {
    title: '3. بعد مرور 14 يوماً',
    paragraphs: [
      'بعد انتهاء فترة الأربعة عشر يوماً، لا تكون الدفعات السابقة قابلة للاسترداد عادةً. قد نوافق، وفق تقديرنا وبحسب ظروف الحالة، على استرداد نسبي للمدة غير المستخدمة من الفترة الحالية. لا يؤثر ذلك على أي حقوق لا يجوز استبعادها بموجب القانون.',
    ],
  },
  {
    title: '4. الإلغاء في أي وقت',
    paragraphs: [
      'يمكنك إلغاء الاشتراك في أي وقت. عند الإلغاء، يستمر الوصول إلى الميزات حتى نهاية الفترة المدفوعة الحالية ما لم نوضح خلاف ذلك. لا يؤدي الإلغاء وحده إلى استرداد تلقائي، وتخضع طلبات الاسترداد لهذه السياسة.',
    ],
  },
  {
    title: '5. كيفية طلب الاسترداد',
    paragraphs: [
      'أرسل طلبك إلى support@ai-receptions.com من البريد المرتبط بالحساب، مع اسم العيادة، وبريد الحساب، وتاريخ الدفعة، وسبب الطلب. قد نطلب معلومات إضافية للتحقق من الحساب والمعاملة.',
      'نراجع الطلبات عادةً خلال 3 أيام عمل. بعد الموافقة، قد يستغرق ظهور المبلغ في وسيلة الدفع من 5 إلى 10 أيام عمل بحسب مزود الدفع والبنك.',
    ],
  },
  {
    title: '6. الاستثناءات',
    paragraphs: [
      'لا تُقبل طلبات الاسترداد الناتجة عن إساءة استخدام أو مخالفة شروط الخدمة أو معاملات مكررة تم ردها مسبقاً. لا تمنع هذه الاستثناءات أي حق قانوني إلزامي للمستهلك.',
    ],
  },
  {
    title: '7. التواصل',
    paragraphs: [
      'للاستفسارات عن الإلغاء أو الاسترداد، راسل support@ai-receptions.com. سنحاول مساعدتك بسرعة وبطريقة واضحة.',
    ],
  },
];

export default function RefundPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100" dir="rtl">
      <article className="mx-auto max-w-3xl">
        <Link href="/" className="text-sm text-cyan-300 hover:text-cyan-200">AI-Receptions</Link>
        <h1 className="mt-5 text-3xl font-black">سياسة الاسترداد والإلغاء</h1>
        <p className="mt-3 text-sm text-slate-400">Refund &amp; Cancellation Policy · آخر تحديث: 20 ديسمبر 2026</p>
        <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5">
          <h2 className="font-bold text-white">ملخص سريع / Quick summary</h2>
          <p className="mt-3 leading-8 text-slate-300">30 يوماً تجربة مجانية، واسترداد كامل خلال 14 يوماً من أول دفعة. يمكنك الإلغاء في أي وقت، وتتم معالجة الاسترداد الموافق عليه خلال 5–10 أيام عمل.</p>
          <p className="mt-3 leading-8 text-slate-300" dir="ltr">30-day free trial. Full refund within 14 days of the first payment. Cancel anytime. Approved refunds usually appear within 5–10 business days.</p>
        </section>
        <div className="mt-8 space-y-8">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-lg font-bold text-white">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="mt-3 leading-8 text-slate-300">{paragraph}</p>
              ))}
            </section>
          ))}
        </div>
        <nav className="mt-10 flex flex-wrap gap-5 border-t border-white/10 pt-6 text-sm" aria-label="صفحات قانونية">
          <Link href="/terms" className="text-cyan-300 hover:text-cyan-200">شروط الخدمة</Link>
          <Link href="/privacy" className="text-cyan-300 hover:text-cyan-200">سياسة الخصوصية</Link>
          <a href="mailto:support@ai-receptions.com" className="text-cyan-300 hover:text-cyan-200">تواصل معنا</a>
        </nav>
      </article>
    </main>
  );
}
