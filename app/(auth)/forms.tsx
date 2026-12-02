"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useState } from "react";
import {
  Field,
  Messages,
  PasswordField,
  ProfileFields,
  ResendButton,
  SubmitButton,
  type FormState,
} from "@/app/ui/form";
import styles from "@/app/ui/form.module.css";
import { ACCOUNT_EMAIL_ENDINGS, CODE_LENGTH, MIN_PASSWORD_LENGTH } from "@/lib/auth/validation";
import {
  completeRegistration,
  login,
  register,
  requestPasswordReset,
  resetPassword,
} from "./actions";
import { BotCheck, Turnstile } from "./Turnstile";

const EMPTY: FormState = {};

// The page that was asked for at the login page (?next=) travels on to the end of
// registering; the server checks it (safeNextPath) before it is kept or used.
export function RegisterForm() {
  const [state, action] = useActionState(register, EMPTY);
  const next = useSearchParams().get("next") ?? "";
  return (
    <form action={action} className={styles.form}>
      <BotCheck>
        <Messages state={state} />
        <input type="hidden" name="next" value={next} />
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          defaultValue={state.values?.email}
          error={state.fieldErrors?.email}
        />
        <Turnstile resetSignal={state} />
        <SubmitButton pendingLabel="Sending the code…">Send me a code</SubmitButton>
      </BotCheck>
    </form>
  );
}

function CodeField({ value, error }: { value?: string; error?: string }) {
  return (
    <Field
      label={`${CODE_LENGTH}-digit code`}
      name="code"
      className={styles.code}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]*"
      maxLength={CODE_LENGTH + 4}
      required
      autoFocus
      defaultValue={value}
      error={error}
    />
  );
}

function ResendHint() {
  return (
    <p className={styles.hint}>
      No email after a minute? Look in your spam folder, or{" "}
      <ResendButton>send a new code</ResendButton>.
    </p>
  );
}

// initialEmail is the address the code was sent to, from the pending-email cookie. The
// form shows it rather than letting it be edited, so the page always says where the code
// went; "Change email" sends a code to another address instead (intent=change in
// completeRegistration, which also moves the cookie, so initialEmail follows). Without the
// cookie (it expired, or the page was opened directly) the address is an ordinary field.
export function CompleteRegistrationForm({ initialEmail = "" }: { initialEmail?: string }) {
  const [state, action] = useActionState(completeRegistration, EMPTY);
  const sentTo = initialEmail;

  // Whether the address is being changed. The button below opens it. A failed change keeps
  // it open (the action sends back changing=1); every other answer closes it.
  const [changing, setChanging] = useState(false);
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    setChanging(state.values?.changing === "1");
  }
  const editing = sentTo !== "" && changing;
  // Messages belong to the view they came from: one from before "Change email" was chosen
  // is about the old address, and one from a failed change is not about the code.
  const fromChange = state.values?.changing === "1";
  const showMessages = editing === fromChange;

  return (
    <form action={action} className={styles.form}>
      <BotCheck>
        {showMessages && <Messages state={state} />}
        {editing ? (
          <>
            <input type="hidden" name="intent" value="change" />
            <Field
              label="New email address"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              autoFocus
              defaultValue={fromChange ? state.values?.email : ""}
              hint={`Use an address ending in ${ACCOUNT_EMAIL_ENDINGS}. We send a new code there.`}
              error={fromChange ? state.fieldErrors?.email : undefined}
            />
          </>
        ) : sentTo ? (
          <div className={styles.field}>
            <input type="hidden" name="email" value={sentTo} />
            <span className={styles.label}>Code sent to</span>
            <p className={styles.address}>{sentTo}</p>
            {state.fieldErrors?.email && !fromChange && (
              <p className={styles.fieldError}>{state.fieldErrors.email}</p>
            )}
            <p className={styles.hint}>
              Wrong address?{" "}
              <button type="button" className={styles.textButton} onClick={() => setChanging(true)}>
                Change email
              </button>
            </p>
          </div>
        ) : (
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            required
            defaultValue={state.values?.email}
            error={state.fieldErrors?.email}
          />
        )}
        {/* Kept mounted while the address is changed, so "Keep" brings back what was typed.
            A disabled fieldset is neither validated nor sent with the change form. */}
        <fieldset className={styles.parked} disabled={editing} hidden={editing}>
          <div className={styles.form}>
            <CodeField value={state.values?.code} error={state.fieldErrors?.code} />
            <PasswordField
              label="Choose a password"
              name="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              error={state.fieldErrors?.password}
            />
            <ProfileFields state={state} />
          </div>
        </fieldset>
        {/* One widget for both views, so switching between them does not draw it again. */}
        <Turnstile resetSignal={state} />
        {editing ? (
          <>
            <SubmitButton pendingLabel="Sending the code…">Send me a code</SubmitButton>
            <p className={styles.hint}>
              <button
                type="button"
                className={`${styles.textButton} ${styles.keepButton}`}
                onClick={() => setChanging(false)}
              >
                Keep {sentTo}
              </button>
            </p>
          </>
        ) : (
          <>
            <SubmitButton pendingLabel="Creating your account…">Create account</SubmitButton>
            <ResendHint />
          </>
        )}
      </BotCheck>
    </form>
  );
}

// "Create one" on the login page, keeping the page that was asked for (?next=).
export function RegisterLink() {
  const next = useSearchParams().get("next");
  return <Link href={next ? `/register?${new URLSearchParams({ next })}` : "/register"}>Create one</Link>;
}

export function LoginForm() {
  const [state, action] = useActionState(login, EMPTY);
  const next = useSearchParams().get("next") ?? "";
  return (
    <form action={action} className={styles.form}>
      <BotCheck>
        <Messages state={state} />
        <input type="hidden" name="next" value={next} />
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          defaultValue={state.values?.email}
          error={state.fieldErrors?.email}
        />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          required
          error={state.fieldErrors?.password}
        />
        <Turnstile resetSignal={state} />
        <SubmitButton pendingLabel="Logging in…">Log in</SubmitButton>
        <p className={styles.hint}>
          <Link className={styles.link} href="/forgot-password">
            Forgot your password?
          </Link>
        </p>
      </BotCheck>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action] = useActionState(requestPasswordReset, EMPTY);
  return (
    <form action={action} className={styles.form}>
      <BotCheck>
        <Messages state={state} />
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          defaultValue={state.values?.email}
          error={state.fieldErrors?.email}
        />
        <Turnstile resetSignal={state} />
        <SubmitButton pendingLabel="Sending…">Send a reset code</SubmitButton>
      </BotCheck>
    </form>
  );
}

export function ResetPasswordForm({ initialEmail = "" }: { initialEmail?: string }) {
  const [state, action] = useActionState(resetPassword, EMPTY);
  const email = state.values?.email ?? initialEmail;
  return (
    <form action={action} className={styles.form}>
      <BotCheck>
        <Messages state={state} />
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={email}
          error={state.fieldErrors?.email}
        />
        <CodeField value={state.values?.code} error={state.fieldErrors?.code} />
        <PasswordField
          label="New password"
          name="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          error={state.fieldErrors?.password}
        />
        <Turnstile resetSignal={state} />
        <SubmitButton pendingLabel="Saving…">Set new password</SubmitButton>
        <ResendHint />
      </BotCheck>
    </form>
  );
}
