import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "@/app/ui/form.module.css";
import { LoginForm, RegisterLink } from "../forms";

export const metadata: Metadata = { title: "Log in — DelftRate" };

export default function LoginPage() {
  return (
    <>
      <span className="mono">Welcome back</span>
      <h1 className={styles.title}>
        Log <em>in.</em>
      </h1>
      <p className={styles.lead}>Course pages are for TU Delft students and staff with an account.</p>
      {/* The form reads the page to return to from the page address, which is only known per request. */}
      <Suspense fallback={<div className={styles.skeleton} />}>
        <LoginForm />
      </Suspense>
      <p className={styles.footer}>
        No account yet?{" "}
        {/* Keeps ?next=, which is only known per request. */}
        <Suspense fallback={<Link href="/register">Create one</Link>}>
          <RegisterLink />
        </Suspense>
      </p>
    </>
  );
}
