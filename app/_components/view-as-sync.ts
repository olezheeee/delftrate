// True when the "View as" bar on screen shows another view than the page was rendered with.
// Both are "PROGRAMME:YEAR", or "" for none.
export function needsRefresh(pageView: string, barView: string): boolean {
  return pageView !== barView;
}

// One check of ViewAsSync. `refreshed` is the view it last refreshed for, or null. A refresh happens at most
// once per view, so it can never loop; once the bar and the page agree again that view is forgotten, so the
// same view started a second time on a page that stayed mounted is refreshed again.
export function syncStep(
  pageView: string,
  barView: string,
  refreshed: string | null,
): { refresh: boolean; refreshed: string | null } {
  if (!needsRefresh(pageView, barView)) return { refresh: false, refreshed: null };
  if (refreshed === pageView) return { refresh: false, refreshed };
  return { refresh: true, refreshed: pageView };
}
