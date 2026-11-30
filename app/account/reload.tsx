"use client";

import { useEffect, useSyncExternalStore } from "react";
import { RELOAD_FIELD } from "./reload-field";

// A hidden field that exists only once JavaScript runs. With it the action leaves the page
// loading to the browser (see useReloadWhenGone); without JavaScript the action redirects.
export function ReloadFlag() {
  // False in the server render and true once the page runs in the browser.
  const scripted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return scripted ? <input type="hidden" name={RELOAD_FIELD} value="1" /> : null;
}

// Loads "/" as a new page when the action says the account is gone. A soft navigation keeps
// the client state of the pages just left (see preserving-ui-state.md, "State and
// authentication").
export function useReloadWhenGone(gone: boolean | undefined) {
  useEffect(() => {
    if (gone) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load is the point
      window.location.href = "/";
    }
  }, [gone]);
}
