"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { syncStep } from "./view-as-sync";

// A layout is not rendered again on in-app navigation, so the "View as" bar in the root layout
// can be missing or left over while the page already follows the new state (the view was
// started or stopped in another tab, or the cookie ran out). Each page that reads the view
// renders this with the view it was rendered with ("" for none). When the bar on screen
// (marked with data-view-as) shows another one, the route is refreshed so the layout is read
// again. Once per view until the bar and the page agree again, so it can never loop (syncStep).
// Renders nothing.
export function ViewAsSync({ view }: { view: string }) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    const bar = document.querySelector("[data-view-as]")?.getAttribute("data-view-as") ?? "";
    const step = syncStep(view, bar, refreshed.current);
    refreshed.current = step.refreshed;
    if (step.refresh) router.refresh();
  }, [view, router]);
  return null;
}
