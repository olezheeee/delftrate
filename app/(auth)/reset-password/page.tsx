import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/app/ui/form.module.css";
import { PENDING_EMAIL_COOKIE, readPendingEmail } from "@/lib/auth/pending-email";
import { ResetPasswordForm } from "../forms";

export const metadata: Metadata = { title: "Choose a new password — DelftRate" };

// Reading the cookie is only possible per request, so this runs inside the Suspense below.
async function ResetPasswordFormWithEmail() {
  const jar = await cookies();
  return <ResetPasswordForm initialEmail={readPendingEmail(jar.get(PENDING_EMAIL_COOKIE)?.value)} />;
}

export default function ResetPasswordPage() {
  return (
    <>
      <span className="mono">Password</span>
      <h1 className={styles.title}>
        Choose a new <em>password.</em>
      </h1>
      <p className={styles.lead}>
        If there is an account with that email address, we sent it a code. Enter the code and
        your new password. The code works for one hour. At busy moments the email can take a while to arrive.
      </p>
      {/* The address comes from a cookie, which is only known per request. */}
      <Suspense fallback={<div className={styles.skeleton} />}>
        <ResetPasswordFormWithEmail />
      </Suspense>
      <p className={styles.footer}>
        <Link href="/login">Back to log in</Link>
      </p>
    </>
  );
}
