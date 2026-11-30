"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { nextSyncStep } from "./view-as-sync";

// A layout is not rendered again on in-app navigation, so the "View as" bar in the root layout
// can be missing or left over while the page already follows the new state (the view was
// started or stopped in another tab, or the cookie ran out). Each page that reads the view
// renders this with the view it was rendered with ("" for none). When the bar on screen
// (marked with data-view-as) shows another one, the route is refreshed so the layout is read
// again. Once per distinct mismatch (cleared when page and bar agree), so it can never loop.
// Under cacheComponents a page left behind is kept hidden, not unmounted: its effects are cleaned
// up on hide and run again on show, but the ref survives. A refresh that resolved a mismatch
// without changing the view never runs the check again, so the remembered mismatch is dropped on
// hide; each showing then checks afresh, at most one refresh per mismatch. Renders nothing.
export function ViewAsSync({ view }: { view: string }) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    const bar = document.querySelector("[data-view-as]")?.getAttribute("data-view-as") ?? "";
    const step = nextSyncStep(view, bar, refreshed.current);
    refreshed.current = step.last;
    if (!step.refresh) return;
    router.refresh();
  }, [view, router]);
  // Cleaned up only on hide or unmount (no dependencies), unlike the check above.
  useEffect(
    () => () => {
      refreshed.current = null;
    },
    [],
  );
  return null;
}
