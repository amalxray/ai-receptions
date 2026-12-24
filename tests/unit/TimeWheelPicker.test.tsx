import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import TimeWheelPicker, {
  getAvailableHours,
  getAvailableMinutes,
  getAvailablePeriods,
  getInitialTimeWheelSelection,
  getSelectionForPeriod,
  parseTimeWheelSlots,
} from '@/components/booking/TimeWheelPicker';

const slots = [
  '2026-09-19T09:15:00.000Z',
  '2026-09-19T09:45:00.000Z',
  '2026-09-19T11:30:00.000Z',
  '2026-09-19T13:15:00.000Z',
  '2026-09-19T21:30:00.000Z',
];

describe('TimeWheelPicker availability options', () => {
  it('derives only hours present in the available slots', () => {
    const parsed = parseTimeWheelSlots(slots);

    expect(getAvailableHours(parsed, 'am')).toEqual([
      { value: '09', label: '9' },
      { value: '11', label: '11' },
    ]);
    expect(getAvailableHours(parsed, 'pm')).toEqual([
      { value: '13', label: '1' },
      { value: '21', label: '9' },
    ]);
  });

  it('derives minutes from the selected hour instead of a fixed interval', () => {
    const parsed = parseTimeWheelSlots(slots);

    expect(getAvailableMinutes(parsed, 'am', '09')).toEqual(['15', '45']);
    expect(getAvailableMinutes(parsed, 'am', '11')).toEqual(['30']);
  });

  it('switches periods while preserving the matching hour and choosing a valid minute', () => {
    const parsed = parseTimeWheelSlots(slots);
    const current = getInitialTimeWheelSelection(parsed, slots[0]);

    expect(current).not.toBeNull();
    expect(getSelectionForPeriod(parsed, current!, 'pm')).toEqual({
      period: 'pm',
      hour24: '21',
      minute: '30',
    });
  });

  it('marks a period unavailable when it has no actual slots', () => {
    const parsed = parseTimeWheelSlots(slots.slice(0, 3));

    expect(getAvailablePeriods(parsed)).toEqual({ am: true, pm: false });
    expect(getSelectionForPeriod(parsed, getInitialTimeWheelSelection(parsed, null)!, 'pm')).toBeNull();
  });

  it('renders only actual wheel values and keeps confirmation separate from scrolling', () => {
    const onChange = vi.fn();
    const markup = renderToStaticMarkup(
      <TimeWheelPicker
        slots={slots.slice(0, 3)}
        value={null}
        onChange={onChange}
      />,
    );

    expect(markup).toContain('dir="ltr"');
    expect(markup).toContain('صباحاً');
    expect(markup).toContain('مساءً');
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('تأكيد الوقت');
    expect(markup).toContain('>9</span>');
    expect(markup).toContain('>15</span>');
    expect(markup).not.toContain('>10</span>');
    expect(onChange).not.toHaveBeenCalled();
  });
});
