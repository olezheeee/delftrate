// True when the "View as" bar on screen shows another view than the page was rendered with.
// Both are "PROGRAMME:YEAR", or "" for none.
export function needsRefresh(pageView: string, barView: string): boolean {
  return pageView !== barView;
}

// Decides one check of the page against the bar. `last` is the mismatch (page and bar together)
// that was already refreshed for, or null. Agreement clears it, so the same mismatch can be
// fixed again later (pages stay mounted under cacheComponents, so the owner can start and stop
// the same view several times). The same mismatch twice in a row means the refresh did not
// resolve it, so it is not repeated and can never loop.
export function nextSyncStep(
  pageView: string,
  barView: string,
  last: string | null,
): { refresh: boolean; last: string | null } {
  if (!needsRefresh(pageView, barView)) return { refresh: false, last: null };
  const pair = `${pageView}|${barView}`;
  if (last === pair) return { refresh: false, last };
  return { refresh: true, last: pair };
}
