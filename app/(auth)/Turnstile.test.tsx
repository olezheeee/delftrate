// The bot check widget of the account forms: drawn every time a form is shown (also after
// the route was hidden and shown again), never twice into one form, and the form's buttons
// stay disabled until it has a token.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubmitButton } from "@/app/ui/form";
import { TURNSTILE_FIELD } from "@/lib/auth/turnstile";
import {
  LOAD_TIME_LIMIT_MS,
  TurnstileSlot,
  type BotCheckStatus,
  type TurnstileApi,
} from "./turnstile-slot";

type RenderOptions = Parameters<TurnstileApi["render"]>[1];

// A fake api.js: render returns a new id and remembers the options it was given.
function fakeApi() {
  const options: RenderOptions[] = [];
  const api = {
    render: vi.fn((_container: HTMLElement, opts: RenderOptions) => {
      options.push(opts);
      return `widget-${options.length}`;
    }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return { api: api as TurnstileApi & typeof api, options, last: () => options[options.length - 1] };
}

// A fake container holding whatever token inputs a widget left in it.
function fakeContainer(width = 400) {
  const inputs: { remove: () => void }[] = [];
  const container = {
    clientWidth: width,
    querySelectorAll: vi.fn((selector: string) => {
      expect(selector).toBe(`input[name="${TURNSTILE_FIELD}"]`);
      return [...inputs];
    }),
    leaveToken() {
      const input = { remove: vi.fn(() => inputs.splice(inputs.indexOf(input), 1)) };
      inputs.push(input);
      return input;
    },
    inputs,
  };
  return container;
}

function setup(width?: number) {
  const container = fakeContainer(width);
  const statuses: BotCheckStatus[] = [];
  const slot = new TurnstileSlot("site-key", (status) => statuses.push(status));
  // show() as the component's effect calls it, with the container element.
  const show = (api: TurnstileApi | undefined) => slot.show(api, container as unknown as HTMLElement);
  return {
    slot,
    show,
    container,
    statuses,
    status: () => statuses[statuses.length - 1] ?? "loading",
  };
}

describe("TurnstileSlot", () => {
  it("renders again after cleanup and re-run of the effect (the route was hidden and shown)", () => {
    const { api } = fakeApi();
    const { slot, show } = setup();

    show(api);
    slot.hide(api);
    show(api);

    expect(api.render).toHaveBeenCalledTimes(2);
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(api.remove).toHaveBeenCalledWith("widget-1");
  });

  it("renders once when the script loads after mount", () => {
    const { api } = fakeApi();
    const { slot, show } = setup();

    show(undefined); // api.js still loading
    expect(api.render).not.toHaveBeenCalled();
    slot.scriptLoaded(api);
    slot.scriptLoaded(api);
    show(api);

    expect(api.render).toHaveBeenCalledTimes(1);
  });

  it("does not render while hidden when the script loads, but does when shown again", () => {
    const { api } = fakeApi();
    const { slot, show } = setup();

    show(undefined);
    slot.hide(undefined);
    slot.scriptLoaded(api);
    expect(api.render).not.toHaveBeenCalled();

    show(api);
    expect(api.render).toHaveBeenCalledTimes(1);
  });

  it("keeps one widget through Strict Mode's mount, cleanup, mount", () => {
    const { api } = fakeApi();
    const { slot, show } = setup();

    show(api);
    slot.hide(api);
    show(api);
    slot.scriptLoaded(api);

    expect(api.render).toHaveBeenCalledTimes(2);
    expect(api.remove).toHaveBeenCalledTimes(1);
  });

  it("takes a token left by a removed widget out of the form", () => {
    const { api } = fakeApi();
    const { slot, show, container } = setup();

    show(api);
    const stale = container.leaveToken();
    slot.hide(api);

    expect(stale.remove).toHaveBeenCalled();
    expect(container.inputs).toHaveLength(0);
  });

  it("passes the field name, a dark theme and every callback to render", () => {
    const { api, last } = fakeApi();
    setup().show(api);

    expect(last()).toMatchObject({
      sitekey: "site-key",
      "response-field-name": TURNSTILE_FIELD,
      theme: "dark",
      size: "flexible",
    });
    for (const name of [
      "callback",
      "expired-callback",
      "timeout-callback",
      "error-callback",
      "unsupported-callback",
    ] as const) {
      expect(typeof last()[name]).toBe("function");
    }
  });

  it("picks the compact widget for a narrow column", () => {
    const { api, last } = fakeApi();
    setup(250).show(api);
    expect(last().size).toBe("compact");
  });

  describe("status (the form's buttons are enabled only when it is ready)", () => {
    it("is loading until the widget is drawn, then waiting until it delivers a token", () => {
      const { api, last } = fakeApi();
      const { slot, show, status } = setup();

      show(undefined);
      expect(status()).toBe("loading");
      slot.scriptLoaded(api);
      expect(status()).toBe("waiting");
      last().callback("token");
      expect(status()).toBe("ready");
    });

    it("goes back to waiting when the token expires, the challenge times out, or the form is sent", () => {
      const { api, last } = fakeApi();
      const { slot, show, status } = setup();
      show(api);

      last().callback("token");
      last()["expired-callback"]();
      expect(status()).toBe("waiting");

      last().callback("token");
      last()["timeout-callback"]();
      expect(status()).toBe("waiting");

      last().callback("token");
      slot.reset(api);
      expect(api.reset).toHaveBeenCalledWith("widget-1");
      expect(status()).toBe("waiting");
    });

    it("goes back to loading when the widget is removed, and is ready again with the new widget's token", () => {
      const { api, last } = fakeApi();
      const { slot, show, status } = setup();

      show(api);
      last().callback("token");
      slot.hide(api);
      expect(status()).toBe("loading");

      show(api);
      expect(status()).toBe("waiting");
      last().callback("token");
      expect(status()).toBe("ready");
    });

    it("fails on a widget error and says it is handled, and recovers when a token arrives after a retry", () => {
      const { api, last } = fakeApi();
      const { show, status } = setup();
      show(api);

      expect(last()["error-callback"]("300030")).toBe(true);
      expect(status()).toBe("failed");
      last().callback("token");
      expect(status()).toBe("ready");
    });

    it("ignores a late callback of a removed widget", () => {
      const { api, options } = fakeApi();
      const { slot, show, status } = setup();

      show(api);
      slot.hide(api);
      show(api);
      options[0].callback("old token");
      expect(status()).toBe("waiting");
      options[1].callback("token");
      options[0]["expired-callback"]();
      expect(status()).toBe("ready");
    });

    it("fails for an unsupported browser", () => {
      const { api, last } = fakeApi();
      const { show, status } = setup();
      show(api);

      last()["unsupported-callback"]();
      expect(status()).toBe("failed");
    });

    it("fails when the script loaded without defining the api (blocked)", () => {
      const { slot, show, status } = setup();
      show(undefined);
      slot.scriptLoaded(undefined);
      expect(status()).toBe("failed");
    });

    it("fails when render gives no widget", () => {
      const { api } = fakeApi();
      api.render.mockReturnValueOnce(undefined as unknown as string);
      const { show, status } = setup();
      show(api);
      expect(status()).toBe("failed");
    });
  });
});

describe("TurnstileSlot time limit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fails when no widget appears within the time limit", () => {
    const { show, status } = setup();
    show(undefined);
    vi.advanceTimersByTime(LOAD_TIME_LIMIT_MS - 1);
    expect(status()).toBe("loading");
    vi.advanceTimersByTime(1);
    expect(status()).toBe("failed");
  });

  it("never times out a widget that is there, even one waiting for the visitor", () => {
    const { api } = fakeApi();
    const { slot, show, status } = setup();
    show(undefined);
    vi.advanceTimersByTime(5_000);
    slot.scriptLoaded(api);
    vi.advanceTimersByTime(LOAD_TIME_LIMIT_MS * 2);
    expect(status()).toBe("waiting");
  });

  it("clears the timer when the form is hidden", () => {
    const { slot, show, status } = setup();
    show(undefined);
    slot.hide(undefined);
    vi.advanceTimersByTime(LOAD_TIME_LIMIT_MS * 2);
    expect(status()).toBe("loading");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("recovers when api.js arrives after the time limit", () => {
    const { api } = fakeApi();
    const { slot, show, status } = setup();
    show(undefined);
    vi.advanceTimersByTime(LOAD_TIME_LIMIT_MS);
    expect(status()).toBe("failed");
    slot.scriptLoaded(api);
    expect(status()).toBe("waiting");
  });
});

describe("TurnstileSlot when render throws (invalid parameters)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function throwingApi() {
    const { api } = fakeApi();
    api.render.mockImplementation(() => {
      throw new Error("Invalid sitekey");
    });
    return api;
  }

  it("fails instead of throwing, from the effect", () => {
    const { show, status } = setup();
    expect(() => show(throwingApi())).not.toThrow();
    expect(status()).toBe("failed");
  });

  it("fails instead of throwing, from the script's onLoad", () => {
    const { slot, show, status } = setup();
    show(undefined);
    expect(() => slot.scriptLoaded(throwingApi())).not.toThrow();
    expect(status()).toBe("failed");
  });
});

describe("Turnstile in a form", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  async function renderForm() {
    const { BotCheck, Turnstile } = await import("./Turnstile");
    const { SubmitButton: Submit, ResendButton } = await import("@/app/ui/form");
    return renderToStaticMarkup(
      <form>
        <BotCheck>
          <Turnstile resetSignal={{}} />
          <Submit pendingLabel="Sending…">Send</Submit>
          <ResendButton>send a new code</ResendButton>
        </BotCheck>
      </form>,
    );
  }

  it("renders the buttons disabled, with a visible loading line as their reason, until a token arrives", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    const html = await renderForm();

    const reasonId = html.match(/<p id="([^"]+)" class="[^"]*hint[^"]*">Loading the check…<\/p>/)?.[1];
    expect(reasonId).toBeTruthy();
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button).toContain('disabled=""');
      expect(button).toContain(`aria-describedby="${reasonId}"`);
    }
  });

  it("says the forms need JavaScript when it is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    const html = await renderForm();
    expect(html).toMatch(/<noscript>[^]*need JavaScript[^]*<\/noscript>/);
  });

  it("keeps the buttons disabled and says why when no site key is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    const html = await renderForm();

    expect(html).toContain("The bot check is not set up.");
    expect(html.match(/<button[^>]*>/g)?.every((b) => b.includes('disabled=""'))).toBe(true);
  });

  it("leaves a form without a bot check enabled", () => {
    const html = renderToStaticMarkup(
      <form>
        <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
      </form>,
    );
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("aria-describedby");
  });
});
