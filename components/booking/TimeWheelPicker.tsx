'use client';

import React, { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import Picker from 'react-mobile-picker';

export type TimeWheelPeriod = 'am' | 'pm';

export type TimeWheelSlot = {
  iso: string;
  hour24: number;
  hour12: number;
  minute: number;
  period: TimeWheelPeriod;
};

export type TimeWheelSelection = {
  period: TimeWheelPeriod;
  hour24: string;
  minute: string;
};

export function parseTimeWheelSlots(slots: string[]): TimeWheelSlot[] {
  return slots
    .map((iso) => {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return null;

      const hour24 = date.getUTCHours();
      const minute = date.getUTCMinutes();
      return {
        iso,
        hour24,
        hour12: hour24 % 12 || 12,
        minute,
        period: hour24 < 12 ? 'am' : 'pm',
      } satisfies TimeWheelSlot;
    })
    .filter((slot): slot is TimeWheelSlot => slot !== null)
    .sort((a, b) => a.hour24 * 60 + a.minute - (b.hour24 * 60 + b.minute));
}

export function getAvailablePeriods(slots: TimeWheelSlot[]): Record<TimeWheelPeriod, boolean> {
  return {
    am: slots.some((slot) => slot.period === 'am'),
    pm: slots.some((slot) => slot.period === 'pm'),
  };
}

export function getAvailableHours(slots: TimeWheelSlot[], period: TimeWheelPeriod) {
  const hours = new Map<number, number>();
  for (const slot of slots) {
    if (slot.period === period) hours.set(slot.hour24, slot.hour12);
  }
  return Array.from(hours.entries()).map(([hour24, hour12]) => ({
    value: String(hour24).padStart(2, '0'),
    label: String(hour12),
  }));
}

export function getAvailableMinutes(slots: TimeWheelSlot[], period: TimeWheelPeriod, hour24: string) {
  const minutes = new Set(
    slots
      .filter((slot) => slot.period === period && String(slot.hour24).padStart(2, '0') === hour24)
      .map((slot) => slot.minute),
  );
  return Array.from(minutes)
    .sort((a, b) => a - b)
    .map((minute) => String(minute).padStart(2, '0'));
}

export function getInitialTimeWheelSelection(
  slots: TimeWheelSlot[],
  value: string | null,
): TimeWheelSelection | null {
  const slot = slots.find((item) => item.iso === value) ?? slots[0];
  if (!slot) return null;
  return {
    period: slot.period,
    hour24: String(slot.hour24).padStart(2, '0'),
    minute: String(slot.minute).padStart(2, '0'),
  };
}

export function getSelectionForPeriod(
  slots: TimeWheelSlot[],
  current: TimeWheelSelection,
  period: TimeWheelPeriod,
): TimeWheelSelection | null {
  const hours = getAvailableHours(slots, period);
  if (!hours.length) return null;

  const currentHour12 = Number(current.hour24) % 12 || 12;
  const matchingHour24 = (currentHour12 % 12) + (period === 'pm' ? 12 : 0);
  const hour24 = hours.find((hour) => Number(hour.value) === matchingHour24)?.value ?? hours[0].value;
  const minutes = getAvailableMinutes(slots, period, hour24);
  const minute = minutes.includes(current.minute) ? current.minute : minutes[0];

  return { period, hour24, minute };
}

export function findTimeWheelSlot(slots: TimeWheelSlot[], selection: TimeWheelSelection): string | null {
  return slots.find((slot) =>
    slot.period === selection.period
    && String(slot.hour24).padStart(2, '0') === selection.hour24
    && String(slot.minute).padStart(2, '0') === selection.minute,
  )?.iso ?? null;
}

type TimeWheelPickerProps = {
  slots: string[];
  value: string | null;
  onChange: (iso: string) => void;
};

export default function TimeWheelPicker({ slots, value, onChange }: TimeWheelPickerProps) {
  const parsedSlots = useMemo(() => parseTimeWheelSlots(slots), [slots]);
  const [draft, setDraft] = useState<TimeWheelSelection | null>(() =>
    getInitialTimeWheelSelection(parsedSlots, value),
  );

  useEffect(() => {
    setDraft(getInitialTimeWheelSelection(parsedSlots, value));
  }, [parsedSlots, value]);

  const selection = draft ?? getInitialTimeWheelSelection(parsedSlots, value);
  const periods = getAvailablePeriods(parsedSlots);
  if (!selection) return null;

  const hours = getAvailableHours(parsedSlots, selection.period);
  const minutes = getAvailableMinutes(parsedSlots, selection.period, selection.hour24);
  const selectedSlot = findTimeWheelSlot(parsedSlots, selection);

  const selectHour = (hour24: string) => {
    const availableMinutes = getAvailableMinutes(parsedSlots, selection.period, hour24);
    const minute = availableMinutes.includes(selection.minute) ? selection.minute : availableMinutes[0];
    if (minute) setDraft({ ...selection, hour24, minute });
  };

  const selectMinute = (minute: string) => {
    setDraft({ ...selection, minute });
  };

  const moveOption = (options: string[], current: string, direction: -1 | 1) => {
    const currentIndex = options.indexOf(current);
    if (currentIndex < 0 || options.length < 2) return current;
    return options[(currentIndex + direction + options.length) % options.length];
  };

  const onWheelKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    options: string[],
    current: string,
    change: (value: string) => void,
  ) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    change(moveOption(options, current, event.key === 'ArrowUp' ? -1 : 1));
  };

  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-4" dir="rtl">
      <div role="group" aria-label="فترة اليوم" className="inline-flex gap-2">
        <button
          type="button"
          aria-pressed={selection.period === 'am'}
          disabled={!periods.am}
          onClick={() => {
            const next = getSelectionForPeriod(parsedSlots, selection, 'am');
            if (next) setDraft(next);
          }}
          className={`min-h-[44px] touch-manipulation rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
            selection.period === 'am'
              ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-cyan-500/70'
          }`}
        >
          صباحاً
        </button>
        <button
          type="button"
          aria-pressed={selection.period === 'pm'}
          disabled={!periods.pm}
          onClick={() => {
            const next = getSelectionForPeriod(parsedSlots, selection, 'pm');
            if (next) setDraft(next);
          }}
          className={`min-h-[44px] touch-manipulation rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
            selection.period === 'pm'
              ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-cyan-500/70'
          }`}
        >
          مساءً
        </button>
      </div>

      <div className="w-[min(100%,220px)]" dir="ltr">
        <Picker
          value={{ hour: selection.hour24, separator: ':', minute: selection.minute }}
          onChange={(nextValue, key) => {
            if (key === 'hour') selectHour(String(nextValue.hour));
            if (key === 'minute') selectMinute(String(nextValue.minute));
          }}
          height={180}
          itemHeight={36}
          wheelMode="natural"
          aria-label="اختيار الوقت المتاح"
          className="rounded-2xl border border-slate-800 bg-slate-950/60 text-white"
        >
          <Picker.Column
            name="hour"
            role="listbox"
            aria-label="الساعة"
            aria-activedescendant={`time-wheel-hour-${selection.hour24}`}
            tabIndex={0}
            onKeyDown={(event) => onWheelKeyDown(
              event,
              hours.map((hour) => hour.value),
              selection.hour24,
              selectHour,
            )}
          >
            {hours.map((hour) => (
              <Picker.Item
                key={hour.value}
                value={hour.value}
                id={`time-wheel-hour-${hour.value}`}
                role="option"
                aria-selected={selection.hour24 === hour.value}
              >
                {({ selected }) => (
                  <span className={`select-none text-2xl tabular-nums ${selected ? 'font-bold text-cyan-200' : 'text-slate-500'}`}>
                    {hour.label}
                  </span>
                )}
              </Picker.Item>
            ))}
          </Picker.Column>
          <Picker.Column name="separator" className="max-w-5">
            <Picker.Item value=":">
              <span aria-hidden="true" className="text-xl font-semibold text-slate-400">:</span>
            </Picker.Item>
          </Picker.Column>
          <Picker.Column
            name="minute"
            role="listbox"
            aria-label="الدقيقة"
            aria-activedescendant={`time-wheel-minute-${selection.minute}`}
            tabIndex={0}
            onKeyDown={(event) => onWheelKeyDown(event, minutes, selection.minute, selectMinute)}
          >
            {minutes.map((minute) => (
              <Picker.Item
                key={minute}
                value={minute}
                id={`time-wheel-minute-${minute}`}
                role="option"
                aria-selected={selection.minute === minute}
              >
                {({ selected }) => (
                  <span className={`select-none text-2xl tabular-nums ${selected ? 'font-bold text-cyan-200' : 'text-slate-500'}`}>
                    {minute}
                  </span>
                )}
              </Picker.Item>
            ))}
          </Picker.Column>
        </Picker>
      </div>

      <button
        type="button"
        disabled={!selectedSlot}
        onClick={() => {
          if (selectedSlot) onChange(selectedSlot);
        }}
        className="min-h-[48px] w-full max-w-[280px] touch-manipulation rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        تأكيد الوقت
      </button>
    </div>
  );
}
