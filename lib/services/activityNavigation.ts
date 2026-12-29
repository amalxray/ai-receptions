export type ActivityNavigationModule = { module: string; label: string; icon?: string };

/** Adds unit-specific navigation while preserving the legacy primary ordering. */
export function addEnabledActivityWorkflows<T extends ActivityNavigationModule>(
  baseModules: readonly T[],
  enabledActivities: readonly string[],
  workflows: Partial<Record<'imaging_center' | 'dental_lab', readonly T[]>>,
): T[] {
  const modules = [...baseModules];
  let insertAt = Math.max(0, modules.findIndex((item) => item.module === 'overview') + 1);
  for (const activity of ['imaging_center', 'dental_lab'] as const) {
    if (!enabledActivities.includes(activity)) continue;
    for (const item of workflows[activity] ?? []) {
      if (modules.some((existing) => existing.module === item.module)) continue;
      modules.splice(insertAt, 0, item);
      insertAt += 1;
    }
  }
  return modules;
}
