import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { withStartProfessor } from "@/lib/course-sheet";
import { getCourseSheet } from "@/lib/course-sheet-data";
import { papersNoun } from "@/lib/resources";
import { getCourseMaterial } from "@/lib/resources-data";
import { CourseCard } from "./CourseCard";
import { GlassPhoto } from "@/app/_components/GlassPhoto";
import styles from "./CourseCard.module.css";

export const metadata: Metadata = { title: "Course — DelftRate" };

export default function CoursePage({ params, searchParams }: PageProps<"/courses/[code]">) {
  return (
    <div className={styles.shell}>
      {/* Needs no data, so it is drawn at once. */}
      <GlassPhoto />
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <Course params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// A design trial (Pack 21): only this course page rates with the six trial face sliders.
function trialFor(code: string): "sliders" | undefined {
  return code === "AE2111-I" ? "sliders" : undefined;
}

async function Course({
  params,
  searchParams,
}: {
  params: PageProps<"/courses/[code]">["params"];
  searchParams: PageProps<"/courses/[code]">["searchParams"];
}) {
  const { code: raw } = await params;
  // "?professor=<id>" opens the card on that professor, as a leaderboard row for one
  // professor asks for.
  const { professor } = await searchParams;
  // Signed-out visitors go to the login page first, whatever the address holds.
  await requireUser();
  // A broken escape in the address (such as %E0%A4%A) is a course that does not exist.
  let code: string;
  try {
    code = decodeURIComponent(raw);
  } catch {
    notFound();
  }
  const found = await getCourseSheet(code);
  if (!found) notFound();
  // The study material is keyed by the course code as the database spells it.
  const material = await getCourseMaterial(found.course.code);
  return (
    <CourseCard
      course={found.course}
      sheet={withStartProfessor(found.sheet, professor)}
      ranks={found.ranks}
      details={found.details}
      trial={trialFor(found.course.code)}
      resources={material.resources}
      booklets={{
        knowledge: material.knowledge && {
          topics: material.knowledge.topics.length,
          lectures: material.knowledge.basis.lectures,
        },
        exams: material.exams && {
          papers: material.exams.basis.papers.length,
          noun: papersNoun(material.exams),
        },
      }}
    />
  );
}
