import Link from 'next/link';

const portalLinks = [
  { href: '/portal', label: 'الرئيسية · المواعيد' },
  { href: '/portal/invoices', label: 'الفواتير' },
  { href: '/portal/balance', label: 'الرصيد' },
  { href: '/portal/payments', label: 'المدفوعات' },
  { href: '/portal/intake', label: 'الاستمارات' },
  { href: '/portal/settings', label: 'التفضيلات' },
];

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl">
      <header className="border-b border-slate-800 bg-slate-950 text-slate-100">
        <nav
          aria-label="التنقل في بوابة المراجع"
          className="mx-auto flex max-w-5xl gap-2 overflow-x-auto px-4 py-3"
        >
          {portalLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="shrink-0 rounded-full border border-slate-700 px-3 py-2 text-sm transition hover:border-cyan-400 hover:text-cyan-200"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
      {children}
    </div>
  );
}
