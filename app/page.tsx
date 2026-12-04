import { io } from "next/cache";
import { Suspense } from "react";
import { getCurrentUser, getProfile } from "@/lib/auth/session";
import { formatViewAs, getViewAs, type ViewAs } from "@/lib/auth/view-as";
import { amsterdamDayOf } from "@/lib/academic-year";
import { parseChoice, type CalendarCourse } from "@/lib/calendar";
import { getCalendarScores, RATINGS_WAIT_MS, within, type CalendarScores } from "@/lib/calendar-scores";
import { getCalendarCourses } from "@/lib/courses";
import { getOldCurricula } from "@/lib/old-curriculum-data";
import { NO_RATER_ID } from "@/lib/rating-states-data";
import type { RateStates } from "@/lib/rating-states";
import { getHomeRateStates } from "@/lib/start-rating-data";
import { BackgroundVideo } from "./_components/BackgroundVideo";
import { CourseCalendar } from "./_components/CourseCalendar";
import calendarStyles from "./_components/CourseCalendar.module.css";
import { SiteFooter } from "./_components/SiteFooter";
import { TopBar } from "./_components/TopBar";
import { ViewAsSync } from "./_components/ViewAsSync";
import styles from "./page.module.css";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <>
      <BackgroundVideo />
      <div className={styles.page}>
        <TopBar />
        <main className={styles.main}>
          <h1 className={styles.sr}>DelftRate course calendar</h1>
          {/* Reads the address and the session, so it is rendered per request. */}
          <Suspense fallback={<CalendarSkeleton />}>
            <Calendar searchParams={searchParams} />
          </Suspense>
        </main>
        <SiteFooter />
      </div>
    </>
  );
}

function CalendarSkeleton() {
  return (
    <div className={calendarStyles.skeleton} aria-hidden="true">
      <div className={calendarStyles.skeletonPills} />
      <div className={calendarStyles.skeletonGrid} />
    </div>
  );
}

async function Calendar({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  // Wait for the request first: everything below runs when a visitor asks for the page, not
  // while the site is built, so the build never needs the database.
  // io() makes that hold for a page rendered ahead of a visit as well. Such a render is
  // given up half-way, and without this the session read below would be given up inside the
  // try, which would log a session failure that never happened.
  await io();
  let choice = parseChoice(await searchParams);

  // The course list is public and cached. Start it now so it loads while the session is
  // read; a failure is handled here, and the calendar then says the data is not available.
  const loading: Promise<CalendarCourse[] | null> = getCalendarCourses().catch((error) => {
    console.error("Home page: the courses could not be loaded.", error);
    return null;
  });
  // The ratings next to each course, public and cached like the list. Without them the
  // calendar still shows the courses, so it waits for them only so long.
  const scores: Promise<CalendarScores | null> = within(getCalendarScores(), RATINGS_WAIT_MS).catch(
    (error) => {
      console.error("Home page: the ratings could not be loaded.", error);
      return null;
    },
  );

  let signedIn = false;
  // Which tiles this student may rate now or has rated, and whether "Start rating" has
  // somewhere to go. Personal, so read here per request and never cached; the calendar waits
  // for it only so long, like the ratings.
  let states: Promise<{ states: RateStates; canStart: boolean } | null> = Promise.resolve(null);
  let view: ViewAs | null = null;
  try {
    const user = await getCurrentUser();
    signedIn = user !== null;
    const profile = user ? await getProfile() : null;
    // "View as" (the owner only): the calendar is shown for the chosen programme and year
    // instead of the user's own.
    view = user ? await getViewAs() : null;
    const student = view ?? (profile ? { programme: profile.programme_id, year: profile.year } : null);
    // An address that names no programme leaves the choice to that student.
    if (student && !choice.programme) {
      choice = parseChoice({ programme: student.programme, year: student.year });
    }
    if (user && student) {
      states = within(
        // Under "View as" no rating counts as given, as on the course pages: the id of nobody.
        getHomeRateStates(view ? NO_RATER_ID : user.id, student, amsterdamDayOf(new Date())),
        RATINGS_WAIT_MS,
      ).catch((error) => {
        console.error("Home page: your rating states could not be read.", error);
        return null;
      });
    }
  } catch (error) {
    // The calendar works without knowing who is looking at it.
    console.error("Home page: the session or profile could not be read.", error);
  }

  const rating = await states;
  return (
    <>
      <ViewAsSync view={view ? formatViewAs(view) : ""} />
      <CourseCalendar
        courses={await loading}
        scores={await scores}
        rateStates={rating?.states ?? null}
        canStart={rating?.canStart ?? false}
        oldCurricula={getOldCurricula()}
        initial={choice}
        signedIn={signedIn}
      />
    </>
  );
}
