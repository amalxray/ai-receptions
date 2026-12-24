export const SOCIAL_SHARE_ITEMS = ['share', 'whatsapp', 'facebook', 'instagram', 'x'] as const;

export type SocialShareItem = (typeof SOCIAL_SHARE_ITEMS)[number];

export type SocialShareSettings = {
  order: SocialShareItem[];
  enabled: Record<SocialShareItem, boolean>;
  instagramUrl?: string;
};

export type SocialShareSettingsPatch = {
  order?: SocialShareItem[];
  enabled?: Partial<Record<SocialShareItem, boolean>>;
};

export const DEFAULT_SOCIAL_SHARE_SETTINGS: Pick<SocialShareSettings, 'order' | 'enabled'> = {
  order: [...SOCIAL_SHARE_ITEMS],
  enabled: {
    facebook: true,
    x: true,
    instagram: true,
    whatsapp: true,
    share: true,
  },
};

export function normalizeSocialShareSettings(input: unknown): Pick<SocialShareSettings, 'order' | 'enabled'> {
  const raw = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const storedOrder = Array.isArray(raw.order)
    ? raw.order.filter((item): item is SocialShareItem =>
        typeof item === 'string' && SOCIAL_SHARE_ITEMS.includes(item as SocialShareItem)
      )
    : [];
  const order: SocialShareItem[] = [];
  for (const item of [...storedOrder, ...SOCIAL_SHARE_ITEMS]) {
    if (!order.includes(item)) order.push(item);
  }

  const storedEnabled = raw.enabled && typeof raw.enabled === 'object' && !Array.isArray(raw.enabled)
    ? raw.enabled as Record<string, unknown>
    : {};
  const enabled = { ...DEFAULT_SOCIAL_SHARE_SETTINGS.enabled };
  for (const item of SOCIAL_SHARE_ITEMS) {
    if (typeof storedEnabled[item] === 'boolean') enabled[item] = storedEnabled[item] as boolean;
  }

  return { order, enabled };
}
