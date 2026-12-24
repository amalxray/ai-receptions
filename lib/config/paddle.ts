/**
 * Paddle Billing catalog configuration.
 *
 * This file contains Sandbox catalog IDs only. Do not replace these IDs with
 * Live IDs without an explicit production rollout and review.
 */

export const PADDLE_ENV = 'sandbox' as const;
export const PADDLE_CLIENT_TOKEN = process.env.PADDLE_CLIENT_TOKEN ?? '';
export const PADDLE_WEBHOOK_SECRET = (process.env.PADDLE_WEBHOOK_SECRET ?? '').trim();
export const PADDLE_API_BASE_URL = 'https://sandbox-api.paddle.com';

export const PADDLE_PRICES = {
  basic: {
    regular: 'pri_01ma9kqxc930sqwm02kzjj0we4',
    founding: 'pri_01ma9kqy10vc8ym4cmw3436amp',
  },
  advanced: {
    regular: 'pri_01ma9kqye9nvj0qhpbkdhxqkrb',
    founding: 'pri_01ma9kqyke0jc6ghr3q4svev9s',
  },
  center: {
    regular: 'pri_01ma9kqyzwztqxj9xzz73hb801',
    founding: 'pri_01ma9kqz5bzdnh246akqdzs559',
  },
} as const;

export const PADDLE_YEARLY_PRICES = {
  basic_yearly: (process.env.PADDLE_PRICE_BASIC_YEARLY ?? '').trim(),
  advanced_yearly: (process.env.PADDLE_PRICE_ADVANCED_YEARLY ?? '').trim(),
  center_yearly: (process.env.PADDLE_PRICE_CENTER_YEARLY ?? '').trim(),
} as const;

function validatePaddleSandboxConfig() {
  if (PADDLE_ENV !== 'sandbox') {
    throw new Error('Paddle configuration must remain in Sandbox until Live rollout is explicitly approved.');
  }

  if (!PADDLE_CLIENT_TOKEN.startsWith('test_')) {
    throw new Error('PADDLE_CLIENT_TOKEN must be a Paddle Sandbox client token starting with test_.');
  }

  const priceIds = Object.values(PADDLE_PRICES).flatMap((plan) => Object.values(plan));
  if (priceIds.length !== 6 || priceIds.some((priceId) => !/^pri_[a-z\d]+$/.test(priceId))) {
    throw new Error('PADDLE_PRICES must contain six non-empty Paddle Sandbox pri_ price IDs.');
  }
}

validatePaddleSandboxConfig();
