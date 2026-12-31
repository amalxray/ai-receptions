import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  FdiToothPlanChart,
  assignmentsOverlap,
  getFdiTeeth,
  getToothKind,
  getToothKindLabel,
  getLinkedPlanItems,
  getToothSource,
  type FdiToothPlanItem,
} from '@/components/dashboard/patients/FdiToothPlanChart';
import type { FdiToothAssignment } from '@/lib/patients/treatmentPlans';

function assignment(tooth_numbers: number[]): FdiToothAssignment {
  return { system: 'FDI', scope: 'teeth', tooth_numbers };
}

const fullMouth: FdiToothAssignment = { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] };

const items: FdiToothPlanItem[] = [
  { id: 'a', status: 'required', tooth_assignment: assignment([16]) },
  { id: 'b', status: 'completed', tooth_assignment: assignment([26]) },
  { id: 'c', status: 'deferred', tooth_assignment: assignment([11, 12]) },
  { id: 'd', status: 'in_progress', tooth_assignment: fullMouth },
];

function render(overrides: Partial<{
  dentition: 'permanent' | 'primary' | 'all';
  assignment: FdiToothAssignment;
  items: FdiToothPlanItem[];
  model: 'realistic' | '3d' | 'medical' | 'clinical';
  readOnly: boolean;
}> = {}) {
  return renderToStaticMarkup(createElement(FdiToothPlanChart, {
    dentition: 'all',
    assignment: assignment([16, 26]),
    items,
    onAssignmentChange: () => {},
    ...overrides,
  }));
}

describe('FdiToothPlanChart approved designs', () => {
  it('renders 52 unique teeth across both dentitions', () => {
    expect(getFdiTeeth('permanent')).toHaveLength(32);
    expect(getFdiTeeth('primary')).toHaveLength(20);
    expect(getFdiTeeth('all')).toHaveLength(52);
    expect(new Set(getFdiTeeth('all')).size).toBe(52);
  });

  it('uses distinct anatomy labels for incisors, canines, premolars, and molars', () => {
    expect(getToothKindLabel(getToothKind(11, 'permanent'))).toBe('قاطع مركزي');
    expect(getToothKindLabel(getToothKind(12, 'permanent'))).toBe('قاطع جانبي');
    expect(getToothKindLabel(getToothKind(13, 'permanent'))).toBe('ناب');
    expect(getToothKindLabel(getToothKind(14, 'permanent'))).toBe('ضاحك');
    expect(getToothKindLabel(getToothKind(16, 'permanent'))).toBe('ضرس دائم');
    expect(getToothKindLabel(getToothKind(54, 'primary'))).toBe('ضرس لبني');
  });

  it('renders all 52 teeth by default in the all view with the 3D model active', () => {
    const markup = render();
    const rendered = Array.from(markup.matchAll(/data-fdi-tooth="(\d+)"/g)).map((match) => Number(match[1]));
    expect(rendered).toHaveLength(52);
    expect(new Set(rendered).size).toBe(52);
    expect(markup).toContain('data-model="3d"');
    expect(markup).toContain('data-dentition="all"');
    expect(markup).toContain('data-tooth-count="52"');
    expect(markup).toContain('data-render="image"');
  });

  it('uses only existing measured assets for the 3D model', () => {
    const measuredDir = resolve(process.cwd(), 'public/dental-teeth/measured');
    const sources = new Set(getFdiTeeth('all').map((number) => getToothSource(number, number >= 50 ? 'primary' : 'permanent')));
    expect(sources.size).toBeGreaterThan(0);
    for (const source of Array.from(sources)) expect(existsSync(resolve(measuredDir, `${source}.svg`))).toBe(true);
  });

  it('supports all four approved models with the correct rendering path', () => {
    const models = ['realistic', '3d', 'medical', 'clinical'] as const;
    for (const model of models) {
      const markup = render({ model });
      expect(markup).toContain(`data-model="${model}"`);
      if (model === '3d') {
        expect(markup).toContain('data-render="image"');
        expect(markup).toMatch(/<image[\s>]/);
      } else {
        expect(markup).toContain('data-render="svg"');
        expect(markup).not.toMatch(/<image[\s>]/);
      }
    }
  });

  it('keeps the selected teeth when switching models', () => {
    const realistic = render({ model: 'realistic' });
    const clinical = render({ model: 'clinical' });
    expect(realistic.match(/data-selected="true"/g) ?? []).toHaveLength(2);
    expect(clinical.match(/data-selected="true"/g) ?? []).toHaveLength(2);
    expect(realistic).toContain('data-fdi-tooth="16"');
    expect(clinical).toContain('data-fdi-tooth="16"');
    expect(clinical).toContain('data-selected="true"');
  });

  it('keeps Arabic labels RTL and lays FDI quadrants out in patient-facing order', () => {
    const markup = render();
    const rendered = Array.from(markup.matchAll(/data-fdi-tooth="(\d+)"/g)).map((match) => Number(match[1]));
    expect(markup).toContain('dir="ltr"');
    expect(markup).toContain('dir="rtl"');
    expect(rendered).toHaveLength(52);
    expect(rendered.slice(0, 16)).toEqual([18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]);
    expect(rendered.slice(16, 32)).toEqual([48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38]);
    expect(rendered.slice(32)).toEqual([55, 54, 53, 52, 51, 61, 62, 63, 64, 65, 85, 84, 83, 82, 81, 71, 72, 73, 74, 75]);
    expect(markup).toContain('<bdi dir="ltr">18→11</bdi>');
    expect(markup).toContain('<bdi dir="ltr">48→41</bdi>');
    expect(markup).toContain('grid-cols-4 gap-1 sm:grid-cols-8 sm:gap-1.5');
  });

  it('keeps tooth selection disabled in read-only mode', () => {
    const markup = render({ readOnly: true, assignment: assignment([16]) });
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('data-tooth-state="planned"');
  });

  it('links plan items by tooth and detects duplicates and full-mouth overlap', () => {
    expect(getLinkedPlanItems(items, assignment([11, 16, 26])).map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(getLinkedPlanItems(items, assignment([18])).map((item) => item.id)).toEqual(['d']);
    expect(getLinkedPlanItems(items, fullMouth)).toHaveLength(4);
    expect(assignmentsOverlap(assignment([16]), assignment([16, 26]))).toBe(true);
    expect(assignmentsOverlap(assignment([11]), assignment([21]))).toBe(false);
    expect(assignmentsOverlap(assignment([]), assignment([16]))).toBe(false);
    expect(assignmentsOverlap(fullMouth, assignment([16]))).toBe(true);
  });
});