import { listProviders, registerProvider } from '../provider';
import { OpenAIProvider } from './openai';
import { OllamaProvider } from './ollama';
import { AnthropicProvider, isAnthropicConfigured } from './anthropic';
import {
  GeminiDentalProvider,
  GeminiImagingProvider,
  GeminiLabProvider,
  GeminiProvider,
  createGeminiProvider,
} from './gemini';
import {
  GroqDentalProvider,
  GroqImagingProvider,
  GroqLabProvider,
  GroqProvider,
  isGroqConfigured,
} from './groq';
import { logEvent } from '@/lib/server/logging';
import { ENABLED_ACTIVITIES } from '@/lib/ai/promptManager';

let registered = false;

export type ActivityProviderRoute = {
  primaryProviderId: string;
  allowedProviderIds: readonly string[];
  keyEnvNames: readonly string[];
};

const ACTIVITY_PROVIDER_ROUTES: Record<string, ActivityProviderRoute> = {
  clinic: {
    primaryProviderId: 'gemini-dental',
    allowedProviderIds: ['gemini-dental', 'groq-dental'],
    keyEnvNames: ['GEMINI_API_KEY_DENTAL', 'GROQ_API_KEY_DENTAL'],
  },
  imaging_center: {
    primaryProviderId: 'gemini-imaging',
    allowedProviderIds: ['gemini-imaging', 'groq-imaging'],
    keyEnvNames: ['GEMINI_API_KEY_IMAGING', 'GROQ_API_KEY_IMAGING'],
  },
  dental_lab: {
    primaryProviderId: 'groq-lab',
    allowedProviderIds: ['groq-lab'],
    keyEnvNames: ['GROQ_API_KEY_LAB'],
  },
};

export function getActivityProviderRoute(activityType: string | null | undefined): ActivityProviderRoute {
  const route = activityType ? ACTIVITY_PROVIDER_ROUTES[activityType] : undefined;
  if (!route) throw new Error(`Unsupported AI activity: ${activityType ?? 'unknown'}`);
  return route;
}

export function ensureActivityProviderConfigured(activityType: string | null | undefined): ActivityProviderRoute {
  const route = getActivityProviderRoute(activityType);
  if (!route.keyEnvNames.some((keyEnv) => process.env[keyEnv])) {
    throw new Error(`Missing API key for activity: ${activityType}`);
  }
  return route;
}

/** Registers all supported providers once for every server entry point. */
export function ensureAIProviders(): void {
  if (registered) return;
  registerProvider(OpenAIProvider);
  // Ollama stays registered for LOCAL/explicit use only: failoverCandidates()
  // already excludes it from automatic failover unless AI_PROVIDER=ollama.
  registerProvider(OllamaProvider);
  // Only register Anthropic when its key is real — a placeholder credential
  // ("your-anthropic-key") must never occupy a slot in the failover chain.
  if (isAnthropicConfigured()) registerProvider(AnthropicProvider);
  // Keep the generic Groq provider for non-activity callers; activity-specific
  // Groq instances below are restricted to their own fallback chains.
  if (isGroqConfigured()) registerProvider(GroqProvider);
  registerProvider(GeminiProvider);
  // Real fallback: a second Gemini key. A dead/rate-limited primary key now
  // fails over to another Gemini credential (set GEMINI_API_KEY_FALLBACK).
  if (process.env.GEMINI_API_KEY_FALLBACK) {
    registerProvider(createGeminiProvider('gemini-fallback', 'GEMINI_API_KEY_FALLBACK'));
  }
  registerProvider(GeminiDentalProvider);
  registerProvider(GeminiImagingProvider);
  if (process.env.GROQ_API_KEY_DENTAL) registerProvider(GroqDentalProvider);
  if (process.env.GROQ_API_KEY_IMAGING) registerProvider(GroqImagingProvider);
  if ((ENABLED_ACTIVITIES as readonly string[]).includes('dental_lab')) {
    registerProvider(GeminiLabProvider);
    if (process.env.GROQ_API_KEY_LAB) registerProvider(GroqLabProvider);
  }

  const configuredId = process.env.AI_PROVIDER?.trim() || 'openai';
  const configuredProvider = listProviders().find((provider) => provider.id === configuredId);
  const keyNameByProvider: Record<string, string> = {
    openai: 'OPENAI_API_KEY',
    groq: 'GROQ_API_KEY',
    gemini: 'GEMINI_API_KEY',
    'gemini-dental': 'GEMINI_API_KEY_DENTAL',
    'gemini-imaging': 'GEMINI_API_KEY_IMAGING',
    'gemini-lab': 'GEMINI_API_KEY_LAB',
    'groq-dental': 'GROQ_API_KEY_DENTAL',
    'groq-imaging': 'GROQ_API_KEY_IMAGING',
    'groq-lab': 'GROQ_API_KEY_LAB',
    anthropic: 'ANTHROPIC_API_KEY',
    ollama: 'OLLAMA_MODEL',
  };
  const keyName = keyNameByProvider[configuredId];
  if (!configuredProvider || (keyName && !process.env[keyName])) {
    logEvent('ai_provider_configuration_warning', {
      configured_provider: configuredId,
      reason: !configuredProvider ? 'provider_not_registered_or_missing_key' : 'provider_key_missing',
      required_env: keyName,
    }, 'warn');
  } else {
    logEvent('ai_provider_configured', {
      provider: configuredId,
      streaming: Boolean(configuredProvider.stream),
    });
  }
  registered = true;
}

