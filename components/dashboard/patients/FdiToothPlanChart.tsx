'use client';

import React, { useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { FdiToothAssignment } from '@/lib/patients/treatmentPlans';

export type FdiToothPlanItem = {
  id: string;
  status: 'required' | 'in_progress' | 'completed' | 'deferred' | 'cancelled';
  tooth_assignment: FdiToothAssignment;
};

export type FdiToothDentition = 'permanent' | 'primary' | 'all';
export type FdiToothModel = 'realistic' | '3d' | 'medical' | 'clinical';

type ToothState = 'none' | 'watch' | 'planned' | 'completed';
type ToothKind = 'central-incisor' | 'lateral-incisor' | 'canine' | 'premolar' | 'molar' | 'primary-molar';
type Quadrant = {
  label: string;
  arch: 'upper' | 'lower';
  side: 'right' | 'left';
  dentition: 'permanent' | 'primary';
  numbers: number[];
};

export const FDI_TOOTH_MODELS: ReadonlyArray<{ id: FdiToothModel; label: string }> = [
  { id: 'realistic', label: 'تشريحي واقعي' },
  { id: '3d', label: 'ثلاثي الأبعاد' },
  { id: 'medical', label: 'تشريحي طبي' },
  { id: 'clinical', label: 'سريري واقعي' },
];

export const DEFAULT_FDI_TOOTH_MODEL: FdiToothModel = '3d';

const PERMANENT_QUADRANTS: Quadrant[] = [
  { label: 'الفك العلوي الأيمن · 18→11', arch: 'upper', side: 'right', dentition: 'permanent', numbers: [18, 17, 16, 15, 14, 13, 12, 11] },
  { label: 'الفك العلوي الأيسر · 21→28', arch: 'upper', side: 'left', dentition: 'permanent', numbers: [21, 22, 23, 24, 25, 26, 27, 28] },
  { label: 'الفك السفلي الأيسر · 31→38', arch: 'lower', side: 'left', dentition: 'permanent', numbers: [31, 32, 33, 34, 35, 36, 37, 38] },
  { label: 'الفك السفلي الأيمن · 48→41', arch: 'lower', side: 'right', dentition: 'permanent', numbers: [48, 47, 46, 45, 44, 43, 42, 41] },
];

const PRIMARY_QUADRANTS: Quadrant[] = [
  { label: 'الفك العلوي الأيمن · 55→51', arch: 'upper', side: 'right', dentition: 'primary', numbers: [55, 54, 53, 52, 51] },
  { label: 'الفك العلوي الأيسر · 61→65', arch: 'upper', side: 'left', dentition: 'primary', numbers: [61, 62, 63, 64, 65] },
  { label: 'الفك السفلي الأيسر · 71→75', arch: 'lower', side: 'left', dentition: 'primary', numbers: [71, 72, 73, 74, 75] },
  { label: 'الفك السفلي الأيمن · 85→81', arch: 'lower', side: 'right', dentition: 'primary', numbers: [85, 84, 83, 82, 81] },
];

const ALL_QUADRANTS: Quadrant[] = [...PERMANENT_QUADRANTS, ...PRIMARY_QUADRANTS];

const SHAPE_PATHS: Record<Exclude<ToothKind, 'primary-molar'>, { crown: string; roots: string[] }> = {
  'central-incisor': {
    crown: 'M14 42 Q10 36 13 29 L18 25 Q26 23 34 25 L39 29 Q42 36 38 42 L34 58 Q26 63 18 58 Z',
    roots: ['M20 42 C19 32 21 18 24 8 Q26 4 28 8 C31 18 33 32 32 42 Z'],
  },
  'lateral-incisor': {
    crown: 'M16 42 Q13 36 16 30 L20 26 Q26 24 32 26 L36 30 Q39 36 36 42 L33 57 Q26 62 19 57 Z',
    roots: ['M21 42 C20 33 22 19 24 9 Q26 5 28 9 C30 19 32 33 31 42 Z'],
  },
  canine: {
    crown: 'M12 42 Q9 38 12 33 L21 32 L26 22 L31 32 L40 33 Q43 38 40 42 L36 59 Q26 64 16 59 Z',
    roots: ['M18 42 C16 28 20 11 23 4 Q26 0 29 4 C32 11 36 28 34 42 Z'],
  },
  premolar: {
    crown: 'M10 43 Q8 39 11 34 L17 30 L22 34 L26 27 L30 34 L35 30 L41 34 Q44 39 42 43 L38 57 Q26 63 14 57 Z',
    roots: ['M15 43 C12 31 14 17 19 8 Q22 5 25 12 L26 43 Z', 'M26 43 L27 12 Q30 5 33 8 C38 17 40 31 37 43 Z'],
  },
  molar: {
    crown: 'M8 44 Q6 40 9 34 L15 29 L21 33 L26 27 L31 33 L37 29 L43 34 Q46 40 44 44 L40 57 Q26 64 12 57 Z',
    roots: ['M13 43 C10 32 12 18 17 7 Q20 4 23 9 L26 43 Z', 'M26 43 L29 9 Q32 4 35 7 C40 18 42 32 39 43 Z', 'M27 43 L30 10 Q33 4 36 8 C41 18 43 31 40 43 Z'],
  },
};

const STATE_LABELS: Record<ToothState, string> = {
  none: 'بلا إجراء',
  watch: 'مؤجل',
  planned: 'داخل الخطة',
  completed: 'مكتمل في الخطة',
};

const STATE_BADGES: Record<ToothState, string> = {
  none: 'bg-slate-100 text-slate-700',
  watch: 'bg-amber-100 text-amber-900',
  planned: 'bg-blue-100 text-blue-900',
  completed: 'bg-emerald-100 text-emerald-900',
};

const STATE_DOTS: Record<ToothState, string> = {
  none: 'bg-slate-400',
  watch: 'bg-amber-500',
  planned: 'bg-blue-600',
  completed: 'bg-emerald-600',
};

export function inferDentitionFromFdiAssignment(
  assignment: FdiToothAssignment,
  fallback: 'permanent' | 'primary' = 'permanent',
): 'permanent' | 'primary' {
  if (assignment.scope !== 'teeth' || assignment.tooth_numbers.length === 0) return fallback;
  const quadrants = assignment.tooth_numbers.map((number) => Math.floor(number / 10));
  const hasPermanent = quadrants.some((quadrant) => quadrant >= 1 && quadrant <= 4);
  const hasPrimary = quadrants.some((quadrant) => quadrant >= 5 && quadrant <= 8);
  if (hasPrimary && !hasPermanent) return 'primary';
  return 'permanent';
}

export function getFdiQuadrants(dentition: FdiToothDentition): Quadrant[] {
  if (dentition === 'permanent') return PERMANENT_QUADRANTS;
  if (dentition === 'primary') return PRIMARY_QUADRANTS;
  return ALL_QUADRANTS;
}

export function getFdiTeeth(dentition: FdiToothDentition): number[] {
  return getFdiQuadrants(dentition).flatMap((quadrant) => quadrant.numbers);
}

export function getToothKind(number: number, dentition: 'permanent' | 'primary'): ToothKind {
  const position = number % 10;
  if (position === 1) return 'central-incisor';
  if (position === 2) return 'lateral-incisor';
  if (position === 3) return 'canine';
  if (dentition === 'primary') return 'primary-molar';
  return position <= 5 ? 'premolar' : 'molar';
}

export function getToothKindLabel(kind: ToothKind): string {
  if (kind === 'central-incisor') return 'قاطع مركزي';
  if (kind === 'lateral-incisor') return 'قاطع جانبي';
  if (kind === 'canine') return 'ناب';
  if (kind === 'premolar') return 'ضاحك';
  if (kind === 'primary-molar') return 'ضرس لبني';
  return 'ضرس دائم';
}

export function getSurfaceGuidance(kind: ToothKind): string {
  return kind === 'premolar' || kind === 'molar' || kind === 'primary-molar' ? 'إطباق' : 'مدّ';
}

export function assignmentsOverlap(
  left: FdiToothAssignment,
  right: FdiToothAssignment,
): boolean {
  if (left.scope === 'full_mouth' || right.scope === 'full_mouth') return true;
  return left.tooth_numbers.some((number) => right.tooth_numbers.includes(number));
}

export function getLinkedPlanItems<T extends { tooth_assignment: FdiToothAssignment }>(
  items: readonly T[],
  assignment: FdiToothAssignment,
): T[] {
  if (assignment.scope === 'full_mouth') return [...items];
  return items.filter((item) =>
    item.tooth_assignment.scope === 'full_mouth'
      || (item.tooth_assignment.scope === 'teeth'
        && item.tooth_assignment.tooth_numbers.some((number) => assignment.tooth_numbers.includes(number))),
  );
}

export function getToothSource(number: number, dentition: 'permanent' | 'primary'): string {
  if (dentition === 'primary') {
    if (number >= 51 && number <= 55) return String(number);
    if (number >= 61 && number <= 65) return String(number - 10);
    if (number >= 71 && number <= 75) return String(number);
    return String(number - 10);
  }
  if (number >= 11 && number <= 18) return String(number);
  if (number >= 21 && number <= 28) return String(number - 10);
  if (number >= 31 && number <= 38) return String(number);
  return String(number - 10);
}

function toothState(number: number, items: readonly FdiToothPlanItem[]): ToothState {
  const linked = items.filter((item) => item.tooth_assignment.scope === 'full_mouth'
    || (item.tooth_assignment.scope === 'teeth' && item.tooth_assignment.tooth_numbers.includes(number)));
  if (linked.some((item) => item.status === 'required' || item.status === 'in_progress')) return 'planned';
  if (linked.some((item) => item.status === 'deferred')) return 'watch';
  if (linked.some((item) => item.status === 'completed')) return 'completed';
  return 'none';
}

function ToothImage({ number, dentition, arch, side }: {
  number: number;
  dentition: 'permanent' | 'primary';
  arch: Quadrant['arch'];
  side: Quadrant['side'];
}) {
  return (
    <svg viewBox="0 0 52 72" className="h-full w-full" aria-hidden="true">
      <g transform={arch === 'lower' ? 'rotate(180 26 36)' : undefined}>
        <g transform={side === 'right' ? 'translate(52 0) scale(-1 1)' : undefined}>
          <g transform={dentition === 'primary' ? 'translate(5 4) scale(.81 .88)' : undefined}>
            <image
              href={`/dental-teeth/measured/${getToothSource(number, dentition)}.svg`}
              x="0"
              y="0"
              width="52"
              height="72"
              preserveAspectRatio="xMidYMid meet"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}

function ToothDrawing({ kind, arch, side, dentition, model }: {
  kind: ToothKind;
  arch: Quadrant['arch'];
  side: Quadrant['side'];
  dentition: 'permanent' | 'primary';
  model: Exclude<FdiToothModel, '3d'>;
}) {
  const shape = SHAPE_PATHS[kind === 'primary-molar' ? 'molar' : kind];
  const roots = (kind === 'molar' || kind === 'primary-molar') && arch === 'lower'
    ? shape.roots.slice(0, 2)
    : shape.roots;
  const fissures = kind === 'central-incisor' || kind === 'lateral-incisor'
    ? 'M15 33Q26 36 37 33M26 36V42M16 46Q26 49 36 46'
    : kind === 'canine'
      ? 'M26 28V39M17 45Q26 48 35 45'
      : kind === 'premolar'
        ? 'M16 37L21 41L26 36L31 41L36 37M26 37V49'
        : kind === 'primary-molar'
          ? 'M14 35L20 40L26 35L32 40L38 35M20 40L17 47M32 40L35 47M26 35V49M17 48Q26 51 35 48'
          : arch === 'lower'
            ? 'M13 35L19 40L24 35L29 40L34 35L39 40M19 40L17 47M29 40L31 47M24 35V49M17 48Q26 51 35 48'
            : 'M14 35L20 40L26 35L32 40L38 35M20 40L18 47M32 40L34 47M26 35V49M18 48Q26 51 34 48';
  const fill = model === 'clinical' ? '#e2e8f0' : '#ffffff';
  const stroke = model === 'clinical' ? '#475569' : '#334155';
  const strokeWidth = model === 'clinical' ? 1.2 : 1.5;

  return (
    <svg viewBox="0 0 52 72" className="h-full w-full" aria-hidden="true">
      <g transform={arch === 'lower' ? 'rotate(180 26 36)' : undefined}>
        <g transform={side === 'right' ? 'translate(52 0) scale(-1 1)' : undefined}>
          <g transform={dentition === 'primary' ? 'translate(5 4) scale(.81 .88)' : undefined}>
            <g fill={fill} stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round">
              {roots.map((path, index) => <path key={`root-${index}`} d={path} />)}
              <path d={shape.crown} />
            </g>
            <path d={fissures} fill="none" stroke={stroke} strokeWidth={model === 'clinical' ? 0.9 : 1} strokeLinecap="round" strokeLinejoin="round" opacity=".72" />
          </g>
        </g>
      </g>
    </svg>
  );
}

function ToothButton({ number, arch, side, dentition, status, selected, readOnly, onSelect, model }: {
  number: number;
  arch: Quadrant['arch'];
  side: Quadrant['side'];
  dentition: 'permanent' | 'primary';
  status: ToothState;
  selected: boolean;
  readOnly: boolean;
  onSelect: (number: number, additive: boolean) => void;
  model: FdiToothModel;
}) {
  const kind = getToothKind(number, dentition);
  const kindLabel = getToothKindLabel(kind);
  const surface = getSurfaceGuidance(kind);
  const stateLabel = STATE_LABELS[status];
  const stateRing = status === 'planned'
    ? 'ring-1 ring-blue-300'
    : status === 'watch'
      ? 'ring-1 ring-amber-300'
      : status === 'completed'
        ? 'ring-1 ring-emerald-300'
        : '';

  return (
    <button
      type="button"
      data-fdi-tooth={number}
      data-tooth-state={status}
      data-model={model}
      data-render={model === '3d' ? 'image' : 'svg'}
      data-selected={selected ? 'true' : 'false'}
      aria-label={`${selected ? 'سن محدد' : 'سن'} FDI ${number} · ${kindLabel} · ${stateLabel}`}
      title={`${kindLabel} · ${stateLabel}`}
      aria-pressed={selected}
      disabled={readOnly}
      onClick={(event) => onSelect(number, event.shiftKey || event.ctrlKey || event.metaKey)}
      className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border p-1 text-center transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? 'border-indigo-500 bg-gradient-to-br from-cyan-50 to-indigo-100 shadow-[0_0_0_2px_rgba(99,102,241,0.2),0_8px_18px_-12px_rgba(79,70,229,0.8)] ring-2 ring-indigo-500' : `border-sky-100/90 bg-white/85 ${stateRing} ${readOnly ? '' : 'hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50/80 hover:shadow-[0_8px_18px_-12px_rgba(14,165,233,0.8)]'}`} ${readOnly ? 'cursor-default' : 'cursor-pointer'}`}
    >
      <span className="flex h-16 w-full items-center justify-center sm:h-20 xl:h-24">
        {model === '3d'
          ? <ToothImage number={number} dentition={dentition} arch={arch} side={side} />
          : <ToothDrawing kind={kind} arch={arch} side={side} dentition={dentition} model={model} />}
      </span>
      <span className="flex w-full flex-col items-center gap-0.5">
        <span className={`text-[11px] font-extrabold tabular-nums leading-none ${selected ? 'text-indigo-800' : 'text-slate-800'}`}>{number}</span>
        <span className="hidden text-[9px] font-semibold leading-tight text-slate-500 lg:block">
          {kindLabel}{model === 'clinical' ? ` · ${surface}` : ''}
        </span>
        <span className={`inline-flex h-3 w-3 items-center justify-center rounded-full ${STATE_BADGES[status]} lg:h-auto lg:w-auto lg:gap-1 lg:px-1.5 lg:py-0.5 lg:text-[9px] lg:font-bold lg:leading-none`} title={stateLabel}>
          <i className={`h-1.5 w-1.5 rounded-full ${STATE_DOTS[status]}`} aria-hidden="true" />
          <span className="sr-only lg:not-sr-only">{stateLabel}</span>
        </span>
      </span>
    </button>
  );
}

export function FdiToothPlanChart({
  dentition,
  assignment,
  items,
  onAssignmentChange,
  readOnly = false,
  model: modelProp,
  onModelChange,
}: {
  dentition: FdiToothDentition;
  assignment: FdiToothAssignment;
  items: readonly FdiToothPlanItem[];
  onAssignmentChange: (assignment: FdiToothAssignment) => void;
  readOnly?: boolean;
  model?: FdiToothModel;
  onModelChange?: (model: FdiToothModel) => void;
}) {
  const [internalModel, setInternalModel] = useState<FdiToothModel>(DEFAULT_FDI_TOOTH_MODEL);
  const model = modelProp ?? internalModel;
  const [multiSelect, setMultiSelect] = useState(false);
  const quadrants = getFdiQuadrants(dentition);
  const arches: Quadrant['arch'][] = ['upper', 'lower'];
  const displayedDentitions: Array<Quadrant['dentition']> = dentition === 'all'
    ? ['permanent', 'primary']
    : [dentition];
  const selected = assignment.scope === 'full_mouth'
    ? getFdiTeeth(dentition)
    : assignment.tooth_numbers;
  const onSelect = (number: number, additive: boolean) => {
    if (readOnly) return;
    const next = !multiSelect && !additive
      ? [number]
      : selected.includes(number)
        ? selected.filter((value) => value !== number)
        : [...selected, number].sort((a, b) => a - b);
    onAssignmentChange({ system: 'FDI', scope: 'teeth', tooth_numbers: next });
  };
  const changeModel = (next: FdiToothModel) => {
    if (modelProp) onModelChange?.(next);
    else setInternalModel(next);
  };

  return (
    <section
      className="min-w-0 rounded-[22px] border border-cyan-300/80 bg-[radial-gradient(ellipse_at_10%_0%,rgba(34,211,238,0.14),transparent_42%),linear-gradient(145deg,rgba(255,255,255,0.82),rgba(224,242,254,0.7)_55%,rgba(238,242,255,0.66))] p-1.5 shadow-[0_0_0_1px_rgba(255,255,255,0.9),0_16px_45px_-26px_rgba(14,165,233,0.72)] backdrop-blur-xl sm:p-4"
      aria-label="مخطط الأسنان FDI"
      data-model={model}
      data-dentition={dentition}
      data-tooth-count={getFdiTeeth(dentition).length}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-800"><ScanLine className="h-3.5 w-3.5" /> FDI / ISO 3950</span>
        {!readOnly && <button type="button" aria-pressed={assignment.scope === 'full_mouth'} onClick={() => onAssignmentChange(assignment.scope === 'full_mouth' ? { system: 'FDI', scope: 'teeth', tooth_numbers: [] } : { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] })} className={`min-h-9 rounded-lg px-2.5 text-[10px] font-bold ${assignment.scope === 'full_mouth' ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>كامل الفم</button>}
        {!readOnly && <button type="button" aria-pressed={multiSelect} onClick={() => setMultiSelect((value) => !value)} className={`min-h-9 rounded-lg px-2.5 text-[10px] font-bold ${multiSelect ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{multiSelect ? 'إنهاء التعدد' : 'اختيار عدة أسنان'}</button>}
        {readOnly && <span className="text-[10px] font-bold text-slate-500">نطاق الخطة المعتمدة</span>}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-extrabold text-slate-600">النموذج</span>
        <div role="group" aria-label="اختيار نموذج عرض الأسنان" className="flex flex-wrap gap-1">
          {FDI_TOOTH_MODELS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={model === entry.id}
              onClick={() => changeModel(entry.id)}
              className={`min-h-8 rounded-lg px-2 text-[10px] font-bold ${model === entry.id ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <span className="text-[10px] font-semibold text-slate-500">
          {dentition === 'all' ? '32 دائمًا + 20 لبنى = 52 سنًا' : dentition === 'permanent' ? '32 سنًا دائمًا' : '20 سناً لبنياً'}
        </span>
      </div>

      <div dir="ltr" className="space-y-4">
        {displayedDentitions.map((toothDentition) => (
          <div key={toothDentition} data-fdi-dentition={toothDentition} className="space-y-2">
            {dentition === 'all' && (
              <h3 dir="rtl" className="border-b border-slate-200 pb-1 text-sm font-extrabold text-slate-800">
                {toothDentition === 'permanent' ? 'الأسنان الدائمة' : 'الأسنان اللبنية'}
              </h3>
            )}
            {arches.map((arch) => {
              const jawQuadrants = quadrants
                .filter((quadrant) => quadrant.arch === arch && quadrant.dentition === toothDentition)
                .sort((a, b) => (a.side === 'right' ? 0 : 1) - (b.side === 'right' ? 0 : 1));
              if (!jawQuadrants.length) return null;

              return (
                <div key={arch} data-fdi-arch={arch} className="space-y-1">
                  <h4 dir="rtl" className="text-right text-xs font-bold text-slate-700">
                    {arch === 'upper' ? 'الفك العلوي' : 'الفك السفلي'}
                  </h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] sm:gap-3">
                    {jawQuadrants.map((quadrant, index) => (
                      <React.Fragment key={quadrant.label}>
                        {index === 1 && <span className="hidden row-span-1 bg-indigo-200 sm:block" aria-hidden="true" />}
                        <div
                          dir="ltr"
                          data-fdi-quadrant={`${quadrant.dentition}-${quadrant.arch}-${quadrant.side}`}
                          className="min-w-0 rounded-xl border border-white/80 bg-[linear-gradient(145deg,rgba(255,255,255,0.76),rgba(224,242,254,0.48))] p-1.5 sm:p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                        >
                          <p dir="rtl" className="mb-1 text-right text-[10px] font-bold text-slate-700 sm:text-[11px]">
                            {quadrant.label.split(' · ')[0]} · <bdi dir="ltr">{quadrant.numbers[0]}→{quadrant.numbers[quadrant.numbers.length - 1]}</bdi>
                          </p>
                          <div className="grid grid-cols-8 gap-1.5 sm:gap-2">
                            {quadrant.numbers.map((number) => (
                              <ToothButton
                                key={number}
                                number={number}
                                arch={quadrant.arch}
                                side={quadrant.side}
                                dentition={quadrant.dentition}
                                status={toothState(number, items)}
                                selected={selected.includes(number)}
                                readOnly={readOnly}
                                onSelect={onSelect}
                                model={model}
                              />
                            ))}
                          </div>
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-[10px] text-slate-600">
        <span className="font-bold text-slate-700">دليل حالة الخطة:</span>
        <span><i className="me-1 inline-block h-2 w-2 rounded-full bg-blue-600" aria-hidden="true" />داخل الخطة</span>
        <span><i className="me-1 inline-block h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />مؤجل</span>
        <span><i className="me-1 inline-block h-2 w-2 rounded-full bg-emerald-600" aria-hidden="true" />مكتمل في الخطة</span>
        <span><i className="me-1 inline-block h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />بلا إجراء</span>
        <span className="font-semibold text-slate-500">هذه حالات الخطة، وليست تشخيصاً سريرياً للسن.</span>
      </div>
    </section>
  );
}