import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/app/ui/form.module.css";
import { ACCOUNT_EMAIL_ENDINGS } from "@/lib/auth/validation";
import { RegisterForm } from "../forms";

export const metadata: Metadata = { title: "Create an account — DelftRate" };

export default function RegisterPage() {
  return (
    <>
      <span className="mono">New here · step 1 of 2</span>
      <h1 className={styles.title}>
        Create your <em>account.</em>
      </h1>
      <p className={styles.lead}>
        Start with your TU Delft email address, ending in {ACCOUNT_EMAIL_ENDINGS}. We send it a
        code, and with the code you choose your password, programme and year.
      </p>
      {/* The form reads the page to return to from the page address, which is only known per request. */}
      <Suspense fallback={<div className={styles.skeleton} />}>
        <RegisterForm />
      </Suspense>
      <p className={styles.footer}>
        We use your email address to confirm your account, sign you in and reset your password. On
        the site it is never shown with your ratings: others see only averages and vote counts.
      </p>
      <p className={styles.footer}>
        Already have an account? <Link href="/login">Log in</Link>
      </p>
      <p className={styles.footer}>
        What we store and why: see our <Link href="/privacy">privacy statement</Link>.
      </p>
    </>
  );
}
