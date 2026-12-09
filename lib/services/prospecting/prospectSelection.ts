export function synchronizeSelectedProspectIds(
  selectedIds: string[],
  previousVisibleIds: string[],
  nextVisibleIds: string[],
): string[] {
  const visibleRowsChanged = previousVisibleIds.length !== nextVisibleIds.length
    || previousVisibleIds.some((id, index) => id !== nextVisibleIds[index]);
  if (visibleRowsChanged) return [];

  const visibleIds = new Set(nextVisibleIds);
  return selectedIds.filter((id) => visibleIds.has(id));
}
