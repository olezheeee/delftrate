import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { amsterdamDayOf } from "@/lib/academic-year";
import { requireProfile } from "@/lib/auth/session";
import { formatViewAs, getViewAs } from "@/lib/auth/view-as";
import { withStartProfessor } from "@/lib/course-sheet";
import { getCourseSheet, getOwnRating } from "@/lib/course-sheet-data";
import { ratingLock, type OwnRating } from "@/lib/rating";
import { partForProfessor, partPagePath, partsHaveOwnPages } from "@/lib/part-pages";
import { getCourseMaterial } from "@/lib/resources-data";
import { CourseCard } from "./CourseCard";
import { bookletSummary } from "./booklet-summary";
import { PartIndex } from "./PartIndex";
import { GlassPhoto } from "@/app/_components/GlassPhoto";
import { SiteFooter } from "@/app/_components/SiteFooter";
import { ViewAsSync } from "@/app/_components/ViewAsSync";
import styles from "./CourseCard.module.css";

// What a student who has rated nothing starts from.
const NO_RATING: OwnRating = { subject: null, parts: {}, professors: {}, best: null };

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
  // The owner can look at the page as a student of another programme and year (display only).
  const view = await getViewAs();
  // A broken escape in the address (such as %E0%A4%A) is a course that does not exist.
  let code: string;
  try {
    code = decodeURIComponent(raw);
  } catch {
    notFound();
  }
  const found = await getCourseSheet(code);
  if (!found) notFound();
  if (partsHaveOwnPages(found.parts)) {
    // A lecturer link opens the page of the part that lecturer teaches.
    const own = partForProfessor(found.parts, professor);
    if (own && typeof professor === "string") {
      redirect(`${partPagePath(found.course.code, own.name)}?professor=${encodeURIComponent(professor)}`);
    }
    // Parts are rated on their own pages, so the student's own rating is not read here.
    const material = await getCourseMaterial(found.course.code);
    return (
      <>
        <ViewAsSync view={view ? formatViewAs(view) : ""} />
        <PartIndex course={found.course} parts={found.parts} resources={material.resources} booklets={bookletSummary(material)} />
      </>
    );
  }
  // The study material is keyed by the course code as the database spells it.
  const [material, ownRating] = await Promise.all([
    getCourseMaterial(found.course.code),
    // Viewing as another student: their ratings are not the owner's to see, so start empty.
    view ? NO_RATING : getOwnRating(found.course.id, user.id),
  ]);
  // Today's date differs per request, so it is read after the request is known.
  await connection();
  const lock = ratingLock({
    userProgramme: view?.programme ?? profile.programme_id,
    courseProgramme: found.course.programme,
    courseYear: found.course.year,
    courseQuarters: found.course.quarters,
    courseFirstCohort: found.course.firstCohort,
    coursePrevious: found.course.previous,
    studentYear: view?.year ?? profile.year,
    today: amsterdamDayOf(new Date()),
    professorCount: found.sheet.professors.length,
  });
  return (
    <>
      <ViewAsSync view={view ? formatViewAs(view) : ""} />
      <CourseCard
        // Keyed by the user: the card keeps the ratings in state, and another person signing in
        // on this browser must not see the previous person's values.
        // While viewing as another student, the view is part of the key too, so the sliders
        // never carry over from one view to the next.
        key={view ? `${user.id}:${view.programme}:${view.year}` : user.id}
        course={found.course}
        sheet={withStartProfessor(found.sheet, professor)}
        ranks={found.ranks}
        details={found.details}
        parts={found.parts}
        ownRating={ownRating}
        lock={lock}
        viewOnly={view !== null}
        resources={material.resources}
        booklets={bookletSummary(material)}
        bestTally={found.best}
      />
    </>
  );
}
