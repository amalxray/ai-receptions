import Link from 'next/link';

export default function DemoPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-10">
        <div className="rounded-[2rem] border border-slate-800 bg-slate-900/80 p-10 shadow-xl shadow-slate-950/30">
          <span className="inline-flex rounded-full bg-cyan-500/15 px-4 py-1 text-sm font-semibold text-cyan-300">
            عرض تجريبي لأصحاب العيادات
          </span>
          <h1 className="mt-6 text-4xl font-semibold text-white">
            استقبل استفسارات مرضاك وحدد المواعيد بوضوح
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-8 text-slate-300">
            يساعد Dentairec فريق العيادة عبر محادثة للموقع تعمل على مدار الساعة،
            وتجيب وفق معلومات العيادة وخدماتها، وتعرض مسار حجز متاحاً لمنع تعارض المواعيد.
            لا يمثل الاستقبال الذكي استقبالاً هاتفياً إلا إذا أُضيفت قنواته منفصلة.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link href="/register" className="inline-flex items-center justify-center rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-400">
              ابدأ تجربة عيادتك
            </Link>
            <Link href="/?source=demo&utm_content=clinic-owner#founding" className="inline-flex items-center justify-center rounded-full border border-cyan-400 px-6 py-3 text-sm font-semibold text-cyan-100 hover:bg-cyan-400/10">
              اطلب عرضاً توضيحياً
            </Link>
            <Link href="/login" className="inline-flex items-center justify-center rounded-full border border-slate-700 px-6 py-3 text-sm font-semibold text-slate-100 hover:border-slate-500">
              لدي حساب — دخول لوحة التحكم
            </Link>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <article className="rounded-3xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg shadow-slate-950/20">
            <h2 className="text-xl font-semibold text-white">استجابة للمعلومات المنشورة</h2>
            <p className="mt-3 text-slate-400">تجيب المحادثة وفق معلومات العيادة وخدماتها وشروطها التي يضيفها الفريق.</p>
          </article>
          <article className="rounded-3xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg shadow-slate-950/20">
            <h2 className="text-xl font-semibold text-white">حجز يتحقق قبل التأكيد</h2>
            <p className="mt-3 text-slate-400">يعرض النظام الأوقات المتاحة ويمنع تعارض شخصين في الفترة نفسها، ويؤكد الحجز عند اكتماله.</p>
          </article>
          <article className="rounded-3xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg shadow-slate-950/20">
            <h2 className="text-xl font-semibold text-white">تجربة مؤسستك أولاً</h2>
            <p className="mt-3 text-slate-400">أنشئ حساب عيادتك أو اطلب عرضاً توضيحياً، ثم اختر إعدادات الخدمات والمواعيد المناسبة لفريقك.</p>
          </article>
        </div>
      </div>
    </main>
  );
}
