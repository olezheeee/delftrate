"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { needsRefresh } from "./view-as-sync";

// A layout is not rendered again on in-app navigation, so the "View as" bar in the root layout
// can be missing or left over while the page already follows the new state (the view was
// started or stopped in another tab, or the cookie ran out). Each page that reads the view
// renders this with the view it was rendered with ("" for none). When the bar on screen
// (marked with data-view-as) shows another one, the route is refreshed so the layout is read
// again. Once per distinct view, so it can never loop. Renders nothing.
export function ViewAsSync({ view }: { view: string }) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    const bar = document.querySelector("[data-view-as]")?.getAttribute("data-view-as") ?? "";
    if (!needsRefresh(view, bar) || refreshed.current === view) return;
    refreshed.current = view;
    router.refresh();
  }, [view, router]);
  return null;
}
