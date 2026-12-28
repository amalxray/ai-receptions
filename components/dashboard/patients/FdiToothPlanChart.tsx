'use client';

import { useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { FdiToothAssignment } from '@/lib/patients/treatmentPlans';

export type FdiToothPlanItem = {
  id: string;
  status: 'required' | 'in_progress' | 'completed' | 'deferred' | 'cancelled';
  tooth_assignment: FdiToothAssignment;
};

type ToothState = 'none' | 'watch' | 'planned' | 'completed';
type Quadrant = { label: string; arch: 'upper' | 'lower'; side: 'right' | 'left'; numbers: number[] };

const PERMANENT_QUADRANTS: Quadrant[] = [
  { label: 'الفك العلوي الأيمن · 18→11', arch: 'upper', side: 'right', numbers: [18, 17, 16, 15, 14, 13, 12, 11] },
  { label: 'الفك العلوي الأيسر · 21→28', arch: 'upper', side: 'left', numbers: [21, 22, 23, 24, 25, 26, 27, 28] },
  { label: 'الفك السفلي الأيمن · 48→41', arch: 'lower', side: 'right', numbers: [48, 47, 46, 45, 44, 43, 42, 41] },
  { label: 'الفك السفلي الأيسر · 31→38', arch: 'lower', side: 'left', numbers: [31, 32, 33, 34, 35, 36, 37, 38] },
];

const PRIMARY_QUADRANTS: Quadrant[] = [
  { label: 'الفك العلوي الأيمن · 55→51', arch: 'upper', side: 'right', numbers: [55, 54, 53, 52, 51] },
  { label: 'الفك العلوي الأيسر · 61→65', arch: 'upper', side: 'left', numbers: [61, 62, 63, 64, 65] },
  { label: 'الفك السفلي الأيمن · 85→81', arch: 'lower', side: 'right', numbers: [85, 84, 83, 82, 81] },
  { label: 'الفك السفلي الأيسر · 71→75', arch: 'lower', side: 'left', numbers: [71, 72, 73, 74, 75] },
];

function kindFor(number: number, dentition: 'permanent' | 'primary') {
  const position = number % 10;
  if (position === 1) return 'central-incisor';
  if (position === 2) return 'lateral-incisor';
  if (position === 3) return 'canine';
  if (dentition === 'primary') return 'primary-molar';
  return position <= 5 ? 'premolar' : 'molar';
}

function toothState(number: number, items: readonly FdiToothPlanItem[]): ToothState {
  const linked = items.filter((item) => item.tooth_assignment.scope === 'full_mouth'
    || (item.tooth_assignment.scope === 'teeth' && item.tooth_assignment.tooth_numbers.includes(number)));
  if (linked.some((item) => item.status === 'required' || item.status === 'in_progress')) return 'planned';
  if (linked.some((item) => item.status === 'deferred')) return 'watch';
  if (linked.some((item) => item.status === 'completed')) return 'completed';
  return 'none';
}

function ToothSvg({
  number,
  arch,
  side,
  dentition,
  status,
  selected,
}: {
  number: number;
  arch: Quadrant['arch'];
  side: Quadrant['side'];
  dentition: 'permanent' | 'primary';
  status: ToothState;
  selected: boolean;
}) {
  const kind = kindFor(number, dentition);
  const fill = status === 'planned' ? '#bfdbfe' : status === 'watch' ? '#fecaca' : status === 'completed' ? '#bbf7d0' : '#fffdf7';
  const stroke = selected ? '#4f46e5' : '#8b97a8';
  const roots = kind === 'central-incisor' || kind === 'lateral-incisor'
    ? [<path key="root" d="M18 42C17 31 19 17 23 7Q26 3 29 7C33 17 35 31 34 42Z" />]
    : kind === 'canine'
      ? [<path key="root" d="M18 42C16 28 20 11 23 4Q26 0 29 4C32 11 36 28 34 42Z" />]
      : kind === 'premolar'
        ? [<path key="root-a" d="M15 43C12 31 14 17 19 8Q22 5 25 12L26 43Z" />, <path key="root-b" d="M26 43L27 12Q30 5 33 8C38 17 40 31 37 43Z" />]
        : arch === 'upper'
          ? [<path key="root-a" d="M12 43C9 31 11 18 16 8Q19 4 22 10L25 43Z" />, <path key="root-b" d="M23 43L24 9Q26 4 28 9L29 43Z" />, <path key="root-c" d="M27 43L30 10Q33 4 36 8C41 18 43 31 40 43Z" />]
          : [<path key="root-a" d="M13 43C10 32 12 18 17 7Q20 4 23 9L26 43Z" />, <path key="root-b" d="M26 43L29 9Q32 4 35 7C40 18 42 32 39 43Z" />];
  const crown = kind === 'central-incisor'
    ? 'M11 41Q9 36 12 29Q26 25 40 29Q43 36 41 41L38 58Q26 63 14 58Z'
    : kind === 'lateral-incisor'
      ? 'M13 41Q10 36 13 30Q26 26 39 30Q42 36 39 41L36 57Q26 61 16 57Z'
      : kind === 'canine'
        ? 'M12 42Q9 36 13 30L21 32L26 24L31 32L39 30Q43 36 40 42L36 59Q26 64 16 59Z'
        : kind === 'premolar'
          ? 'M10 43Q8 38 12 33L18 29L22 34L26 26L30 34L35 29L41 33Q44 38 42 43L38 57Q26 63 14 57Z'
          : kind === 'primary-molar'
            ? 'M8 43Q6 37 11 31L17 27L22 31L26 25L30 31L35 27L41 31Q46 37 44 43L40 57Q26 63 12 57Z'
            : 'M8 44Q6 39 10 33L16 28L21 32L26 27L31 32L36 28L42 33Q46 39 44 44L40 57Q26 64 12 57Z';
  const fissures = kind === 'central-incisor' || kind === 'lateral-incisor'
    ? 'M14 45Q26 48 38 45M26 48V56'
    : kind === 'canine'
      ? 'M26 28V39M17 45Q26 48 35 45'
      : kind === 'premolar'
        ? 'M17 36L23 41L26 37L29 41L36 36M26 38V49'
        : 'M15 35L21 40L26 36L31 40L37 35M26 37V50M18 49H34';
  const accent = status === 'planned' ? '#2563eb' : status === 'watch' ? '#e11d48' : status === 'completed' ? '#16a34a' : '#94a3b8';

  return (
    <svg viewBox="0 0 52 72" className="h-10 w-6 drop-shadow-sm sm:h-10 sm:w-6" aria-hidden="true">
      <g transform={arch === 'lower' ? 'rotate(180 26 36)' : undefined}>
        <g transform={side === 'right' ? 'translate(52 0) scale(-1 1)' : undefined}>
          <g transform={dentition === 'primary' ? 'translate(5 4) scale(.81 .88)' : undefined}>
            <g fill={fill} stroke={stroke} strokeWidth={selected ? 1.8 : 1.25} strokeLinejoin="round">
              {roots}
              <path d={crown} />
            </g>
            <path d={fissures} fill="none" stroke="#8794a5" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity=".72" />
            {status !== 'none' && <circle cx="26" cy="50" r="4.2" fill={accent} stroke="#fff" strokeWidth="1.5" />}
          </g>
        </g>
      </g>
    </svg>
  );
}

function ToothButton({ number, arch, side, dentition, status, selected, onSelect }: {
  number: number;
  arch: Quadrant['arch'];
  side: Quadrant['side'];
  dentition: 'permanent' | 'primary';
  status: ToothState;
  selected: boolean;
  onSelect: (number: number, additive: boolean) => void;
}) {
  const kind = kindFor(number, dentition);
  const kindLabel = kind === 'central-incisor' ? 'قاطع مركزي' : kind === 'lateral-incisor' ? 'قاطع جانبي' : kind === 'canine' ? 'ناب' : kind === 'premolar' ? 'ضاحك' : kind === 'primary-molar' ? 'ضرس لبني' : 'ضرس دائم';
  return (
    <button type="button" aria-label={`اختيار السن FDI ${number} · ${kindLabel}`} aria-pressed={selected} onClick={(event) => onSelect(number, event.shiftKey || event.ctrlKey || event.metaKey)} className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${selected ? 'bg-indigo-50 ring-1 ring-indigo-300' : 'hover:bg-slate-50'}`}>
      <ToothSvg number={number} arch={arch} side={side} dentition={dentition} status={status} selected={selected} />
      <span className={`text-[9px] font-bold tabular-nums sm:text-[10px] ${selected ? 'text-indigo-700' : 'text-slate-600'}`}>{number}</span>
    </button>
  );
}

export function FdiToothPlanChart({
  dentition,
  assignment,
  items,
  onAssignmentChange,
}: {
  dentition: 'permanent' | 'primary';
  assignment: FdiToothAssignment;
  items: readonly FdiToothPlanItem[];
  onAssignmentChange: (assignment: FdiToothAssignment) => void;
}) {
  const [multiSelect, setMultiSelect] = useState(false);
  const quadrants = dentition === 'permanent' ? PERMANENT_QUADRANTS : PRIMARY_QUADRANTS;
  const selected = assignment.scope === 'full_mouth'
    ? quadrants.flatMap((quadrant) => quadrant.numbers)
    : assignment.tooth_numbers;
  const onSelect = (number: number, additive: boolean) => {
    const next = !multiSelect && !additive
      ? [number]
      : selected.includes(number)
        ? selected.filter((value) => value !== number)
        : [...selected, number].sort((a, b) => a - b);
    onAssignmentChange({ system: 'FDI', scope: 'teeth', tooth_numbers: next });
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4" aria-label="مخطط الأسنان FDI">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-[9px] font-bold text-indigo-700"><ScanLine className="h-3.5 w-3.5" /> FDI / ISO 3950</span>
        <button type="button" aria-pressed={assignment.scope === 'full_mouth'} onClick={() => onAssignmentChange(assignment.scope === 'full_mouth' ? { system: 'FDI', scope: 'teeth', tooth_numbers: [] } : { system: 'FDI', scope: 'full_mouth', tooth_numbers: [] })} className={`min-h-9 rounded-lg px-2.5 text-[9px] font-bold ${assignment.scope === 'full_mouth' ? 'bg-indigo-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>كامل الفم</button>
        <button type="button" aria-pressed={multiSelect} onClick={() => setMultiSelect((value) => !value)} className={`min-h-9 rounded-lg px-2.5 text-[9px] font-bold ${multiSelect ? 'bg-indigo-600 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{multiSelect ? 'إنهاء التعدد' : 'اختيار عدة أسنان'}</button>
      </div>
      <div dir="ltr" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {quadrants.map((quadrant) => (
          <div key={quadrant.label} dir="ltr" className="min-w-0">
            <p dir="rtl" className="mb-1 text-right text-[9px] font-bold text-slate-500">{quadrant.label}</p>
            <div className="grid grid-cols-8 gap-0.5">
              {quadrant.numbers.map((number) => <ToothButton key={number} number={number} arch={quadrant.arch} side={quadrant.side} dentition={dentition} status={toothState(number, items)} selected={selected.includes(number)} onSelect={onSelect} />)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
