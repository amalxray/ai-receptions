import { PADDLE_PRICES, PADDLE_YEARLY_PRICES } from '@/lib/config/paddle';

export type PaddlePlanId =
  | 'free_trial'
  | 'founding'
  | 'basic'
  | 'advanced'
  | 'center'
  | 'basic_yearly'
  | 'advanced_yearly'
  | 'center_yearly';

const PRICE_PLAN_MAP: Record<string, PaddlePlanId> = {
  [PADDLE_PRICES.basic.regular]: 'basic',
  [PADDLE_PRICES.basic.founding]: 'founding',
  [PADDLE_PRICES.advanced.regular]: 'advanced',
  [PADDLE_PRICES.advanced.founding]: 'founding',
  [PADDLE_PRICES.center.regular]: 'center',
  [PADDLE_PRICES.center.founding]: 'founding',
  [PADDLE_YEARLY_PRICES.basic_yearly]: 'basic_yearly',
  [PADDLE_YEARLY_PRICES.advanced_yearly]: 'advanced_yearly',
  [PADDLE_YEARLY_PRICES.center_yearly]: 'center_yearly',
};

for (const key of Object.keys(PRICE_PLAN_MAP)) {
  if (!key) delete PRICE_PLAN_MAP[key];
}

const PRODUCT_PLAN_MAP: Record<string, PaddlePlanId> = {};
for (const [envKey, planId] of [
  ['PADDLE_PRODUCT_BASIC', 'basic'],
  ['PADDLE_PRODUCT_ADVANCED', 'advanced'],
  ['PADDLE_PRODUCT_CENTER', 'center'],
] as const) {
  const productId = process.env[envKey]?.trim();
  if (productId) PRODUCT_PLAN_MAP[productId] = planId;
}

const ACCEPTED_PLAN_IDS = new Set<PaddlePlanId>([
  'free_trial', 'founding', 'basic', 'advanced', 'center',
  'basic_yearly', 'advanced_yearly', 'center_yearly',
]);

export function resolvePaddlePlanId(input: {
  customData?: Record<string, unknown> | null;
  priceId?: string | null;
  productId?: string | null;
}): PaddlePlanId | null {
  const requested = input.customData?.planId ?? input.customData?.plan_id;
  if (typeof requested === 'string' && ACCEPTED_PLAN_IDS.has(requested as PaddlePlanId)) {
    return requested as PaddlePlanId;
  }
  return (input.priceId ? PRICE_PLAN_MAP[input.priceId] : undefined)
    ?? (input.productId ? PRODUCT_PLAN_MAP[input.productId] : undefined)
    ?? null;
}
