import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/app/ui/form.module.css";
import { PENDING_EMAIL_COOKIE, readPendingEmail } from "@/lib/auth/pending-email";
import { CompleteRegistrationForm } from "../forms";

export const metadata: Metadata = { title: "Finish your account — DelftRate" };

// Reading the cookie is only possible per request, so this runs inside the Suspense below.
async function CompleteRegistrationFormWithEmail() {
  const jar = await cookies();
  return <CompleteRegistrationForm initialEmail={readPendingEmail(jar.get(PENDING_EMAIL_COOKIE)?.value)} />;
}

export default function VerifyPage() {
  return (
    <>
      <span className="mono">Step 2 of 2</span>
      <h1 className={styles.title}>
        Check your <em>email.</em>
      </h1>
      <p className={styles.lead}>
        If this address has no account yet, we sent it a code that works for one hour. Enter
        it here and finish your account. Your programme and year cannot be changed later, and
        they decide which courses you can rate. At busy moments the email can take a while to
        arrive.
      </p>
      {/* The address comes from a cookie, which is only known per request. */}
      <Suspense fallback={<div className={styles.skeleton} />}>
        <CompleteRegistrationFormWithEmail />
      </Suspense>
      <p className={styles.footer}>
        Already have an account? <Link href="/login">Log in</Link> or{" "}
        <Link href="/forgot-password">reset your password</Link>.
      </p>
    </>
  );
}
