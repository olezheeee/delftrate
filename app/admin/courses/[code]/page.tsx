import type { Metadata } from "next";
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
import { groupManualVotes, voteKey } from "@/lib/admin/manual-votes";
import { programmeName } from "@/lib/auth/programmes";
import { ChangeLog } from "@/app/admin/ChangeLog";
import { HideSwitch } from "./HideSwitch";
import { ManualVotes } from "./ManualVotes";
import { GuardedLink, UnsavedVotesProvider } from "./UnsavedVotes";
import styles from "./course.module.css";

export const metadata: Metadata = {
  title: "DelftRate",
  robots: { index: false },
};

export default function AdminCoursePage({ params }: PageProps<"/admin/courses/[code]">) {
  // The provider wraps both links, so leaving with unsaved manual votes asks first.
  return (
    <UnsavedVotesProvider>
      <div className={styles.shell}>
        <header className={styles.top}>
          <GuardedLink href="/" className={styles.brand}>
            Delft<em>Rate</em>
          </GuardedLink>
        </header>
        {/* Reads the address and the session, so it is rendered per request. The proxy has
            already turned away anyone who is not an admin; requireAdmin() is the second gate. */}
        <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
          <AdminCourse params={params} />
        </Suspense>
      </div>
    </UnsavedVotesProvider>
  );
}

async function AdminCourse({ params }: { params: PageProps<"/admin/courses/[code]">["params"] }) {
  const { code } = await params;
  await requireAdmin();
  // A broken escape in the address (such as %E0%A4%A) is a course that does not exist.
  let decoded: string;
  try {
    decoded = decodeURIComponent(code);
  } catch {
    notFound();
  }
  const found = await getAdminCourse(decoded);
  if (!found) notFound();
  const { course, subject, professors, parts, manualVotes, minVotes, earlyMinVotes } = found;
  const grouped = groupManualVotes(manualVotes);

  return (
    <main className={styles.main}>
      <GuardedLink href="/admin" className={styles.back}>
        ← Admin
      </GuardedLink>
      <div>
        <span className="mono">Admin · Course</span>
        <h1 className={styles.title}>
          {course.code} · {course.name}
        </h1>
        <p className={styles.meta}>
          {programmeName(course.programme)} · Year {course.year}
        </p>
      </div>

      <Block
        courseId={course.id}
        professorId={null}
        grouped={grouped}
        title={parts.length > 0 ? "Subject · whole course" : "Subject"}
        headingLevel={2}
        visibility={visibilityLabel(subject, minVotes, earlyMinVotes)}
        criteria={subjectCriteria(subject)}
      />

      {parts.length > 0 ? (
        <>
          <h2 className={styles.blockTitle}>Parts</h2>
          <p className={styles.meta}>
            Each part has its own subject rating. Manual votes entered for a part count for that part only; the
            whole course above keeps its own manual votes, and the ranks and the site totals read those.
          </p>
          {parts.map((part) => (
            <Block
              key={part.id}
              courseId={course.id}
              professorId={null}
              partId={part.id}
              grouped={grouped}
              title={part.name}
              headingLevel={3}
              visibility={visibilityLabel(part.stats, minVotes, earlyMinVotes)}
              criteria={subjectCriteria(part.stats)}
            />
          ))}
        </>
      ) : null}

      <h2 className={styles.blockTitle}>Professors</h2>
      {professors.length === 0 ? (
        <p className={styles.empty}>No professors are linked to this course.</p>
      ) : (
        professors.map((p) => (
          <Block
            key={p.id}
            courseId={course.id}
            professorId={p.id}
            hidden={p.hidden}
            grouped={grouped}
            title={p.name}
            headingLevel={3}
            visibility={visibilityLabel(p.stats, minVotes, earlyMinVotes, p.hidden)}
            criteria={professorCriteria(p.stats)}
          />
        ))
      )}
      <section className={styles.block} aria-labelledby="log-title">
        <h2 id="log-title" className={styles.blockTitle}>
          Change log
        </h2>
        <ChangeLog courseId={course.id} limit={50} />
      </section>
    </main>
  );
}

function Block({
  courseId,
  professorId,
  partId = null,
  hidden,
  grouped,
  title,
  headingLevel,
  visibility,
  criteria,
}: {
  courseId: string;
  professorId: string | null;
  /** A part of the course: the block then holds that part's subject criteria. */
  partId?: string | null;
  hidden?: boolean;
  grouped: Map<string, Map<number, number>>;
  title: string;
  headingLevel: 2 | 3;
  visibility: { visible: boolean; text: string };
  criteria: CriterionRow[];
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className={styles.block}>
      <div className={styles.blockHead}>
        <Heading className={styles.blockTitle}>{title}</Heading>
        <span className={`${styles.badge} ${visibility.visible ? styles.badgeOk : styles.badgeWarn}`}>
          {visibility.text}
        </span>
        {professorId ? <HideSwitch professorId={professorId} professorName={title} hidden={hidden ?? false} /> : null}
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
            <ManualVotes
              courseId={courseId}
              professorId={professorId}
              partId={partId}
              criterion={c.key}
              label={c.label}
              owner={title}
              initial={[...(grouped.get(voteKey(professorId, c.key, partId)) ?? [])]}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
