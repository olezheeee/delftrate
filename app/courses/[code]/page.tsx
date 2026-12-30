import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { amsterdamDayOf, rateableReason } from "@/lib/academic-year";
import { requireProfile } from "@/lib/auth/session";
import { formatViewAs, getViewAs } from "@/lib/auth/view-as";
import { dialogLecturers } from "@/lib/course-parts";
import { withStartProfessor } from "@/lib/course-sheet";
import { getCourseSheet, getOwnBest, getOwnRating } from "@/lib/course-sheet-data";
import { partOpenings, ratingLock, type OwnRating } from "@/lib/rating";
import { partForProfessor, partPagePath, partsHaveOwnPages } from "@/lib/part-pages";
import { sameLecturers } from "@/lib/part-sheet";
import { getCourseMaterial } from "@/lib/resources-data";
import { calendarBackHref, calendarFrom, parseCalendarFrom } from "@/lib/calendar-return";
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
  // "?from=<year>-<curriculum>": where on the calendar the student opened the course, for "← Calendar".
  const { professor, from } = await searchParams;
  const place = parseCalendarFrom(from);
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
  if (partsHaveOwnPages(found.course.code, found.parts)) {
    // A lecturer link opens the page of the part that lecturer teaches.
    const own = partForProfessor(found.parts, professor);
    if (own && typeof professor === "string") {
      redirect(`${partPagePath(found.course.code, own.name)}?professor=${encodeURIComponent(professor)}`);
    }
    // Parts are rated on their own pages, so the student's own rating is not read here, except their best
    // lecturer, which is for the whole course and is marked in the chart. Viewing as another student: not theirs to see.
    // A failed read only leaves out the mark (getOwnBest logs it).
    const [material, mine] = await Promise.all([
      getCourseMaterial(found.course.code),
      found.best !== null && !view ? getOwnBest(found.course.id, user.id) : null,
    ]);
    return (
      <>
        <ViewAsSync view={view ? formatViewAs(view) : ""} />
        <PartIndex
          course={found.course}
          parts={found.parts}
          resources={material.resources}
          booklets={bookletSummary(found.course.code, material)}
          best={found.best}
          mine={mine}
          lecturers={found.sheet.professors}
          sharedLecturers={sameLecturers(found.parts)}
          calendarHref={calendarBackHref(found.course.programme, found.course.year, place)}
          from={place ? calendarFrom(place.year, place.curriculum) : null}
        />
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
  const studentYear = view?.year ?? profile.year;
  const today = amsterdamDayOf(new Date());
  // A course with parts opens part by part, each from the day after the exam week of its own quarter.
  const openings = partOpenings({
    courseYear: found.course.year,
    courseQuarters: found.course.quarters,
    studentYear,
    courseFirstCohort: found.course.firstCohort,
    coursePrevious: found.course.previous,
    today,
    parts: found.parts,
  });
  // The parts that are not open, with the day they open; empty when every part is open (or there are none).
  const closedParts: Record<string, string | null> = {};
  for (const part of found.parts) {
    if (!openings[part.id].open) closedParts[part.id] = openings[part.id].from;
  }
  // Whether the course is open as a whole (its own last quarter has finished). Until then the database judges
  // a course with parts part by part, also when every part is open already.
  const wholeOpen =
    rateableReason({
      courseYear: found.course.year,
      quarters: found.course.quarters,
      studentYear,
      firstCohort: found.course.firstCohort,
      previously: found.course.previous,
      today,
    }) === null;
  // The lecturers the dialog offers, by the same function the card uses, so the lock counts what it shows.
  const offered = dialogLecturers(found.sheet.professors, found.parts, closedParts, wholeOpen);
  const lock = ratingLock({
    userProgramme: view?.programme ?? profile.programme_id,
    courseProgramme: found.course.programme,
    courseYear: found.course.year,
    courseQuarters: found.course.quarters,
    courseFirstCohort: found.course.firstCohort,
    coursePrevious: found.course.previous,
    studentYear,
    today,
    parts: found.parts.length > 0 ? found.parts : undefined,
    professorCount: offered.length,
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
        closedParts={closedParts}
        wholeOpen={wholeOpen}
        viewOnly={view !== null}
        resources={material.resources}
        booklets={bookletSummary(found.course.code, material)}
        bestTally={found.best}
        calendarHref={calendarBackHref(found.course.programme, found.course.year, place)}
      />
    </>
  );
}
