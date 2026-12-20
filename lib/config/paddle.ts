/**
 * Paddle Billing catalog configuration.
 *
 * This file contains Sandbox catalog IDs only. Do not replace these IDs with
 * Live IDs without an explicit production rollout and review.
 */

export const PADDLE_ENV = process.env.PADDLE_ENV ?? 'sandbox';
export const PADDLE_CLIENT_TOKEN = process.env.PADDLE_CLIENT_TOKEN ?? '';
export const PADDLE_API_KEY = process.env.PADDLE_API_KEY ?? '';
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

export function requireClientToken(): string {
  if (!PADDLE_CLIENT_TOKEN.startsWith('test_')) {
    throw new Error('PADDLE_CLIENT_TOKEN must be a Paddle Sandbox client token starting with test_.');
  }
  return PADDLE_CLIENT_TOKEN;
}

export function requireApiKey(): string {
  if (!PADDLE_API_KEY.startsWith('pdl_sdbx_apikey_')) {
    throw new Error('PADDLE_API_KEY must be a Paddle Sandbox API key at runtime.');
  }
  return PADDLE_API_KEY;
}
