"use client";

// The Cloudflare Turnstile widget ("are you a bot"). Once solved it puts its token in a
// hidden input inside the surrounding form, so the token is sent with the form and the
// server action checks it (see verifyTurnstile in lib/auth/turnstile.ts).
import Script from "next/script";
import { useEffect, useRef } from "react";
import { TURNSTILE_FIELD } from "@/lib/auth/turnstile";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      "response-field-name": string;
      theme: "auto" | "light" | "dark";
      size: "normal" | "flexible" | "compact";
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

// resetSignal: pass the form's action state. A token works once, so every submission needs
// a fresh one, and the widget is reset whenever this value changes.
export function Turnstile({ resetSignal }: { resetSignal: unknown }) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const lastSignal = useRef(resetSignal);

  useEffect(() => {
    if (lastSignal.current === resetSignal) return;
    lastSignal.current = resetSignal;
    if (widgetId.current !== null) window.turnstile?.reset(widgetId.current);
  }, [resetSignal]);

  useEffect(
    () => () => {
      if (widgetId.current !== null) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    },
    [],
  );

  if (!SITE_KEY) {
    return (
      <p>
        The bot check is not set up. Add NEXT_PUBLIC_TURNSTILE_SITE_KEY to .env.local (see
        .env.example).
      </p>
    );
  }

  // next/script loads the file once however many forms there are; onReady also runs when
  // the component mounts again after the file has loaded.
  function renderWidget() {
    if (widgetId.current !== null || !container.current || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: SITE_KEY,
      "response-field-name": TURNSTILE_FIELD,
      theme: "auto",
      size: "flexible",
    });
  }

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        onReady={renderWidget}
      />
      <div ref={container} />
    </>
  );
}
