import type { PublicPlanId } from '@/lib/analytics/marketingAttribution';

export type PaymentGateway = 'lahza' | 'stripe';

export function pricingRegistrationHref(plan: PublicPlanId): string {
  return `/register?plan=${encodeURIComponent(plan)}`;
}

export function registrationLoginHref(
  plan: PublicPlanId | null,
  registered = false,
): string {
  const params = new URLSearchParams();
  if (registered) params.set('registered', '1');
  if (plan) params.set('plan', plan);
  const query = params.toString();
  return query ? `/login?${query}` : '/login';
}

export function planSubscriptionHref(clinicSlug: string, plan: PublicPlanId): string {
  return `/dashboard/${encodeURIComponent(clinicSlug)}/subscription?plan=${encodeURIComponent(plan)}`;
}

export function subscriptionCheckoutEndpoint(gateway: PaymentGateway): string {
  return gateway === 'lahza' ? '/api/payments/lahza/checkout' : '/api/payments/checkout';
}
