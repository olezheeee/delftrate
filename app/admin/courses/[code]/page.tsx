import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin/access";
import {
  formatAverage,
  getAdminCourse,
  professorCriteria,
  subjectCriteria,
  visibilityLabel,
  type CriterionRow,
} from "@/lib/admin/course";
import { programmeName } from "@/lib/auth/programmes";
import styles from "./course.module.css";

export const metadata: Metadata = {
  title: "DelftRate",
  robots: { index: false },
};

export default function AdminCoursePage({ params }: PageProps<"/admin/courses/[code]">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. Everything that
          names the panel sits inside it, so a student sees only the not-found page. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <AdminCourse params={params} />
      </Suspense>
    </div>
  );
}

async function AdminCourse({ params }: { params: PageProps<"/admin/courses/[code]">["params"] }) {
  const { code } = await params;
  await requireAdmin();
  const found = await getAdminCourse(decodeURIComponent(code));
  if (!found) notFound();
  const { course, subject, professors } = found;

  return (
    <main className={styles.main}>
      <Link href="/admin" className={styles.back}>
        ← Admin
      </Link>
      <div>
        <span className="mono">Admin · Course</span>
        <h1 className={styles.title}>
          {course.code} · {course.name}
        </h1>
        <p className={styles.meta}>
          {programmeName(course.programme)} · Year {course.year}
        </p>
      </div>

      {/* Next round: the manual-vote editor goes into each block below. */}
      <Block
        title="Subject"
        visibility={visibilityLabel(subject)}
        criteria={subjectCriteria(subject)}
      />

      <h2 className={styles.blockTitle}>Professors</h2>
      {professors.length === 0 ? (
        <p className={styles.empty}>No professors are linked to this course.</p>
      ) : (
        professors.map((p) => (
          <Block
            key={p.id}
            title={p.name}
            visibility={visibilityLabel(p.stats, p.hidden)}
            criteria={professorCriteria(p.stats)}
          />
        ))
      )}
    </main>
  );
}

function Block({
  title,
  visibility,
  criteria,
}: {
  title: string;
  visibility: { visible: boolean; text: string };
  criteria: CriterionRow[];
}) {
  return (
    <section className={styles.block}>
      <div className={styles.blockHead}>
        <h3 className={styles.blockTitle}>{title}</h3>
        <span className={`${styles.badge} ${visibility.visible ? styles.badgeOk : styles.badgeWarn}`}>
          {visibility.text}
        </span>
      </div>
      <ul className={styles.criteria}>
        {criteria.map((c) => (
          <li key={c.key} className={styles.criterion}>
            <span className={styles.criterionLabel}>{c.label}</span>
            <span className={styles.criterionValue}>
              <span className={styles.average}>{formatAverage(c.average)}</span>
              <span className={styles.votes}>
                {c.votes} {c.votes === 1 ? "vote" : "votes"}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
