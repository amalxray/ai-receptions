import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  ids: [] as string[],
  archivedIds: [] as string[],
  update: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== 'prospects') throw new Error(`Unexpected table: ${table}`);
      const query = {
        update: (value: Record<string, unknown>) => {
          state.update = value;
          return query;
        },
        in: (column: string, ids: string[]) => {
          expect(column).toBe('id');
          state.ids = ids;
          return query;
        },
        neq: (column: string, value: string) => {
          expect(column).toBe('status');
          expect(value).toBe('archived');
          return query;
        },
        select: async (columns: string) => {
          expect(columns).toBe('id');
          return { data: state.archivedIds.map((id) => ({ id })), error: null };
        },
      };
      return query;
    },
  },
}));

import { archiveProspectRows } from '@/lib/services/prospecting/archiveProspectRows';
import { synchronizeSelectedProspectIds } from '@/lib/services/prospecting/prospectSelection';
import { SelectedProspectActions } from '@/components/admin/ProspectEmailTable';

describe('prospect bulk actions', () => {
  beforeEach(() => {
    state.ids = [];
    state.archivedIds = [];
    state.update = null;
  });

  it('enables edit for one selected prospect', () => {
    const markup = renderToStaticMarkup(
      <SelectedProspectActions
        selectedCount={1}
        disabled={false}
        onEdit={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(markup).toContain('إجراءات للمحدد (1)');
    expect(markup).toMatch(/<button[^>]*>.*?تعديل.*?<\/button>/s);
    expect(markup).not.toMatch(/<button[^>]*disabled=""[^>]*>.*?تعديل.*?<\/button>/s);
  });

  it('disables edit when multiple prospects are selected', () => {
    const markup = renderToStaticMarkup(
      <SelectedProspectActions
        selectedCount={3}
        disabled={false}
        onEdit={() => {}}
        onArchive={() => {}}
        onDelete={() => {}}
      />,
    );

    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>.*?تعديل.*?<\/button>/s);
  });

  it('archives all selected IDs and returns the archived count', async () => {
    const ids = ['prospect-1', 'prospect-2', 'prospect-3'];
    state.archivedIds = ids;

    await expect(archiveProspectRows(ids)).resolves.toBe(3);

    expect(state.ids).toEqual(ids);
    expect(state.update).toEqual({ status: 'archived' });
  });

  it('clears selection when the visible rows change', () => {
    expect(synchronizeSelectedProspectIds(
      ['prospect-1', 'prospect-2'],
      ['prospect-1', 'prospect-2'],
      ['prospect-1', 'prospect-3'],
    )).toEqual([]);
  });
});
