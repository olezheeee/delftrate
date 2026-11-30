"use client";

// The Cloudflare Turnstile widget ("are you a bot"). Once solved it puts its token in a
// hidden input inside the surrounding form, so the token is sent with the form and the
// server action checks it (see verifyTurnstile in lib/auth/turnstile.ts).
//
// A form with the widget wraps its fields in <BotCheck>. The form's buttons stay disabled
// until the widget has delivered a token (see SendGateContext in app/ui/form.tsx).
import Script from "next/script";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SendGateContext } from "@/app/ui/form";
import styles from "@/app/ui/form.module.css";
import { TurnstileSlot, type BotCheckStatus, type TurnstileApi } from "./turnstile-slot";

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// The widgets of the forms on screen now. next/script calls onLoad and onError only for
// the first components that asked for api.js, so those tell every form shown here.
const shownSlots = new Set<TurnstileSlot>();
// Set once api.js has failed to load in this page, for a form shown after that.
let scriptFailed = false;

function scriptLoaded() {
  // After a failed load next/script calls onLoad as well, but window.turnstile is missing.
  if (!window.turnstile) scriptFailed = true;
  for (const slot of shownSlots) slot.scriptLoaded(window.turnstile);
}

function scriptFailedToLoad() {
  scriptFailed = true;
  for (const slot of shownSlots) slot.scriptLoaded(undefined);
}

type BotCheckState = {
  status: BotCheckStatus;
  report: (status: BotCheckStatus) => void;
  reasonId: string;
};

const BotCheckContext = createContext<BotCheckState | null>(null);

// Holds the state of the form's bot check, and keeps the form's buttons disabled until the
// widget has a token.
export function BotCheck({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<BotCheckStatus>("loading");
  const reasonId = useId();
  const check = useMemo(() => ({ status, report: setStatus, reasonId }), [status, reasonId]);
  const gate = useMemo(
    () => ({ ready: status === "ready", reasonId: status === "ready" ? undefined : reasonId }),
    [status, reasonId],
  );
  return (
    <BotCheckContext value={check}>
      <SendGateContext value={gate}>{children}</SendGateContext>
    </BotCheckContext>
  );
}

// resetSignal: pass the form's action state. A token works once, so every submission needs
// a fresh one, and the widget is reset whenever this value changes.
export function Turnstile({ resetSignal }: { resetSignal: unknown }) {
  const check = useContext(BotCheckContext);
  if (!check) throw new Error("<Turnstile> must be inside <BotCheck>.");
  const { status, report, reasonId } = check;

  const container = useRef<HTMLDivElement>(null);
  const [slot] = useState(() => new TurnstileSlot(SITE_KEY, report));
  const lastSignal = useRef(resetSignal);

  useEffect(() => {
    if (lastSignal.current === resetSignal) return;
    lastSignal.current = resetSignal;
    slot.reset(window.turnstile);
  }, [resetSignal, slot]);

  // Draws the widget every time the form is shown and removes it every time it is hidden
  // (cacheComponents keeps a left route in a hidden <Activity>, which runs this cleanup).
  // On the first visit api.js is usually still loading here; scriptLoaded draws it then.
  useEffect(() => {
    if (!SITE_KEY) return;
    shownSlots.add(slot);
    if (!window.turnstile && scriptFailed) slot.scriptLoaded(undefined);
    else slot.show(window.turnstile, container.current);
    return () => {
      shownSlots.delete(slot);
      slot.hide(window.turnstile);
    };
  }, [slot]);

  if (!SITE_KEY) {
    return (
      <p id={reasonId} className={styles.alert}>
        The bot check is not set up. Add NEXT_PUBLIC_TURNSTILE_SITE_KEY to .env.local (see
        .env.example).
      </p>
    );
  }

  return (
    <>
      <Script src={SCRIPT_URL} onLoad={scriptLoaded} onError={scriptFailedToLoad} />
      <div ref={container} />
      <noscript>
        <p className={styles.alert}>
          The forms on this site need JavaScript. Turn it on in your browser to continue.
        </p>
      </noscript>
      {status === "failed" && (
        <p id={reasonId} role="alert" className={styles.alert}>
          The bot check could not load, so this form cannot be sent. If you use a content
          blocker, allow challenges.cloudflare.com and reload the page, or try another browser.
        </p>
      )}
      {/* Shown until the widget is there, so the disabled button has a visible reason. */}
      {status === "loading" && (
        <p id={reasonId} className={styles.hint}>
          Loading the check…
        </p>
      )}
      {status === "waiting" && (
        <p id={reasonId} className={styles.srOnly}>
          The button can be used once the bot check is done.
        </p>
      )}
    </>
  );
}
