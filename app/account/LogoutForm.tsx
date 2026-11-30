"use client";

import type { ReactNode } from "react";
import { logout, logoutWithoutRedirect } from "@/app/(auth)/actions";

// The log-out form. Without JavaScript it posts to logout, which redirects. With JavaScript
// it signs out and then loads "/" as a new page, so no client state of the signed-in pages
// survives for the next person on this browser (see preserving-ui-state.md, "State and
// authentication").
export function LogoutForm({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <form
      action={logout}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        void logoutWithoutRedirect().finally(() => {
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load is the point
          window.location.href = "/";
        });
      }}
    >
      {children}
    </form>
  );
}
