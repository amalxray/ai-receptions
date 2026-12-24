'use client';

import React, { useEffect, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import Section from './shared/Section';
import Toggle from './shared/Toggle';
import type { InfoFormState, PageConfig, UpdateFn, ReloadFn, PublicContactField } from './shared/types';
import { validatePublicContactValue, SOCIAL_FIELD_KEYS, SOCIAL_ICONS, SOCIAL_LABELS, SECTION_LABELS } from './SocialContactForm';
import {
  normalizeSocialShareSettings,
  SOCIAL_SHARE_ITEMS,
  type SocialShareItem,
} from '@/lib/services/socialShareSettings';

type Props = {
  config: PageConfig;
  form: Record<PublicContactField, string>;
  setForm: React.Dispatch<React.SetStateAction<Record<PublicContactField, string>>>;
  update: UpdateFn;
  saving: boolean;
  onSaveSocialLinks: () => void;
  toggleSection: (key: string, v: boolean) => void;
  toggleService: (id: string) => void;
  toggleProvider: (id: string) => void;
};

const SHARE_LABELS: Record<SocialShareItem, string> = {
  facebook: 'فيسبوك',
  x: 'X',
  instagram: 'إنستغرام',
  whatsapp: 'واتساب',
  share: 'مشاركة',
};

function SortableShareRow({ id, index }: { id: SocialShareItem; index: number }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-3 rounded-xl border bg-slate-950 px-3 py-3 ${isDragging ? 'z-10 border-cyan-400 shadow-lg' : 'border-slate-700'}`}
    >
      <button
        type="button"
        aria-label={`اسحب لترتيب ${SHARE_LABELS[id]}`}
        className="cursor-grab touch-none rounded-lg px-2 py-1 text-lg text-slate-400 hover:bg-slate-800 active:cursor-grabbing"
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      <span className="flex-1 text-sm font-semibold text-slate-200">{SHARE_LABELS[id]}</span>
      <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-800 text-xs font-bold text-slate-400">{index + 1}</span>
    </li>
  );
}

function SocialShareSettingsEditor({ config, update, saving }: { config: PageConfig; update: UpdateFn; saving: boolean }) {
  const [settings, setSettings] = useState(() => normalizeSocialShareSettings(config.social_share));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    setSettings(normalizeSocialShareSettings(config.social_share));
  }, [config.social_share]);

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = settings.order.indexOf(active.id as SocialShareItem);
    const to = settings.order.indexOf(over.id as SocialShareItem);
    if (from < 0 || to < 0) return;
    setSettings((current) => ({ ...current, order: arrayMove(current.order, from, to) }));
    setMessage(null);
  };

  const save = async () => {
    setMessage(null);
    setError(null);
    try {
      const saved = await update({ social_share: settings });
      if (saved !== true) throw new Error('تعذر حفظ إعدادات المشاركة');
      setMessage('تم حفظ إعدادات أزرار المشاركة');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر حفظ إعدادات المشاركة');
    }
  };

  return (
    <Section title="خيارات أزرار المشاركة" subtitle="اسحب الأزرار لتغيير ترتيب ظهورها، ويمكنك إخفاء أي زر.">
      <div className="grid gap-3 sm:grid-cols-2">
        {SOCIAL_SHARE_ITEMS.map((item) => (
          <Toggle
            key={item}
            checked={settings.enabled[item]}
            onChange={(enabled) => {
              setSettings((current) => ({ ...current, enabled: { ...current.enabled, [item]: enabled } }));
              setMessage(null);
            }}
            label={`إظهار ${SHARE_LABELS[item]}`}
          />
        ))}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={settings.order} strategy={verticalListSortingStrategy}>
          <ol className="mt-4 space-y-2" aria-label="ترتيب أزرار المشاركة">
            {settings.order.map((id, index) => <SortableShareRow key={id} id={id} index={index} />)}
          </ol>
        </SortableContext>
      </DndContext>
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving}
        className="mt-4 rounded-full bg-gradient-to-l from-cyan-500 to-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving ? 'جارٍ الحفظ...' : 'حفظ إعدادات المشاركة'}
      </button>
      {message && <p role="status" className="mt-3 text-sm text-emerald-400">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
    </Section>
  );
}

/** Content tab (moved verbatim): contact + sections + services + providers. */
export default function ContentTab({ config, form, setForm, update, saving, onSaveSocialLinks, toggleSection, toggleService, toggleProvider }: Props) {
  return (
    <div className="space-y-4">
      <SocialShareSettingsEditor config={config} update={update} saving={saving} />
      <Section title="روابط التواصل" subtitle="تظهر في قسم التواصل بالصفحة العامة.">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSaveSocialLinks();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {SOCIAL_FIELD_KEYS.map((key) => {
              const error = validatePublicContactValue(key, form[key]);
              const baseClass = `w-full rounded-lg border bg-slate-950 px-3 py-2 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 ${error ? 'border-red-500/50 bg-red-950/30 text-red-200' : 'border-slate-700 text-slate-100 hover:border-slate-600'}`;
              return (
                <label key={key} className="block">
                  <span className="mb-1 flex items-center gap-2 text-sm font-medium text-slate-400">
                    <span aria-hidden="true">{SOCIAL_ICONS[key]}</span>
                    {SOCIAL_LABELS[key]}
                  </span>
                  <input
                    type={key === 'email' ? 'email' : key === 'website' ? 'url' : 'text'}
                    value={form[key]}
                    onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                    placeholder={
                      key === 'email'
                        ? 'example@clinic.com'
                        : key === 'website'
                          ? 'https://example.com'
                          : key === 'whatsapp'
                            ? '970599123456'
                            : key === 'facebook'
                              ? 'https://facebook.com/...'
                              : 'https://instagram.com/...'
                    }
                    aria-invalid={Boolean(error)}
                    className={baseClass}
                  />
                  {key === 'whatsapp' ? (
                    <span className="mt-1 block text-xs text-slate-500">
                      أدخل الرقم مع رمز الدولة (مثال: 970599123456) أو رابط واتساب كامل
                    </span>
                  ) : null}
                  {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : null}
                </label>
              );
            })}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="mt-4 rounded-full bg-gradient-to-l from-cyan-500 to-emerald-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition-all hover:shadow-[0_0_20px_rgba(34,211,238,0.45)] hover:scale-[1.02] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ روابط التواصل'}
          </button>
        </form>
      </Section>

      <Section title="أقسام الصفحة" subtitle="أظهر أو أخفِ كل قسم. الأقسام المخفية لا تعرض محتوى فارغًا.">
        <div className="grid gap-3 sm:grid-cols-2">
          {Object.entries(SECTION_LABELS).map(([key, label]) => (
            <Toggle key={key} checked={config.sections[key] ?? false} onChange={(v) => toggleSection(key, v)} label={label} />
          ))}
        </div>
      </Section>

      <Section title="الخدمات" subtitle="اختر الخدمات التي تظهر في الصفحة العامة. الإخفاء لا يؤثر على الحجز.">
        {config.services.length === 0 ? (
          <p className="text-sm text-slate-400">لا توجد خدمات نشطة بعد. أضف خدمات من صفحة «الخدمات».</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {config.services.map((s) => (
              <Toggle key={s.id} checked={!config.hidden_services.includes(s.id)} onChange={() => toggleService(s.id)} label={s.name} />
            ))}
          </div>
        )}
      </Section>

      <Section title="مقدمو الخدمة" subtitle="اختر من يظهر في الصفحة العامة. لا يؤثر على تخصيص الحجز.">
        {config.providers.length === 0 ? (
          <p className="text-sm text-slate-400">لا يوجد مقدمو خدمة بعد. أضفهم من صفحة «مقدمو الخدمة».</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {config.providers.map((p) => (
              <Toggle key={p.id} checked={!config.hidden_providers.includes(p.id)} onChange={() => toggleProvider(p.id)} label={`${p.name}${p.specialty ? ` — ${p.specialty}` : ''}`} />
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
