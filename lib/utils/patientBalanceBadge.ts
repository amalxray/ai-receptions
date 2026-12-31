export function getPatientBalanceBadge(
  fileStatus: 'open' | 'closed',
  balanceMissing: boolean,
  outstandingBalance: number,
) {
  if (fileStatus === 'closed') {
    return { label: 'الملف مغلق', className: 'bg-slate-700/80 text-slate-200 ring-slate-600' };
  }
  if (balanceMissing) {
    return { label: 'الرصيد غير متاح · يلزم التحقق', className: 'bg-rose-500/15 text-rose-200 ring-rose-500/40' };
  }
  if (outstandingBalance > 0) {
    return { label: `حساب مديون · ${outstandingBalance.toFixed(2)}`, className: 'bg-amber-500/15 text-amber-200 ring-amber-500/40' };
  }
  return { label: 'الحساب مسوّى', className: 'bg-emerald-500/15 text-emerald-200 ring-emerald-500/40' };
}
