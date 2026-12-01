import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin/access";
import { ChangeLog } from "../ChangeLog";
import styles from "../admin.module.css";

export const metadata: Metadata = {
  title: "DelftRate",
  robots: { index: false },
};

export default function AdminLogPage() {
  return (
    <div className={styles.shell}>
      <Link href="/" className={styles.brand}>
        Delft<em>Rate</em>
      </Link>
      <main className={styles.main}>
        {/* The proxy has already turned away anyone who is not an admin; requireAdmin()
            below is the second gate. */}
        <Suspense fallback={<div className={styles.skeleton} />}>
          <WholeLog />
        </Suspense>
      </main>
    </div>
  );
}

// The most the page shows; the database function allows up to 1000.
const LIMIT = 500;

async function WholeLog() {
  await requireAdmin(); // first: nothing is read before the admin check
  return (
    <>
      <Link href="/admin" className={styles.back}>
        ← Admin
      </Link>
      <h1 className={styles.title}>
        Change <em>log.</em>
      </h1>
      <p className={styles.note}>
        The newest {LIMIT} changes. Older ones are kept in the database (tables manual_vote_changes,
        professor_visibility_changes and in_person_voter_changes).
      </p>
      <section className={styles.section} aria-label="Change log">
        <ChangeLog limit={LIMIT} />
      </section>
    </>
  );
}
