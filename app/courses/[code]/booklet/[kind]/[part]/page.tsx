import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import styles from "../Booklet.module.css";
import { BookletView } from "../BookletView";

export const metadata: Metadata = { title: "Booklet — DelftRate" };

export default function BookletPage({ params }: PageProps<"/courses/[code]/booklet/[kind]/[part]">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <Booklet params={params} />
      </Suspense>
    </div>
  );
}

async function Booklet({ params }: { params: PageProps<"/courses/[code]/booklet/[kind]/[part]">["params"] }) {
  const { code, kind, part } = await params;
  return <BookletView code={code} kind={kind} part={part} />;
}
