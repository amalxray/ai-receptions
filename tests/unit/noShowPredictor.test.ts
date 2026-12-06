import { describe, expect, it } from 'vitest';
import { calculateNoShowRisk } from '@/lib/services/noShowPredictor';

const appointment = {
  appointment_date: '2026-12-09',
  appointment_time: '14:00',
  scheduled_at: '2026-12-09T14:00:00.000Z',
  created_at: '2026-12-08T10:00:00.000Z',
};

describe('calculateNoShowRisk', () => {
  it('returns a low score when there are no relevant risk signals', () => {
    expect(calculateNoShowRisk(appointment, [])).toEqual({
      score: 0,
      level: 'low',
      reasons: [],
    });
  });

  it('scores previous no-shows and cancellations with capped contributions', () => {
    const history = [
      { status: 'no_show', appointment_date: '2026-10-01' },
      { status: 'no_show', appointment_date: '2026-11-01' },
      { status: 'no_show', appointment_date: '2026-11-15' },
      { status: 'cancelled', appointment_date: '2026-10-02' },
      { status: 'canceled', appointment_date: '2026-10-03' },
      { status: 'cancelled', appointment_date: '2026-10-04' },
      { status: 'cancelled', appointment_date: '2026-10-05' },
    ];

    expect(calculateNoShowRisk(appointment, history)).toMatchObject({
      score: 55,
      level: 'medium',
    });
  });

  it('adds a small risk signal for a morning appointment', () => {
    const result = calculateNoShowRisk({
      ...appointment,
      appointment_time: '09:00',
      scheduled_at: '2026-12-09T09:00:00.000Z',
    }, []);

    expect(result.score).toBe(5);
    expect(result.reasons).toContain('الموعد في الفترة الصباحية');
  });

  it('combines history, evening, week-boundary, and long-lead-time signals', () => {
    const result = calculateNoShowRisk({
      appointment_date: '2026-12-07',
      appointment_time: '18:00',
      scheduled_at: '2026-12-07T18:00:00.000Z',
      created_at: '2026-11-20T10:00:00.000Z',
    }, [
      { status: 'no_show', appointment_date: '2026-11-01' },
      { status: 'no_show', appointment_date: '2026-11-15' },
    ]);

    expect(result.score).toBe(65);
    expect(result.level).toBe('high');
    expect(result.reasons).toHaveLength(4);
  });

  it('does not count appointments on or after the target appointment', () => {
    const result = calculateNoShowRisk(appointment, [
      { status: 'no_show', scheduled_at: '2026-12-09T15:00:00.000Z' },
      { status: 'no_show', appointment_date: '2026-12-10' },
      { status: 'cancelled', appointment_date: '2026-12-10' },
    ]);

    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
  });
});
