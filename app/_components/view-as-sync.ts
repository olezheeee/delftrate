// True when the "View as" bar on screen shows another view than the page was rendered with.
// Both are "PROGRAMME:YEAR", or "" for none.
export function needsRefresh(pageView: string, barView: string): boolean {
  return pageView !== barView;
}
