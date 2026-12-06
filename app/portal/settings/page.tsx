'use client';

import { useEffect, useState } from 'react';

const channels = [
  { value: 'email', label: 'البريد الإلكتروني' },
  { value: 'sms', label: 'الرسائل النصية' },
  { value: 'whatsapp', label: 'واتساب' },
  { value: 'telegram', label: 'تيليجرام' },
] as const;

type Channel = (typeof channels)[number]['value'];
type Preferences = {
  opt_out: boolean;
  channels: Channel[];
  dnd_start: string | null;
  dnd_end: string | null;
};

const defaultPreferences: Preferences = {
  opt_out: false,
  channels: ['email'],
  dnd_start: null,
  dnd_end: null,
};

function isChannel(value: string): value is Channel {
  return channels.some((channel) => channel.value === value);
}

export default function PortalSettingsPage() {
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadPreferences() {
      try {
        const response = await fetch('/api/portal/notification-preferences', { credentials: 'include' });
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'سجّل الدخول إلى البوابة لعرض تفضيلاتك.' : 'تعذر تحميل التفضيلات.');
        const body = await response.json() as { data: (Partial<Preferences> & { channels?: string[] }) | null };
        if (cancelled) return;
        const stored = body.data;
        setPreferences({
          opt_out: stored?.opt_out ?? false,
          channels: stored?.channels?.filter(isChannel).length
            ? stored.channels.filter(isChannel)
            : defaultPreferences.channels,
          dnd_start: stored?.dnd_start ?? null,
          dnd_end: stored?.dnd_end ?? null,
        });
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل التفضيلات.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadPreferences();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleChannel(channel: Channel) {
    setPreferences((current) => {
      const selected = current.channels.includes(channel);
      if (selected && current.channels.length === 1) return current;
      return {
        ...current,
        channels: selected
          ? current.channels.filter((value) => value !== channel)
          : [...current.channels, channel],
      };
    });
    setSaved(false);
  }

  async function savePreferences(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch('/api/portal/notification-preferences', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preferences),
      });
      if (!response.ok) throw new Error('تعذر حفظ التفضيلات. حاول مجددًا.');
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ التفضيلات.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main dir="rtl" style={{ maxWidth: 640, margin: '40px auto', padding: 24 }}>
      <h1 style={{ fontSize: 20 }}>تفضيلات الإشعارات</h1>
      {loading ? (
        <p role="status" style={{ marginTop: 16 }}>جارٍ تحميل التفضيلات…</p>
      ) : (
        <form onSubmit={savePreferences} style={{ display: 'grid', gap: 16, marginTop: 16 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={preferences.opt_out}
              onChange={(event) => {
                setPreferences((current) => ({ ...current, opt_out: event.target.checked }));
                setSaved(false);
              }}
            />
            إيقاف رسائل التذكير والمتابعة
          </label>

          <fieldset style={{ display: 'grid', gap: 8 }}>
            <legend style={{ marginBottom: 8 }}>قنوات الرسائل المفضلة</legend>
            {channels.map((channel) => (
              <label key={channel.value} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={preferences.channels.includes(channel.value)}
                  onChange={() => toggleChannel(channel.value)}
                />
                {channel.label}
              </label>
            ))}
          </fieldset>

          <fieldset style={{ display: 'grid', gap: 8 }}>
            <legend style={{ marginBottom: 8 }}>وقت عدم الإزعاج (اختياري)</legend>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              يبدأ
              <input
                type="time"
                value={preferences.dnd_start ?? ''}
                onChange={(event) => {
                  setPreferences((current) => ({ ...current, dnd_start: event.target.value || null }));
                  setSaved(false);
                }}
              />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              ينتهي
              <input
                type="time"
                value={preferences.dnd_end ?? ''}
                onChange={(event) => {
                  setPreferences((current) => ({ ...current, dnd_end: event.target.value || null }));
                  setSaved(false);
                }}
              />
            </label>
          </fieldset>

          <p style={{ color: '#666', fontSize: 13 }}>
            تطبق هذه الخيارات على رسائل المتابعة التي ترسلها العيادة، ولا تغيّر إعدادات إشعارات المتصفح.
          </p>
          {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}
          {saved && <p role="status" style={{ color: '#067647' }}>تم حفظ التفضيلات.</p>}
          <button type="submit" disabled={saving} style={{ padding: 10, borderRadius: 8, cursor: 'pointer' }}>
            {saving ? 'جارٍ الحفظ…' : 'حفظ التفضيلات'}
          </button>
        </form>
      )}
    </main>
  );
}
