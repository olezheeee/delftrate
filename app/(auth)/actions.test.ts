import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CODE_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/validation";
import { SIGNED_IN_HOME } from "@/lib/auth/routes";
import { PENDING_EMAIL_COOKIE, PENDING_NEXT_COOKIE } from "@/lib/auth/pending-email";

// Fakes, created fresh before every test (see beforeEach). Loosely typed on purpose.
type Fn = ReturnType<typeof vi.fn>;
type CookieClientFake = {
  auth: Record<string, Fn>;
  from: Fn;
  insert: Fn;
  // The end of from("profiles").select().eq(): the profile read after signing in.
  maybeSingle: Fn;
  rpc: Fn;
};

const state = vi.hoisted(() => ({
  authAuth: {} as Record<string, Fn>,
  cookieClient: {} as CookieClientFake,
  cookieJar: {} as Record<string, Fn>,
  requestHeaders: new Headers(),
}));

const mocks = vi.hoisted(() => ({
  verifyTurnstile: vi.fn(),
  createAuthClient: vi.fn(),
  startSession: vi.fn(),
  cancelRegistrationAs: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => state.requestHeaders),
  cookies: vi.fn(async () => state.cookieJar),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error("REDIRECT:" + path);
  },
}));

vi.mock("@/lib/supabase/auth", () => ({
  createAuthClient: mocks.createAuthClient,
  startSession: mocks.startSession,
  cancelRegistrationAs: mocks.cancelRegistrationAs,
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));

vi.mock("@/lib/auth/turnstile", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/turnstile")>(
    "@/lib/auth/turnstile",
  );
  return { ...actual, verifyTurnstile: mocks.verifyTurnstile };
});

import {
  completeRegistration,
  login,
  logout,
  logoutWithoutRedirect,
  register,
  requestPasswordReset,
  resetPassword,
} from "./actions";
import { BOT_CHECK_FAILED, BOT_CHECK_UNAVAILABLE, TURNSTILE_FIELD } from "@/lib/auth/turnstile";

const AUTH_METHODS = [
  "signUp",
  "signInWithPassword",
  "verifyOtp",
  "resend",
  "resetPasswordForEmail",
] as const;

const EMAIL = "student@student.tudelft.nl";
const CODE = "1".repeat(CODE_LENGTH);
const PASSWORD = "p".repeat(MIN_PASSWORD_LENGTH + 2);
const TOKEN = "turnstile-token";
const IP = "203.0.113.7";
const SESSION = { access_token: "access", refresh_token: "refresh" };

type Action = (previous: never, formData: FormData) => Promise<unknown>;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function call(action: unknown, fields: Record<string, string>): Promise<unknown> {
  return (action as Action)(undefined as never, form(fields));
}

function fakeAuth(): Record<string, Fn> {
  return Object.fromEntries(AUTH_METHODS.map((name) => [name, vi.fn()]));
}

function authCalls(auth: Record<string, Fn>): number {
  return Object.values(auth).reduce((sum, fn) => sum + fn.mock.calls.length, 0);
}

const originalHeaderName = process.env.CLIENT_IP_HEADER;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CLIENT_IP_HEADER = "x-test-ip";
  state.requestHeaders = new Headers({ "x-test-ip": IP });
  state.cookieJar = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };

  state.authAuth = fakeAuth();
  state.authAuth.signUp.mockResolvedValue({ data: {}, error: null });
  state.authAuth.resend.mockResolvedValue({ data: {}, error: null });
  state.authAuth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  state.authAuth.signInWithPassword.mockResolvedValue({
    data: { user: { id: "user-1" }, session: SESSION },
    error: null,
  });
  state.authAuth.verifyOtp.mockResolvedValue({
    data: { user: { id: "user-1" }, session: SESSION },
    error: null,
  });

  // The cookie client also gets spies for the five Auth calls, to prove they are never used.
  const insert = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi.fn().mockResolvedValue({ data: { id: "user-1" }, error: null });
  const select = vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle })) }));
  state.cookieClient = {
    auth: {
      ...fakeAuth(),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from: vi.fn(() => ({ insert, select })),
    insert,
    maybeSingle,
    rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
  };

  mocks.verifyTurnstile.mockResolvedValue("passed");
  mocks.createAuthClient.mockImplementation(async () => state.authAuth);
  mocks.cancelRegistrationAs.mockResolvedValue({ data: true, error: null });
  mocks.startSession.mockImplementation(async () => ({
    supabase: state.cookieClient,
    error: null,
  }));
  mocks.createClient.mockImplementation(async () => state.cookieClient);
});

afterEach(() => {
  if (originalHeaderName === undefined) delete process.env.CLIENT_IP_HEADER;
  else process.env.CLIENT_IP_HEADER = originalHeaderName;
});

const registerFields = { email: EMAIL, [TURNSTILE_FIELD]: TOKEN };
const completeFields = {
  email: EMAIL,
  code: CODE,
  password: PASSWORD,
  programme: "CSE",
  year: "2",
  [TURNSTILE_FIELD]: TOKEN,
};
const resendFields = { email: EMAIL, intent: "resend", [TURNSTILE_FIELD]: TOKEN };
const OTHER = "other@student.tudelft.nl";
const changeFields = { email: OTHER, intent: "change", [TURNSTILE_FIELD]: TOKEN };
const resetFields = { email: EMAIL, code: CODE, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN };

const botCheckCases: {
  name: string;
  action: unknown;
  fields: Record<string, string>;
  invalid: Record<string, string>;
  authMethod: (typeof AUTH_METHODS)[number];
}[] = [
  {
    name: "register",
    action: register,
    fields: registerFields,
    invalid: { ...registerFields, email: "someone@gmail.com" },
    authMethod: "signUp",
  },
  {
    name: "login",
    action: login,
    fields: { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN },
    invalid: { email: EMAIL, password: "", [TURNSTILE_FIELD]: TOKEN },
    authMethod: "signInWithPassword",
  },
  {
    name: "requestPasswordReset",
    action: requestPasswordReset,
    fields: { email: EMAIL, [TURNSTILE_FIELD]: TOKEN },
    invalid: { email: "not-an-address", [TURNSTILE_FIELD]: TOKEN },
    authMethod: "resetPasswordForEmail",
  },
  {
    name: "completeRegistration code submit",
    action: completeRegistration,
    fields: completeFields,
    invalid: { ...completeFields, code: "12" },
    authMethod: "verifyOtp",
  },
  {
    name: "completeRegistration resend",
    action: completeRegistration,
    fields: resendFields,
    invalid: { ...resendFields, email: "someone@gmail.com" },
    authMethod: "resend",
  },
  {
    name: "completeRegistration change email",
    action: completeRegistration,
    fields: changeFields,
    invalid: { ...changeFields, email: "someone@gmail.com" },
    authMethod: "signUp",
  },
  {
    name: "resetPassword code submit",
    action: resetPassword,
    fields: resetFields,
    invalid: { ...resetFields, password: "short" },
    authMethod: "verifyOtp",
  },
  {
    name: "resetPassword resend",
    action: resetPassword,
    fields: { email: EMAIL, intent: "resend", [TURNSTILE_FIELD]: TOKEN },
    invalid: { email: "", intent: "resend", [TURNSTILE_FIELD]: TOKEN },
    authMethod: "resetPasswordForEmail",
  },
];

describe("bot check before Supabase", () => {
  describe.each(botCheckCases)("$name", ({ action, fields, invalid }) => {
    it("returns the bot check error and calls Supabase Auth not at all when the check fails", async () => {
      mocks.verifyTurnstile.mockResolvedValue("failed");

      const result = await call(action, fields);

      expect(result).toMatchObject({ error: BOT_CHECK_FAILED });
      expect(result).toHaveProperty("values");
      expect(mocks.createAuthClient).not.toHaveBeenCalled();
      expect(authCalls(state.authAuth)).toBe(0);
      expect(mocks.startSession).not.toHaveBeenCalled();
    });

    it("says the check is unavailable, without blaming the visitor, when it could not be done", async () => {
      mocks.verifyTurnstile.mockResolvedValue("unavailable");

      const result = await call(action, fields);

      expect(result).toMatchObject({ error: BOT_CHECK_UNAVAILABLE });
      expect(mocks.createAuthClient).not.toHaveBeenCalled();
      expect(authCalls(state.authAuth)).toBe(0);
    });

    it("gives the form token and the address from the configured header to the check", async () => {
      mocks.verifyTurnstile.mockResolvedValue("failed");

      await call(action, fields);

      expect(mocks.verifyTurnstile).toHaveBeenCalledTimes(1);
      expect(mocks.verifyTurnstile).toHaveBeenCalledWith(TOKEN, IP);
    });

    it("returns field errors without running the bot check for invalid input", async () => {
      const result = await call(action, invalid);

      expect(result).toHaveProperty("fieldErrors");
      expect(mocks.verifyTurnstile).not.toHaveBeenCalled();
      expect(mocks.createAuthClient).not.toHaveBeenCalled();
    });
  });

  it("passes an empty token when the form has none", async () => {
    mocks.verifyTurnstile.mockResolvedValue("failed");

    await call(login, { email: EMAIL, password: PASSWORD });

    expect(mocks.verifyTurnstile).toHaveBeenCalledWith("", IP);
  });

  it("passes no address when no header is configured", async () => {
    delete process.env.CLIENT_IP_HEADER;
    mocks.verifyTurnstile.mockResolvedValue("failed");

    await call(login, { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN });

    expect(mocks.verifyTurnstile).toHaveBeenCalledWith(TOKEN, undefined);
  });
});

describe("which client makes each call", () => {
  it.each(botCheckCases)(
    "$name makes its Auth call on the auth client and never on the cookie client",
    async ({ action, fields, authMethod }) => {
      await call(action, fields).catch((error: unknown) => {
        if (!(error instanceof Error) || !error.message.startsWith("REDIRECT:")) throw error;
      });

      expect(state.authAuth[authMethod]).toHaveBeenCalledTimes(1);
      expect(authCalls(state.cookieClient.auth)).toBe(
        // updateUser and signOut are cookie client calls and not among the five.
        state.cookieClient.auth.updateUser.mock.calls.length +
          state.cookieClient.auth.signOut.mock.calls.length,
      );
      for (const method of AUTH_METHODS) {
        expect(state.cookieClient.auth[method]).not.toHaveBeenCalled();
      }
    },
  );
});

describe("register", () => {
  it("sends the code and goes to the verify page", async () => {
    await expect(call(register, registerFields)).rejects.toThrow("REDIRECT:/verify");

    expect(state.authAuth.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL }),
    );
    expect(state.cookieJar.set).toHaveBeenCalled();
  });

  it("still goes to the verify page when the code was sent a moment ago", async () => {
    state.authAuth.signUp.mockResolvedValue({
      data: {},
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "For security purposes, you can only request this after 42 seconds.",
      },
    });

    await expect(call(register, registerFields)).rejects.toThrow("REDIRECT:/verify");
  });

  it("answers the site-wide hourly limit like a sent email, so it reveals nothing", async () => {
    state.authAuth.signUp.mockResolvedValue({
      data: {},
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "email rate limit exceeded",
      },
    });

    await expect(call(register, registerFields)).rejects.toThrow("REDIRECT:/verify");
  });
});

describe("login", () => {
  const fields = { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN };

  it("hands the session to the cookie client and redirects", async () => {
    await expect(call(login, fields)).rejects.toThrow("REDIRECT:");

    expect(mocks.startSession).toHaveBeenCalledWith(SESSION);
    expect(state.authAuth.signInWithPassword).toHaveBeenCalledWith({
      email: EMAIL,
      password: PASSWORD,
    });
  });

  it("lands on the calendar when the account has a profile", async () => {
    await expect(call(login, fields)).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);

    expect(state.cookieClient.from).toHaveBeenCalledWith("profiles");
  });

  it("sends an account without a profile to the account page to finish it", async () => {
    state.cookieClient.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(call(login, fields)).rejects.toThrow("REDIRECT:/account");
  });

  it("lands on the calendar when the profile cannot be read", async () => {
    state.cookieClient.maybeSingle.mockResolvedValue({ data: null, error: { message: "down" } });

    await expect(call(login, fields)).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);
  });

  it("goes to the page that was asked for, with or without a profile", async () => {
    state.cookieClient.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(call(login, { ...fields, next: "/courses/AE1110" })).rejects.toThrow(
      "REDIRECT:/courses/AE1110",
    );
  });

  it("still refuses a page outside the site that was asked for", async () => {
    await expect(call(login, { ...fields, next: "//evil.example" })).rejects.toThrow(
      "REDIRECT:" + SIGNED_IN_HOME,
    );
  });

  it("returns the generic error and does not redirect when the session cannot start", async () => {
    mocks.startSession.mockResolvedValue({
      supabase: state.cookieClient,
      error: { message: "boom" },
    });

    const result = await call(login, fields);

    expect(result).toMatchObject({ error: expect.stringMatching(/went wrong/i) });
  });

  it("says too many attempts when Supabase rate-limits the sign-in", async () => {
    state.authAuth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { code: "over_request_rate_limit", status: 429 },
    });

    const result = await call(login, fields);

    expect(result).toMatchObject({ error: expect.stringMatching(/Too many attempts/) });
    expect(mocks.startSession).not.toHaveBeenCalled();
  });
});

describe("requestPasswordReset", () => {
  it("goes to the reset page after sending the code", async () => {
    await expect(
      call(requestPasswordReset, { email: EMAIL, [TURNSTILE_FIELD]: TOKEN }),
    ).rejects.toThrow("REDIRECT:/reset-password");
  });

  it("answers the hourly email limit like a sent email", async () => {
    state.authAuth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: { code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" },
    });

    await expect(
      call(requestPasswordReset, { email: EMAIL, [TURNSTILE_FIELD]: TOKEN }),
    ).rejects.toThrow("REDIRECT:/reset-password");
  });
});

describe("resetPassword", () => {
  it("starts the session from the code check, sets the password on the cookie client and redirects", async () => {
    await expect(call(resetPassword, resetFields)).rejects.toThrow(
      "REDIRECT:" + SIGNED_IN_HOME,
    );

    expect(state.authAuth.verifyOtp).toHaveBeenCalledWith({
      email: EMAIL,
      token: CODE,
      type: "recovery",
    });
    expect(mocks.startSession).toHaveBeenCalledWith(SESSION);
    expect(state.cookieClient.auth.updateUser).toHaveBeenCalledWith({ password: PASSWORD });
    expect(mocks.startSession.mock.invocationCallOrder[0]).toBeLessThan(
      state.cookieClient.auth.updateUser.mock.invocationCallOrder[0],
    );
  });

  it("sends an account without a profile to the account page to finish it", async () => {
    state.cookieClient.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(call(resetPassword, resetFields)).rejects.toThrow("REDIRECT:/account");
  });

  it.each([
    ["the session cannot start", () =>
      mocks.startSession.mockResolvedValue({ supabase: state.cookieClient, error: { message: "boom" } })],
    ["the code check returns no session", () =>
      state.authAuth.verifyOtp.mockResolvedValue({ data: { user: { id: "user-1" }, session: null }, error: null })],
  ])("says the password was not changed and clears the used code when %s", async (_case, arrange) => {
    arrange();

    const result = await call(resetPassword, resetFields);

    expect(result).toEqual({
      error: expect.stringMatching(/Your password was not changed\. Send a new code to try again\./),
      values: { email: EMAIL },
    });
    expect(state.cookieClient.auth.updateUser).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.signOut).not.toHaveBeenCalled();
  });

  it("answers a resend like a sent one when the hourly email limit is reached", async () => {
    state.authAuth.resetPasswordForEmail.mockResolvedValue({
      data: {},
      error: { code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" },
    });

    const result = await call(resetPassword, {
      email: EMAIL,
      intent: "resend",
      [TURNSTILE_FIELD]: TOKEN,
    });

    expect(result).toHaveProperty("notice");
  });

  it("answers a resend with a notice and sends the email on the auth client", async () => {
    const result = await call(resetPassword, {
      email: EMAIL,
      intent: "resend",
      [TURNSTILE_FIELD]: TOKEN,
    });

    expect(result).toHaveProperty("notice");
    expect(state.authAuth.resetPasswordForEmail).toHaveBeenCalledWith(EMAIL);
  });
});

describe("completeRegistration", () => {
  it("starts the session, sets the password, saves the profile on the cookie client and redirects", async () => {
    await expect(call(completeRegistration, completeFields)).rejects.toThrow(
      "REDIRECT:" + SIGNED_IN_HOME,
    );

    expect(state.authAuth.verifyOtp).toHaveBeenCalledWith({
      email: EMAIL,
      token: CODE,
      type: "signup",
    });
    expect(mocks.startSession).toHaveBeenCalledWith(SESSION);
    expect(state.cookieClient.auth.updateUser).toHaveBeenCalledWith({ password: PASSWORD });
    expect(state.cookieClient.from).toHaveBeenCalledWith("profiles");
    expect(state.cookieClient.insert).toHaveBeenCalledWith({
      id: "user-1",
      programme_id: "CSE",
      year: 2,
    });
    expect(state.cookieClient.rpc).not.toHaveBeenCalled();
  });

  it("tries to start the session a second time, and finishes the account when that works", async () => {
    mocks.startSession
      .mockResolvedValueOnce({ supabase: state.cookieClient, error: { message: "timeout" } })
      .mockResolvedValueOnce({ supabase: state.cookieClient, error: null });

    await expect(call(completeRegistration, completeFields)).rejects.toThrow(
      "REDIRECT:" + SIGNED_IN_HOME,
    );

    expect(mocks.startSession).toHaveBeenCalledTimes(2);
    expect(state.cookieClient.auth.updateUser).toHaveBeenCalledWith({ password: PASSWORD });
    expect(mocks.cancelRegistrationAs).not.toHaveBeenCalled();
  });

  // The cookie client may still be signed in as someone else (an earlier visitor of this
  // browser): nothing may be removed or signed out on their behalf. The new account is
  // removed with its own token, and the registration starts again.
  it("removes the new account with its own token and leaves the cookie client alone when the session cannot start twice", async () => {
    mocks.startSession.mockResolvedValue({
      supabase: state.cookieClient,
      error: { message: "boom" },
    });

    const result = await call(completeRegistration, completeFields);

    expect(mocks.startSession).toHaveBeenCalledTimes(2);
    expect(mocks.cancelRegistrationAs).toHaveBeenCalledWith(SESSION.access_token);
    expect(result).toMatchObject({
      error: expect.stringMatching(/No account was created\. We sent you a new code/),
      values: { email: EMAIL, code: "" },
    });
    expect(state.authAuth.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: EMAIL }));
    expect(state.cookieClient.rpc).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.signOut).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.updateUser).not.toHaveBeenCalled();
    expect(state.cookieClient.from).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("says the account is not finished when removing it with its own token fails too", async () => {
    mocks.startSession.mockResolvedValue({
      supabase: state.cookieClient,
      error: { message: "boom" },
    });
    mocks.cancelRegistrationAs.mockResolvedValue({ data: null, error: { message: "down" } });

    const result = await call(completeRegistration, completeFields);

    expect(result).toEqual({
      error: expect.stringMatching(/confirmed, but your account is not finished\. Use "Forgot your password\?"/),
      values: { email: EMAIL },
    });
    expect(state.authAuth.signUp).not.toHaveBeenCalled();
    expect(state.cookieClient.rpc).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.signOut).not.toHaveBeenCalled();
  });

  it("leaves the cookie client alone when the code check returns no session", async () => {
    state.authAuth.verifyOtp.mockResolvedValue({
      data: { user: { id: "user-1" }, session: null },
      error: null,
    });

    const result = await call(completeRegistration, completeFields);

    expect(result).toMatchObject({ error: expect.stringMatching(/not finished/) });
    expect(mocks.startSession).not.toHaveBeenCalled();
    expect(mocks.cancelRegistrationAs).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(state.cookieClient.rpc).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.signOut).not.toHaveBeenCalled();
  });

  it("cancels the registration as the new student and signs out when the profile cannot be saved", async () => {
    state.cookieClient.insert.mockResolvedValue({ error: { code: "42501" } });

    const result = await call(completeRegistration, completeFields);

    expect(result).toMatchObject({ error: expect.stringMatching(/No account was created/) });
    expect(state.cookieClient.rpc).toHaveBeenCalledWith("cancel_unfinished_registration");
    expect(state.cookieClient.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("answers a resend like a sent one when the hourly email limit is reached", async () => {
    state.authAuth.resend.mockResolvedValue({
      data: {},
      error: { code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" },
    });

    const result = await call(completeRegistration, resendFields);

    expect(result).toHaveProperty("notice");
  });

  it("answers a resend with a notice and sends the email on the auth client", async () => {
    const result = await call(completeRegistration, resendFields);

    expect(result).toHaveProperty("notice");
    expect(state.authAuth.resend).toHaveBeenCalledWith({ type: "signup", email: EMAIL });
  });
});

describe("completeRegistration change email", () => {
  beforeEach(() => {
    state.cookieJar.get.mockReturnValue({ value: EMAIL });
  });

  function noSupabaseCalls() {
    expect(mocks.verifyTurnstile).not.toHaveBeenCalled();
    expect(mocks.createAuthClient).not.toHaveBeenCalled();
    expect(authCalls(state.authAuth)).toBe(0);
    expect(state.cookieJar.set).not.toHaveBeenCalled();
  }

  it("sends a code to the new address, remembers it and does not redirect", async () => {
    const result = await call(completeRegistration, changeFields);

    expect(state.authAuth.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: OTHER }));
    expect(state.cookieJar.set).toHaveBeenCalledWith(
      PENDING_EMAIL_COOKIE,
      OTHER,
      expect.objectContaining({ secure: false }),
    );
    expect(result).toEqual({
      notice: `If ${OTHER} has no account yet, we sent it a code. Enter it below.`,
      values: { email: OTHER, code: "" },
    });
    expect(state.authAuth.verifyOtp).not.toHaveBeenCalled();
    expect(state.authAuth.resend).not.toHaveBeenCalled();
  });

  it("sets a secure cookie on an https request", async () => {
    state.requestHeaders.set("x-forwarded-proto", "https");

    await call(completeRegistration, changeFields);

    expect(state.cookieJar.set).toHaveBeenCalledWith(
      PENDING_EMAIL_COOKIE,
      OTHER,
      expect.objectContaining({ secure: true }),
    );
  });

  it.each(["someone@gmail.com", "name+1@student.tudelft.nl"])(
    "refuses the new address %s without a bot check or Supabase call",
    async (email) => {
      const result = await call(completeRegistration, { ...changeFields, email });

      expect(result).toMatchObject({
        fieldErrors: { email: expect.any(String) },
        values: { email, changing: "1" },
      });
      noSupabaseCalls();
    },
  );

  it("refuses the address the code was already sent to, whatever its case and spaces", async () => {
    const result = await call(completeRegistration, {
      ...changeFields,
      email: " Student@Student.TUDelft.nl ",
    });

    expect(result).toMatchObject({
      fieldErrors: { email: "This is the address we already sent the code to." },
      values: { changing: "1" },
    });
    noSupabaseCalls();
  });

  it("returns the bot check error, keeps the field open and remembers nothing", async () => {
    mocks.verifyTurnstile.mockResolvedValue("failed");

    const result = await call(completeRegistration, changeFields);

    expect(result).toMatchObject({
      error: BOT_CHECK_FAILED,
      values: { email: OTHER, changing: "1" },
    });
    expect(state.cookieJar.set).not.toHaveBeenCalled();
  });

  it("still counts as sent when the code was sent a moment ago", async () => {
    state.authAuth.signUp.mockResolvedValue({
      data: {},
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "For security purposes, you can only request this after 42 seconds.",
      },
    });

    const result = await call(completeRegistration, changeFields);

    expect(result).toHaveProperty("notice");
    expect(state.cookieJar.set).toHaveBeenCalledWith(
      PENDING_EMAIL_COOKIE,
      OTHER,
      expect.anything(),
    );
  });

  it("also counts the hourly limit as sent", async () => {
    state.authAuth.signUp.mockResolvedValue({
      data: {},
      error: {
        code: "over_email_send_rate_limit",
        status: 429,
        message: "email rate limit exceeded",
      },
    });

    const result = await call(completeRegistration, changeFields);

    expect(result).toHaveProperty("notice");
    expect(state.cookieJar.set).toHaveBeenCalled();
  });

  it("returns the error, keeps the field open and remembers nothing for another signUp error", async () => {
    state.authAuth.signUp.mockResolvedValue({
      data: {},
      error: { code: "unexpected_failure", status: 500, message: "boom" },
    });

    const result = await call(completeRegistration, changeFields);

    expect(result).toMatchObject({
      error: expect.any(String),
      values: { email: OTHER, changing: "1" },
    });
    expect(state.cookieJar.set).not.toHaveBeenCalled();
  });

  it("confirms with the new address and the typed code, and never with the old address", async () => {
    await call(completeRegistration, changeFields);

    // Confirming ends in a redirect, which the test double throws.
    await call(completeRegistration, { ...completeFields, email: OTHER }).catch(() => undefined);

    expect(state.authAuth.verifyOtp).toHaveBeenCalledTimes(1);
    expect(state.authAuth.verifyOtp).toHaveBeenCalledWith({
      email: OTHER,
      token: CODE,
      type: "signup",
    });
    expect(state.authAuth.verifyOtp).not.toHaveBeenCalledWith(
      expect.objectContaining({ email: EMAIL }),
    );
  });
});

describe("the page asked for at login, carried through registration", () => {
  const NUDGE = `/connect/nudge?state=${"A".repeat(43)}`;
  // A cookie jar that keeps what is set, like the browser between the two steps.
  function realJar() {
    const values = new Map<string, string>();
    state.cookieJar = {
      set: vi.fn((name: string, value: string) => values.set(name, value)),
      get: vi.fn((name: string) => (values.has(name) ? { value: values.get(name) } : undefined)),
      delete: vi.fn((name: string) => values.delete(name)),
    };
    return values;
  }

  it("goes from register to the end of registering and is used once", async () => {
    const jar = realJar();
    await expect(call(register, { ...registerFields, next: NUDGE })).rejects.toThrow("REDIRECT:/verify");
    expect(jar.get(PENDING_NEXT_COOKIE)).toBe(NUDGE);

    await expect(call(completeRegistration, completeFields)).rejects.toThrow("REDIRECT:" + NUDGE);
    expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
  });

  it("keeps it with the same cookie options as the pending address", async () => {
    realJar();
    state.requestHeaders = new Headers({ "x-test-ip": IP, "x-forwarded-proto": "https" });
    await expect(call(register, { ...registerFields, next: NUDGE })).rejects.toThrow("REDIRECT:/verify");
    expect(state.cookieJar.set).toHaveBeenCalledWith(
      PENDING_NEXT_COOKIE,
      NUDGE,
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "lax" }),
    );
  });

  it.each(["//evil.example", "https://evil.example/x", "/\\evil.example", "/login?next=/x", "", "javascript:alert(1)"])(
    "never keeps a page safeNextPath refuses (%s), and lands home",
    async (next) => {
      const jar = realJar();
      await expect(call(register, { ...registerFields, next })).rejects.toThrow("REDIRECT:/verify");
      expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
      await expect(call(completeRegistration, completeFields)).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);
    },
  );

  it("checks an edited cookie again before using it", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, "//evil.example");
    await expect(call(completeRegistration, completeFields)).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);
  });

  it("clears what an earlier registration left when none is asked for now", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, "/courses/AE1110");
    await expect(call(register, registerFields)).rejects.toThrow("REDIRECT:/verify");
    expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
  });

  it("is kept when the login finds an unconfirmed address and goes to /verify", async () => {
    const jar = realJar();
    state.authAuth.signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { code: "email_not_confirmed", status: 400 },
    });
    await expect(
      call(login, { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN, next: NUDGE }),
    ).rejects.toThrow("REDIRECT:/verify");
    expect(jar.get(PENDING_NEXT_COOKIE)).toBe(NUDGE);
  });

  it("is kept for the next try when the registration cannot be finished", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, NUDGE);
    state.cookieClient.insert.mockResolvedValue({ error: { code: "XX000" } });
    await call(completeRegistration, completeFields);
    expect(jar.get(PENDING_NEXT_COOKIE)).toBe(NUDGE);
  });

  it("is forgotten on logout", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, NUDGE);
    await logoutWithoutRedirect();
    expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
  });

  // The "Log in" links on /register and /verify carry no next.
  it("is used, once, by a login whose form carries no next", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, NUDGE);
    const plain = { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN };
    await expect(call(login, plain)).rejects.toThrow("REDIRECT:" + NUDGE);
    expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);

    await expect(call(login, plain)).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);
  });

  it("gives way to the form's own next, and is forgotten", async () => {
    const jar = realJar();
    jar.set(PENDING_NEXT_COOKIE, NUDGE);
    await expect(
      call(login, { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN, next: "/courses/AE1110" }),
    ).rejects.toThrow("REDIRECT:/courses/AE1110");
    expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
  });

  it.each(["//evil.example", "https://evil.example/x", "/login?next=/x"])(
    "is checked again at login (%s) and lands home",
    async (value) => {
      const jar = realJar();
      jar.set(PENDING_NEXT_COOKIE, value);
      await expect(
        call(login, { email: EMAIL, password: PASSWORD, [TURNSTILE_FIELD]: TOKEN, next: "//evil.example" }),
      ).rejects.toThrow("REDIRECT:" + SIGNED_IN_HOME);
      expect(jar.has(PENDING_NEXT_COOKIE)).toBe(false);
    },
  );
});

describe("logout", () => {
  it("signs out on the cookie client without creating an auth client", async () => {
    await expect(logout()).rejects.toThrow("REDIRECT:/");

    expect(mocks.createAuthClient).not.toHaveBeenCalled();
    expect(state.cookieClient.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mocks.verifyTurnstile).not.toHaveBeenCalled();
  });

  it("signs out without redirecting when the browser loads the next page itself", async () => {
    await expect(logoutWithoutRedirect()).resolves.toBeUndefined();

    expect(state.cookieClient.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
