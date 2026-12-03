// The page of a course whose parts are separate subjects (AE1110-I, Calculus I): no rating of its own, only a
// link to the page of each part, the best lecturer chart when the course has one, then the study material.
// Nothing here has state.
import Link from "next/link";
import { programmeName } from "@/lib/auth/programmes";
import { loadColour, withCalendarFrom } from "@/lib/calendar";
import { calendarBackHref } from "@/lib/calendar-return";
import type { CoursePart } from "@/lib/course-parts";
import { load as loadOf } from "@/lib/score";
import type { CourseDetails } from "@/lib/course-sheet-data";
import { partPagePath } from "@/lib/part-pages";
import type { CourseResources } from "@/lib/resources";
import { oneDecimal, quartersText } from "../course-card-text";
import type { BestLecturerTally } from "@/lib/best-lecturer";
import { BestLecturer } from "./BestLecturer";
import { Resources, type BookletSummary } from "./Resources";
import cardStyles from "./CourseCard.module.css";
import styles from "./PartIndex.module.css";

export function PartIndex({
  course,
  parts,
  resources,
  booklets,
  best = null,
  mine = null,
  lecturers,
  sharedLecturers = false,
  calendarHref,
  from = null,
}: {
  course: CourseDetails;
  parts: CoursePart[];
  resources: CourseResources | null;
  booklets: BookletSummary;
  // The votes for the best lecturer; only a course taught in parallel has them.
  best?: BestLecturerTally | null;
  // The lecturer this student chose as the best one, to mark in the chart.
  mine?: string | null;
  // The lecturers of the course, to name the one the student chose.
  lecturers?: { id: string; name: string }[];
  // Whether every part lists the same lecturers: their ratings are then one, given on any part's page.
  sharedLecturers?: boolean;
  // Where "← Calendar" leads: the calendar the student opened the page from (lib/calendar-return.ts).
  // Defaults to the course's own programme and year.
  calendarHref?: string;
  // That place as the validated `from` value, carried on to the part pages.
  from?: string | null;
}) {
  return (
    <main className={cardStyles.card}>
      <header className={cardStyles.head}>
        <Link
          href={calendarHref ?? calendarBackHref(course.programme, course.year, null)}
          className={`${cardStyles.back} ${cardStyles.body2}`}
        >
          ← Calendar
        </Link>
        <p className={`${cardStyles.meta} ${cardStyles.caption}`}>
          {course.code} · {programmeName(course.programme)} · Year {course.year}
          {course.quarters.length > 0 && ` · ${quartersText(course.quarters)}`}
        </p>
        <h1 className={`${cardStyles.title} ${cardStyles.heading1}`}>{course.name}</h1>
        <p className={`${styles.lead} ${cardStyles.body2}`}>Each part of this course is rated on its own page.</p>
        {sharedLecturers && (
          <p className={`${styles.lead} ${cardStyles.body2}`}>
            Lecturers are rated once for the whole course, from {parts.length === 2 ? "either" : "any"} part&apos;s page.
          </p>
        )}
      </header>

      <section className={cardStyles.block} aria-labelledby="parts-title">
        <div className={cardStyles.blockHead}>
          <h2 className={`${cardStyles.mono} ${cardStyles.caption} ${cardStyles.label}`} id="parts-title">
            The parts
          </h2>
        </div>
        <div className={styles.list}>
          {parts.map((part) => (
            <Link key={part.id} href={withCalendarFrom(partPagePath(course.code, part.name), from)} className={styles.part}>
              <span>
                <span className={`${styles.name} ${cardStyles.body2}`}>
                  {part.name}
                </span>
                <span className={`${styles.meta} ${cardStyles.caption}`}>
                  Q{part.quarter}
                  {part.lecturers.length > 0 && !part.everyLecturer && ` · ${part.lecturers.map((l) => l.name).join(", ")}`}
                </span>
              </span>
              {part.load !== null || part.early !== null ? (
                <b
                  className={`${styles.load} ${cardStyles.mono} ${cardStyles.title1}`}
                  style={{ color: loadColour((part.load ?? (part.early ? loadOf(part.early) : 0))) }}
                >
                  <small className={cardStyles.caption}>{part.load === null ? "Early load" : "Load"}</small>
                  {oneDecimal(part.load ?? (part.early ? loadOf(part.early) : null))}
                </b>
              ) : (
                <span className={`${styles.waiting} ${cardStyles.caption}`}>Not enough votes yet</span>
              )}
            </Link>
          ))}
        </div>
      </section>

      {best && <BestLecturer tally={best} mine={mine} lecturers={lecturers} />}

      <Resources code={course.code} resources={resources} booklets={booklets} />
    </main>
  );
}
