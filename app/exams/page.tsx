// The page behind the red exam block of the calendar: the subjects of one programme and year that are
// examined after quarter 2, the hardest exam first, each leading to its preparation page.
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { GlassPhoto } from "@/app/_components/GlassPhoto";
import { SiteFooter } from "@/app/_components/SiteFooter";
import { programmeName } from "@/lib/auth/programmes";
import { requireProfile } from "@/lib/auth/session";
import { getViewAs } from "@/lib/auth/view-as";
import { parseChoice } from "@/lib/calendar";
import { calendarBackHref } from "@/lib/calendar-return";
import { getCourseList } from "@/lib/course-list-data";
import { getCourseSheet } from "@/lib/course-sheet-data";
import { getCalendarCourses } from "@/lib/courses";
import { EXAM_QUARTER, examLevel, examTiles, examWeek, examsHref, rankExams, type ExamRow } from "@/lib/exams";
import { partSlug } from "@/lib/part-pages";
import { practiceFor } from "@/lib/practice";
import { ExamList } from "./ExamList";
import styles from "./Exams.module.css";

export const metadata: Metadata = { title: "Exams — DelftRate" };

export default function ExamsPage({ searchParams }: PageProps<"/exams">) {
  return (
    <div className={styles.shell}>
      <GlassPhoto />
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <Exams searchParams={searchParams} />
      </Suspense>
      <SiteFooter />
    </div>
  );
}

async function Exams({ searchParams }: { searchParams: PageProps<"/exams">["searchParams"] }) {
  const choice = parseChoice(await searchParams);
  const { profile } = await requireProfile();
  const { programme, year } = choice;
  // Without a programme and year in the address: the student's own (or the one the owner views as).
  if (!programme || !year) {
    const student = (await getViewAs()) ?? { programme: profile.programme_id, year: profile.year };
    const own = parseChoice(student);
    redirect(own.programme && own.year ? examsHref(own.programme, own.year, true) : "/");
  }

  let rows: ExamRow[] | null = null;
  try {
    rows = await readRows(programme, year);
  } catch (error) {
    console.error("Exams: the subjects could not be read.", error);
  }

  return (
    <main className={styles.card}>
      <Link href={calendarBackHref(programme, year, null)} className={styles.back}>
        ← Calendar
      </Link>
      <h1 className={styles.title}>Q{EXAM_QUARTER} exams</h1>
      <p className={styles.when}>
        {examWeek()} · {programmeName(programme)}, year {year}
      </p>
      {rows === null ? (
        <p className={styles.message}>The exams are not available right now. Try again in a moment.</p>
      ) : rows.length === 0 ? (
        <p className={styles.message}>No subjects end in quarter {EXAM_QUARTER} this year.</p>
      ) : (
        <ExamList rows={rows} />
      )}
    </main>
  );
}

async function readRows(programme: string, year: number): Promise<ExamRow[]> {
  const [courses, list] = await Promise.all([getCalendarCourses(), getCourseList()]);
  const tiles = examTiles(courses.filter((course) => course.programme === programme && course.year === year));
  const sheets = new Map(list.map((entry) => [entry.code, entry.sheet]));
  // The list has whole courses only. The votes of a part come from its course's own sheet; without
  // them the part shows the number of the whole course.
  const codes = [...new Set(tiles.filter((tile) => tile.part).map((tile) => tile.course.code))];
  const parts = new Map(
    await Promise.all(
      codes.map(async (code) => {
        const sheet = await getCourseSheet(code).catch((error: unknown) => {
          console.error(`Exams: the parts of ${code} could not be read.`, error);
          return null;
        });
        return [code, sheet?.parts ?? []] as const;
      }),
    ),
  );
  return rankExams(
    tiles.map(({ course, part }) => {
      const own = part ? (parts.get(course.code)?.find((found) => found.name === part.name) ?? { averages: null, early: null }) : null;
      return {
        code: course.code,
        name: part ? part.name : course.name,
        elective: course.elective === true,
        level: examLevel(sheets.get(course.code)?.subject ?? null, own),
        prepare: part ? (practiceFor(course.code, partSlug(part.name))?.href ?? null) : null,
      };
    }),
  );
}
