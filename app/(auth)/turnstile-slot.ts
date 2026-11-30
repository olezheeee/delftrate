// The bookkeeping behind the Turnstile widget of one form (see Turnstile.tsx), kept apart
// from React so it can be tested without a browser.
//
// A form's widget is drawn when the form is shown and removed when it is hidden. With
// cacheComponents on, a route that is left is kept in a hidden <Activity>: its effects are
// cleaned up when it is hidden and run again when it is shown, so one form can be shown
// and hidden many times. The widget is drawn from two places, whichever comes last:
// - show(): the component's effect, which finds window.turnstile when api.js is loaded;
// - scriptLoaded(): api.js arriving after the form was shown (the first visit).
// Both go through draw(), which draws at most one widget into the container.
import { TURNSTILE_FIELD } from "@/lib/auth/turnstile";

// "loading": no widget yet (api.js still loading, or the form is hidden); "waiting": the
// widget is there but has no token yet (still solving, expired or reset); "ready": the
// widget has put a token in the form; "failed": api.js or the widget could not load.
export type BotCheckStatus = "loading" | "waiting" | "ready" | "failed";

// How long a shown form waits for a widget (api.js loaded and the widget drawn) before it
// says the check could not load. A widget that is there, even one waiting for the visitor
// to solve a challenge, is never timed out.
export const LOAD_TIME_LIMIT_MS = 15_000;

export type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      "response-field-name": string;
      theme: "auto" | "light" | "dark";
      size: "normal" | "flexible" | "compact";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
      "error-callback": (code: string) => boolean;
      "unsupported-callback": () => void;
    },
  ) => string | null | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

// The part of the container element used here.
type Container = Pick<HTMLElement, "clientWidth" | "querySelectorAll">;

// Cloudflare's smallest width for the "flexible" widget.
const FLEXIBLE_MIN_WIDTH = 300;

export class TurnstileSlot {
  private widgetId: string | null = null;
  // The element the widget goes into, while the form is shown.
  private container: Container | null = null;
  // Counts the widgets drawn, so a removed widget's late callback changes nothing.
  private drawn = 0;
  // Runs out LOAD_TIME_LIMIT_MS after the form was shown if no widget was drawn by then.
  private loadTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly siteKey: string,
    private readonly report: (status: BotCheckStatus) => void,
  ) {}

  // The form is shown (the component's effect ran).
  show(api: TurnstileApi | undefined, container: Container | null): void {
    this.container = container;
    this.stopTimer();
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null;
      if (this.widgetId === null) this.report("failed");
    }, LOAD_TIME_LIMIT_MS);
    this.draw(api);
  }

  // api.js has loaded. Draws only if the form is shown and has no widget yet.
  scriptLoaded(api: TurnstileApi | undefined): void {
    if (!api) {
      this.stopTimer();
      this.report("failed");
      return;
    }
    this.draw(api);
  }

  // The form is hidden or unmounted (the effect's cleanup ran). The widget is removed and
  // any token it left in the form goes with it, so the next show starts from nothing.
  hide(api: TurnstileApi | undefined): void {
    this.drawn++;
    if (this.widgetId !== null) api?.remove(this.widgetId);
    this.widgetId = null;
    this.clearToken();
    this.container = null;
    this.stopTimer();
    this.report("loading");
  }

  // The form was sent: a token works once, so the widget fetches a new one.
  reset(api: TurnstileApi | undefined): void {
    if (this.widgetId === null || !api) return;
    api.reset(this.widgetId);
    this.report("waiting");
  }

  private draw(api: TurnstileApi | undefined): void {
    const container = this.container;
    if (this.widgetId !== null || !api || !container) return;
    this.clearToken();
    const drawn = ++this.drawn;
    const report = (status: BotCheckStatus) => {
      if (drawn === this.drawn) this.report(status);
    };
    const options: Parameters<TurnstileApi["render"]>[1] = {
      sitekey: this.siteKey,
      "response-field-name": TURNSTILE_FIELD,
      // The site is dark whatever the device is set to; "auto" would show a white box on a
      // phone in light mode.
      theme: "dark",
      // "flexible" is at least 300px wide, wider than the form on small phones (the column
      // is about 290px at 375px and 235px at 320px), where it would stick out of the card.
      // The size cannot change after rendering, so it is picked once from the column width.
      size: container.clientWidth < FLEXIBLE_MIN_WIDTH ? "compact" : "flexible",
      callback: () => report("ready"),
      "expired-callback": () => report("waiting"),
      "timeout-callback": () => report("waiting"),
      // The widget tries again by itself; a token arriving later makes it "ready" again.
      // Returning true tells Turnstile the error is handled.
      "error-callback": () => {
        report("failed");
        return true;
      },
      "unsupported-callback": () => report("failed"),
    };
    // render throws on invalid parameters, such as a malformed site key.
    let id: string | null | undefined;
    try {
      id = api.render(container as HTMLElement, options);
    } catch (error) {
      console.error("Turnstile: the widget could not be drawn.", error);
      id = null;
    }
    this.stopTimer();
    this.widgetId = id ?? null;
    this.report(this.widgetId === null ? "failed" : "waiting");
  }

  private stopTimer(): void {
    if (this.loadTimer !== null) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  // Takes out a token field left behind in the container, so a token from a removed widget
  // is never sent with the form.
  private clearToken(): void {
    const container = this.container;
    if (!container) return;
    for (const input of container.querySelectorAll(`input[name="${TURNSTILE_FIELD}"]`)) {
      input.remove();
    }
  }
}
