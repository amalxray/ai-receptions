import Link from 'next/link';
import ArticleGenerationScheduler from '@/components/admin/ArticleGenerationScheduler';

export default function ArticleSchedulePage() {
  return (
    <section className="rounded-[2rem] border border-slate-800 bg-slate-900/90 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">🗓️ جدولة المقالات</h2>
          <p className="mt-1 text-sm text-slate-400">إدارة المواعيد ومراجعة حالات التوليد.</p>
        </div>
        <Link href="/admin/articles" className="rounded-full border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">
          العودة إلى المقالات
        </Link>
      </div>
      <ArticleGenerationScheduler />
    </section>
  );
}
