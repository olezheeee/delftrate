import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { amsterdamDayOf } from "@/lib/academic-year";
import { requireProfile } from "@/lib/auth/session";
import { formatViewAs, getViewAs } from "@/lib/auth/view-as";
import { withStartProfessor } from "@/lib/course-sheet";
import { getCourseSheet, getOwnRating } from "@/lib/course-sheet-data";
import { findPartBySlug, partSlug, partsHaveOwnPages } from "@/lib/part-pages";
import { borrowsCourseNumbers, NO_PART_RANKS, ownRatingForPart, partDetails, partSheet, sharesLecturers } from "@/lib/part-sheet";
import { ratingLock, type OwnRating } from "@/lib/rating";
import { isPartSlug, resourcesForPart } from "@/lib/resources";
import { getCourseMaterial } from "@/lib/resources-data";
import { withCalendarFrom } from "@/lib/calendar";
import { calendarBackHref, calendarFrom, parseCalendarFrom } from "@/lib/calendar-return";
import { CourseCard } from "../../CourseCard";
import { partBookletSummary } from "../../booklet-summary";
import { GlassPhoto } from "@/app/_components/GlassPhoto";
import { SiteFooter } from "@/app/_components/SiteFooter";
import { ViewAsSync } from "@/app/_components/ViewAsSync";
import styles from "../../CourseCard.module.css";

// What a student who has rated nothing starts from.
const NO_RATING: OwnRating = { subject: null, parts: {}, professors: {}, best: null };

export const metadata: Metadata = { title: "Course — DelftRate" };

export default function PartPage({ params, searchParams }: PageProps<"/courses/[code]/part/[part]">) {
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
        <Part params={params} searchParams={searchParams} />
      </Suspense>
      <SiteFooter />
    </div>
  );
}

async function Part({
  params,
  searchParams,
}: {
  params: PageProps<"/courses/[code]/part/[part]">["params"];
  searchParams: PageProps<"/courses/[code]/part/[part]">["searchParams"];
}) {
  const { code: raw, part: slug } = await params;
  // "?professor=<id>" opens the card on that lecturer, as on the course page.
  // "?from=<year>-<curriculum>": where on the calendar the student came from, for "← Calendar".
  const { professor, from } = await searchParams;
  const place = parseCalendarFrom(from);
  // Signed-out visitors go to the login page first, and an account without a profile is sent to
  // finish it, as on the course page.
  const { user, profile } = await requireProfile();
  // The owner can look at the page as a student of another programme and year (display only).
  const view = await getViewAs();
  // A broken escape in the address is a course that does not exist.
  let code: string;
  try {
    code = decodeURIComponent(raw);
  } catch {
    notFound();
  }
  if (!isPartSlug(slug)) notFound();
  const found = await getCourseSheet(code);
  // Only a course whose parts are separate subjects has part pages (see partsHaveOwnPages).
  if (!found || !partsHaveOwnPages(found.course.code, found.parts)) notFound();
  const part = findPartBySlug(found.parts, slug);
  if (!part) notFound();
  const [material, own] = await Promise.all([
    getCourseMaterial(found.course.code),
    // Viewing as another student: their ratings are not the owner's to see, so start empty.
    view ? NO_RATING : getOwnRating(found.course.id, user.id),
  ]);
  // Today's date differs per request, so it is read after the request is known.
  await connection();
  const sheet = partSheet(found.sheet, part);
  // As on the course page, but counting the part's lecturers: only they can be rated here.
  const lock = ratingLock({
    userProgramme: view?.programme ?? profile.programme_id,
    courseProgramme: found.course.programme,
    courseYear: found.course.year,
    courseQuarters: found.course.quarters,
    courseFirstCohort: found.course.firstCohort,
    coursePrevious: found.course.previous,
    studentYear: view?.year ?? profile.year,
    today: amsterdamDayOf(new Date()),
    // The part has its own quarter, which decides when it opens.
    parts: [part],
    professorCount: sheet.professors.length,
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
        sheet={withStartProfessor(sheet, professor)}
        ranks={NO_PART_RANKS}
        details={partDetails(found.details, part)}
        parts={[part]}
        ownRating={ownRatingForPart(own, part)}
        // Only a course taught in parallel has votes; the card shows the chart and the vote on a part page too.
        bestTally={found.best}
        // The best lecturer vote is for the whole course, so its name may be one this part does not list.
        courseLecturers={found.sheet.professors}
        lock={lock}
        viewOnly={view !== null}
        calendarHref={calendarBackHref(found.course.programme, found.course.year, place)}
        // One list for the course, without the papers of the other parts.
        resources={
          material.resources &&
          resourcesForPart(
            material.resources,
            found.parts.filter((other) => other.name !== part.name).map((other) => other.name),
          )
        }
        booklets={partBookletSummary(found.course.code, material, partSlug(part.name))}
        part={{
          name: part.name,
          quarter: part.quarter,
          // The course's page keeps where on the calendar the student came from.
          courseHref: withCalendarFrom(
            `/courses/${encodeURIComponent(found.course.code)}`,
            place ? calendarFrom(place.year, place.curriculum) : null,
          ),
          borrowsCourseNumbers: borrowsCourseNumbers(part, found.sheet),
          sharesLecturers: sharesLecturers(found.parts, part),
        }}
      />
    </>
  );
}
