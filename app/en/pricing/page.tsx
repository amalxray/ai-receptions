import Link from 'next/link';
import EnglishPublicShell from '@/components/english/EnglishPublicShell';
import { englishPublicMetadata } from '@/lib/seo/englishPublicMetadata';
import { SUBSCRIPTION_PLANS } from '@/lib/subscription/plans';
import { FOUNDING_SLOTS_TOTAL } from '@/lib/landing/landing-copy';

export function generateMetadata() {
  return englishPublicMetadata('/pricing', '/en/pricing', {
    title: `Dentairec pricing — founding price for the first ${FOUNDING_SLOTS_TOTAL}`,
    description: `See standard plans, a 30-day free trial, and lifetime founding pricing for the first ${FOUNDING_SLOTS_TOTAL} subscribers.`,
  });
}

const featureLabels: Record<string, string> = {
  'تجربة 30 يوماً': '30-day free trial',
  'كل ميزات المتقدمة': 'All Advanced plan features',
  'حتى 50 مريضاً': 'Up to 50 patients',
  '100 محادثة AI شهرياً': '100 AI conversations per month',
  'بدون بطاقة': 'No credit card required',
  'عيادة واحدة': 'One clinic',
  'حتى 500 مريض': 'Up to 500 patients',
  'مستخدم واحد': '1 user',
  'محادثات AI غير محدودة': 'Unlimited AI conversations',
  'عيادات متعددة': 'Multiple clinics',
  'مرضى غير محدود': 'Unlimited patients',
  '4 مستخدمين': '4 users',
  'فواتير ومدفوعات': 'Invoices and payments',
  'واتساب': 'WhatsApp',
  'إدارة فريق': 'Team management',
  'تقارير': 'Reports',
  'عيادات غير محدودة': 'Unlimited clinics',
  '10 مستخدمين': '10 users',
  'قبل/بعد Gallery': 'Before-and-after gallery',
  'شارات إنجازات': 'Achievement badges',
  'تحليلات متقدمة': 'Advanced analytics',
  'أولوية الدعم': 'Priority support',
  'كل ميزات الأساسية': 'All Basic plan features',
  'كل ميزات المركز': 'All Center plan features',
  'خصم سنوي مقارنة بالدفع الشهري': 'Annual discount versus monthly payments',
};

function formatPlanPrice(priceInMinorUnits: number, currency: string): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: priceInMinorUnits % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(priceInMinorUnits / 100);
}

type SellablePlan = (typeof SUBSCRIPTION_PLANS)[number];

function annualSavings(plan: SellablePlan): string | null {
  if (plan.interval !== 'year') return null;
  const monthlyPlan = SUBSCRIPTION_PLANS.find(
    (candidate) => candidate.id === plan.id.replace(/_yearly$/, ''),
  );
  if (!monthlyPlan) throw new Error(`Missing monthly base plan for ${plan.id}`);

  const savings = monthlyPlan.pricePerMonth * 12 - plan.pricePerMonth;
  return savings > 0 ? formatPlanPrice(savings, plan.currency) : null;
}

function translatePlanFeature(feature: string): string {
  const label = featureLabels[feature];
  if (!label) {
    throw new Error(`Missing English pricing translation for catalog feature: ${feature}`);
  }
  return label;
}

function featuresForPlan(plan: SellablePlan): string[] {
  const basePlan = plan.interval === 'year'
    ? SUBSCRIPTION_PLANS.find((candidate) => candidate.id === plan.id.replace(/_yearly$/, ''))
    : null;
  return [
    ...(basePlan?.features ?? []).map(translatePlanFeature),
    ...plan.features.map(translatePlanFeature),
  ];
}

export default function EnglishPricingPage() {
  return (
    <EnglishPublicShell>
      <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-cyan-300">Dentairec pricing</p>
        <h1 className="mt-5 text-4xl font-black sm:text-6xl">Current public plans</h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-300">
          All prices are in US dollars. Start with a 30-day free trial, including up to 50 patients and 100 AI conversations per month, with no credit card required. Choose a monthly or annual paid plan after creating your account.
        </p>
        <p className="mt-5 rounded-2xl border border-amber-300/40 bg-amber-300/10 p-5 leading-7 text-amber-100">
          Founding offer: lifetime founding pricing is available to the first {FOUNDING_SLOTS_TOTAL} subscribers. The founding price stays fixed while the subscription remains active. Standard monthly and annual prices shown below are unchanged; eligible founding pricing is displayed at checkout.
        </p>

        <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const savings = annualSavings(plan);
            return (
              <article key={plan.id} data-plan-id={plan.id} className="flex flex-col rounded-3xl border border-slate-800 bg-slate-900/60 p-7">
                <h2 className="text-2xl font-bold">{plan.nameEn}</h2>
                <p className="mt-5 text-5xl font-black text-cyan-300">
                  {plan.pricePerMonth === 0 ? 'Free' : formatPlanPrice(plan.pricePerMonth, plan.currency)}
                  <span className="text-base font-semibold text-slate-400">
                    {plan.interval === 'year' ? ' / year' : plan.interval === 'month' ? ' / month' : ` / ${plan.trialDays ?? 30} days`}
                  </span>
                </p>
                {savings ? (
                  <p className="mt-3 text-sm text-slate-400">
                    Save {savings} per year compared with 12 monthly payments.
                  </p>
                ) : null}
                <ul className="mt-6 flex-1 space-y-3 text-sm text-slate-300">
                  {featuresForPlan(plan).map((feature) => <li key={feature}>{`✓ ${feature}`}</li>)}
                </ul>
                <Link href="/en/register" className="mt-8 rounded-full bg-cyan-400 px-5 py-3 text-center font-bold text-slate-950 hover:bg-cyan-300">
                  Start free trial
                </Link>
              </article>
            );
          })}
        </div>

        <p className="mt-10 rounded-2xl border border-slate-800 p-5 leading-7 text-slate-300">
          WhatsApp and other integrations require separate setup by the clinic. The published plan features do not imply that phone-call reception is included.
        </p>
      </main>
    </EnglishPublicShell>
  );
}
