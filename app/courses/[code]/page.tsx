import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { amsterdamDayOf } from "@/lib/academic-year";
import { requireProfile } from "@/lib/auth/session";
import { withStartProfessor } from "@/lib/course-sheet";
import { getCourseSheet, getOwnRating } from "@/lib/course-sheet-data";
import { ratingLock } from "@/lib/rating";
import { papersNoun, type ExamBooklet, type KnowledgeBooklet } from "@/lib/resources";
import { getCourseMaterial } from "@/lib/resources-data";
import { CourseCard } from "./CourseCard";
import type { BookletPair } from "./Resources";
import { GlassPhoto } from "@/app/_components/GlassPhoto";
import { SiteFooter } from "@/app/_components/SiteFooter";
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
      <SiteFooter />
    </div>
  );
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
  // Signed-out visitors go to the login page first, whatever the address holds. The
  // programme decides whether the user may rate, so an account without a profile is sent
  // to finish it first.
  const { user, profile } = await requireProfile();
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
  const [material, ownRating] = await Promise.all([
    getCourseMaterial(found.course.code),
    getOwnRating(found.course.id, user.id),
  ]);
  // Today's date differs per request, so it is read after the request is known.
  await connection();
  const lock = ratingLock({
    userProgramme: profile.programme_id,
    courseProgramme: found.course.programme,
    courseYear: found.course.year,
    courseQuarters: found.course.quarters,
    courseFirstCohort: found.course.firstCohort,
    coursePrevious: found.course.previous,
    studentYear: profile.year,
    today: amsterdamDayOf(new Date()),
    professorCount: found.sheet.professors.length,
  });
  return (
    <CourseCard
      course={found.course}
      sheet={withStartProfessor(found.sheet, professor)}
      ranks={found.ranks}
      details={found.details}
      parts={found.parts}
      ownRating={ownRating}
      lock={lock}
      resources={material.resources}
      booklets={{
        ...summarise(material),
        parts: material.parts.map((part) => ({ slug: part.slug, name: part.name, ...summarise(part) })),
      }}
    />
  );
}

// What the card needs to know about one pair of booklets.
function summarise({ knowledge, exams }: { knowledge: KnowledgeBooklet | null; exams: ExamBooklet | null }): BookletPair {
  return {
    knowledge: knowledge && { topics: knowledge.topics.length, lectures: knowledge.basis.lectures },
    exams: exams && { papers: exams.basis.papers.length, noun: papersNoun(exams) },
  };
}
