"use client";

// The course schedule calendar of the home page: pick a programme, then a year, and see
// that year's courses under the quarters they run in, each with its ratings: the overall
// difficulty as "5.4/10", and under it two circles for the subject's load and the professor.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { amsterdamDayOf, yearPosition } from "@/lib/academic-year";
import { calendarFrom } from "@/lib/calendar-return";
import { examTiles, examsHref, examWeek, EXAM_QUARTER } from "@/lib/exams";
import { PROGRAMMES, YEARS, programmeName } from "@/lib/auth/programmes";
import {
  blockRows,
  difficultyColour,
  layoutCalendar,
  LOAD_SCALE,
  parseChoice,
  partLines,
  partNumbers,
  partScoreKey,
  ratingText,
  softHyphens,
  tileHref,
  withCalendarFrom,
  type CalendarCourse,
  type CalendarPart,
  type Choice,
  type CourseNumbers,
  type PartNumbers,
  type Placed,
} from "@/lib/calendar";
import type { RateState, RateStates } from "@/lib/rating-states";
import {
  anyOldRateState,
  oldYearView,
  parseCurriculum,
  shownCurriculum,
  type Curriculum,
  type OldCurricula,
} from "@/lib/old-curriculum";
import styles from "./CourseCalendar.module.css";
import { ElectivesDialog } from "./ElectivesDialog";
import { CIRCLES, Ratings } from "./CourseRatings";
import { CurriculumSwitch, OldCurriculumGrid, OldCurriculumLegend } from "./OldCurriculum";

const QUARTERS = [1, 2, 3, 4];

// Today's Amsterdam day, known on the client only: the home page is prerendered, so a date
// read on the server would freeze. null on the server and in the first client render.
function subscribeToday(notify: () => void): () => void {
  const timer = window.setInterval(notify, 60 * 60 * 1000);
  document.addEventListener("visibilitychange", notify);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", notify);
  };
}
const todayNow = () => amsterdamDayOf(new Date());
const todayOnServer = () => null;

// The grid column of a quarter. With the exam block the grid has a narrow column of its own after
// EXAM_QUARTER, so the later quarters sit one further.
function quarterColumn(quarter: number, exams: boolean): number {
  return exams && quarter > EXAM_QUARTER ? quarter + 1 : quarter;
}

// CSS grid lines count from 1; `offset` skips rows above the blocks (the quarter names). A block
// that runs from quarter 2 into 3 covers the exam column too.
function cell(placed: Placed<unknown>, exams: boolean, offset = 0): CSSProperties {
  const first = quarterColumn(placed.column + 1, exams);
  const last = quarterColumn(placed.column + placed.span, exams);
  return {
    gridColumn: `${first} / span ${last - first + 1}`,
    gridRow: `${placed.row + 1 + offset} / span ${placed.height}`,
  };
}

function quarterLabel(quarters: number[]): string {
  const first = Math.min(...quarters);
  const last = Math.max(...quarters);
  return first === last ? `Quarter ${first}` : `Quarters ${first} to ${last}`;
}

const NOT_RATED: CourseNumbers = { score: null, load: null, teach: null };

// The curriculum an address asks for, or null when it names none.
function curriculumOf(address: string): Curriculum | null {
  return parseCurriculum(new URLSearchParams(address).get("curriculum"));
}

// The choice an address names. An address that names no programme leaves it to what the
// server sent: nothing, or the programme and year of the user's own profile.
function choiceOf(address: string, sent: Choice): Choice {
  const params = new URLSearchParams(address);
  const named = parseChoice({ programme: params.get("programme"), year: params.get("year") });
  return named.programme ? named : sent;
}

export function CourseCalendar({
  courses,
  scores,
  rateStates,
  canStart,
  oldCurricula,
  initial,
  signedIn,
}: {
  // null when the courses could not be loaded.
  courses: CalendarCourse[] | null;
  // The numbers of each rated course, by course code. null when they could not be loaded:
  // the calendar then shows the courses without circles.
  scores: Record<string, CourseNumbers> | null;
  // Which tiles the signed-in student may rate now ("open") or has rated ("done"), by course
  // code or partScoreKey. null for a visitor who is not signed in, or when they could not be read.
  rateStates: RateStates | null;
  // Whether "Start rating" shows. Worked out on the server from the rows the route reads
  // (lib/start-rating-data.ts), so the button never leads back home: the calendar does not
  // know the student's cohort, which decides what an elective is for them.
  canStart: boolean;
  // The old curriculum of each programme that has one, by programme id.
  oldCurricula: OldCurricula;
  initial: Choice;
  signedIn: boolean;
}) {
  // What is shown is what the address names, from the start and whenever the address
  // changes. The pills write their choice to the address themselves (see choose); the rest
  // is for an address that changes some other way, such as a click on the name in the bar,
  // which leads to "/", and for a page that comes back with an older answer of the server.
  const address = useSearchParams().toString();
  const [choice, setChoice] = useState<Choice>(() => choiceOf(address, initial));
  // The curriculum the address asks for; null leaves it to the default of the year.
  const [requested, setRequested] = useState<Curriculum | null>(() => curriculumOf(address));
  const [seen, setSeen] = useState({ address, initial });
  if (seen.address !== address || seen.initial !== initial) {
    setSeen({ address, initial });
    setChoice(choiceOf(address, initial));
    setRequested(curriculumOf(address));
  }

  // A new programme or year drops the curriculum, so that choice opens with its default.
  function choose(next: Choice) {
    setChoice(next);
    setRequested(null);
    writeAddress(next, null);
  }

  function chooseCurriculum(next: Curriculum) {
    setRequested(next);
    writeAddress(choice, next);
  }

  function writeAddress(next: Choice, curriculum: Curriculum | null) {
    // Keep the choice in the address, so the page can be reloaded or shared. This does not
    // load anything: every course is already here.
    const params = new URLSearchParams();
    if (next.programme) params.set("programme", next.programme);
    if (next.programme && next.year) params.set("year", String(next.year));
    if (next.programme && next.year && curriculum) params.set("curriculum", curriculum);
    const query = params.toString();
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }

  const old = choice.programme ? oldCurricula[choice.programme] : undefined;
  const curriculum = shownCurriculum(old, choice.year, requested);
  // Carried by every course link, so the course page's "← Calendar" leads back to this year and curriculum.
  const from = calendarFrom(choice.year, curriculum);
  // The button carries it too, so "← Calendar" on the course it leads to comes back here.
  const startHref = withCalendarFrom("/start-rating", from);
  const oldView = useMemo(() => {
    if (curriculum !== "old" || !old || !courses || !choice.programme || !choice.year) return null;
    return oldYearView(old, courses, choice.programme, choice.year);
  }, [curriculum, old, courses, choice]);

  const layout = useMemo(() => {
    if (oldView || !courses || !choice.programme || !choice.year) return null;
    return layoutCalendar(
      courses.filter((c) => c.programme === choice.programme && c.year === choice.year),
    );
  }, [oldView, courses, choice]);

  // The exam block stands where the shown year has something examined after EXAM_QUARTER.
  const exams = useMemo(
    () =>
      layout !== null &&
      layout.rows > 0 &&
      examTiles((courses ?? []).filter((c) => c.programme === choice.programme && c.year === choice.year)).length > 0,
    [layout, courses, choice],
  );

  const today = useSyncExternalStore(subscribeToday, todayNow, todayOnServer);
  const now = today ? yearPosition(today) : null;

  const electives = layout?.electives ?? [];
  // Distinct courses: a course with parts is several tiles but one course.
  const listed = oldView
    ? oldView.courseCount
    : (layout
      ? new Set(layout.blocks.flatMap((block) => block.item.tiles.map((t) => t.item.course.code))).size
      : 0) + electives.length;
  // Something to draw: quarter blocks, or only an Electives tile.
  const filled = oldView
    ? oldView.layout.rows > 0 || oldView.layout.electives.length > 0
    : layout !== null && (layout.rows > 0 || electives.length > 0);

  // The pop-up of the electives. It closes when the choice changes: the list is another one.
  const [electivesOpen, setElectivesOpen] = useState(false);
  const [shownFor, setShownFor] = useState(`${choice.programme}-${choice.year}`);
  if (shownFor !== `${choice.programme}-${choice.year}`) {
    setShownFor(`${choice.programme}-${choice.year}`);
    setElectivesOpen(false);
  }
  const tile = useRef<HTMLButtonElement>(null);

  // A part shows its course's numbers until it has its own (see partNumbers).
  const numbersOf = (code: string, part: CalendarPart | null = null): PartNumbers | null => {
    if (!scores) return null;
    if (!part) return { ...(scores[code] ?? NOT_RATED), borrowed: false };
    return partNumbers(scores[code], scores[partScoreKey(code, part.name)]);
  };

  const rateOf = (code: string, part: CalendarPart | null = null): RateState | undefined =>
    rateStates?.[part ? partScoreKey(code, part.name) : code];
  const anyRate = oldView
    ? anyOldRateState(oldView, rateStates)
    : (layout?.blocks.some((block) =>
        block.item.tiles.some((t) => rateOf(t.item.course.code, t.item.part) !== undefined),
      ) ?? false);

  return (
    <section className={styles.calendar} aria-label="Course schedule">
      <div className={styles.steps}>
        <div className={styles.step}>
          <span className="mono" id="calendar-programme">
            1 · Programme
          </span>
          <div className={styles.pills} role="group" aria-labelledby="calendar-programme">
            {PROGRAMMES.map((programme) => (
              <button
                key={programme.id}
                type="button"
                className={styles.pill}
                aria-pressed={choice.programme === programme.id}
                onClick={() => choose({ programme: programme.id, year: choice.year })}
              >
                {programme.name}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.step} data-waiting={choice.programme ? undefined : ""}>
          <span className="mono" id="calendar-year">
            2 · Year
          </span>
          <div className={styles.pills} role="group" aria-labelledby="calendar-year">
            {YEARS.map((year) => (
              <button
                key={year}
                type="button"
                className={styles.pill}
                aria-pressed={choice.programme !== null && choice.year === year}
                disabled={!choice.programme}
                onClick={() => choose({ programme: choice.programme, year })}
              >
                Bachelor {year}
              </button>
            ))}
          </div>
        </div>
        {curriculum !== null && <CurriculumSwitch value={curriculum} onChange={chooseCurriculum} />}
        {/* Whoever has something open to rate gets the button, whichever programme or year
            is shown: it depends on the student, not on what is on screen. */}
        {signedIn && canStart && (
          // A plain link, not next/link: the address is a route handler that answers with a
          // redirect, so it must be a normal page load and must never be prefetched.
          <a href={startHref} className={styles.startRating}>
            Start rating
          </a>
        )}
      </div>

      {/* Only this short line is read out when the choice changes. With the grid inside it, a
          screen reader would read every course of the year after each press of a pill. */}
      <div aria-live="polite">
        {courses === null ? (
          <p className={styles.message}>
            Course data is not available right now. Try again in a moment.
          </p>
        ) : !choice.programme ? (
          <p className={styles.message}>Pick your programme to see its courses.</p>
        ) : !choice.year ? (
          <p className={styles.message}>
            Now pick a year of {programmeName(choice.programme)}.
          </p>
        ) : filled ? (
          <p className={styles.announce}>
            {listed} {listed === 1 ? "course" : "courses"} in year {choice.year} of{" "}
            {programmeName(choice.programme)}
            {curriculum ? `, ${curriculum} curriculum` : ""}.
          </p>
        ) : (
          <p className={styles.message}>
            No courses are listed for year {choice.year} of {programmeName(choice.programme)} yet.
          </p>
        )}
      </div>

      {/* What the numbers of a course are. */}
      {filled && now && (
        <p className={styles.announce}>Today falls in quarter {now.quarter}.</p>
      )}

      {filled && (scores ? (
        <p className={styles.legend}>
          <span className={styles.legendItem}>
            Difficulty (the number and the glow), from the easiest
            <span
              className={styles.scale}
              style={{ background: `linear-gradient(to right, ${LOAD_SCALE.join(", ")})` }}
              aria-hidden="true"
            />
            to the hardest (10)
          </span>
          {CIRCLES.filter(({ kind }) => kind !== "score").map(({ kind, name }) => (
            <span key={kind} className={styles.legendItem}>
              <span className={styles.swatch} data-kind={kind} aria-hidden="true" />
              {name}
            </span>
          ))}
          <span>
            Blue: a light subject, a strong professor. A question mark: too few votes so far. Faded, or ~ before the difficulty: an early rating from
            fewer than 5 votes. A dash: no
            professor listed.
          </span>
        </p>
      ) : (
        <p className={styles.hint}>The ratings are not available right now. Try again in a moment.</p>
      ))}

      {/* "ring", because the line above already says what a blue glow and blue circles mean. */}
      {filled && anyRate && (
        <p className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={styles.rateSwatch} data-rate="open" aria-hidden="true" />
            Green ring: ready for your rating.
          </span>
          <span className={styles.legendItem}>
            <span className={styles.rateSwatch} data-rate="done" aria-hidden="true" />
            Blue ring: rated by you.
          </span>
        </p>
      )}

      {filled && oldView && old && (
        <OldCurriculumLegend firstCohort={old.firstCohort} removed={oldView.removedCount > 0} />
      )}

      {filled && oldView && choice.programme && choice.year && (
        <OldCurriculumGrid
          key={`${choice.programme}-${choice.year}-old`}
          view={oldView}
          year={choice.year}
          now={now}
          numbersOf={(code) => numbersOf(code)}
          rateStates={rateStates}
          signedIn={signedIn}
        />
      )}

      {layout && filled && (
        // The key restarts the entrance animation when the choice changes.
        <div className={styles.scroll} key={`${choice.programme}-${choice.year}`}>
          <div
            className={styles.grid}
            data-exams={exams ? "" : undefined}
            style={{
              "--split": layout.columnsPerQuarter,
              // The quarter names, the quarter rows, then the row of the Electives tile.
              gridTemplateRows: `auto${layout.rows > 0 ? ` repeat(${layout.rows}, minmax(84px, auto))` : ""}${electives.length > 0 ? " auto" : ""}`,
            } as CSSProperties}
          >
            {QUARTERS.map((quarter) => (
              <div
                key={quarter}
                className={styles.lane}
                style={{ gridColumn: quarterColumn(quarter, exams), gridRow: `1 / span ${layout.rows + 1}` }}
              />
            ))}
            {/* The names sit in a row of their own: a lane spans every row, so it cannot
                give the first row its height. */}
            {QUARTERS.map((quarter) => (
              <span
                key={quarter}
                className={`mono ${styles.quarter}`}
                style={{ gridColumn: quarterColumn(quarter, exams), gridRow: 1 }}
              >
                Q{quarter}
              </span>
            ))}
            {exams && choice.programme && choice.year && (
              // No prefetch: the page needs an account (see CourseLink).
              <Link
                href={examsHref(choice.programme, choice.year, signedIn)}
                prefetch={false}
                className={styles.exams}
                style={{ gridColumn: EXAM_QUARTER + 1, gridRow: `1 / span ${layout.rows + 1}` }}
                aria-label={`Prepare for the exams of quarter ${EXAM_QUARTER}, ${examWeek()}`}
              >
                <span className={styles.examsSign}>Prepare</span>
                <span className={styles.examsName}>Exams</span>
              </Link>
            )}
            {now && (
              // The "now" line sits in the grid cell of today's quarter, so it is exact
              // whatever the gaps: `left` is a share of that column's own width.
              <div
                className={styles.nowColumn}
                style={{ gridColumn: quarterColumn(now.quarter, exams), gridRow: `1 / span ${layout.rows + 1}` }}
                aria-hidden="true"
              >
                <span
                  className={styles.now}
                  data-late={now.fraction > 0.8 ? "" : undefined}
                  style={{ left: `${now.fraction * 100}%` }}
                >
                  <span className={`mono ${styles.nowLabel}`}>Now</span>
                </span>
              </div>
            )}
            {layout.blocks.map((block, index) => {
              const { item } = block;
              const style = { ...cell(block, exams, 1), "--i": index } as CSSProperties;
              if (!item.isModule) {
                const { course } = item.tiles[0].item;
                return (
                  <CourseLink
                    key={item.code}
                    course={course}
                    part={null}
                    numbers={numbersOf(course.code)}
                    rateState={rateOf(course.code)}
                    signedIn={signedIn}
                    from={from}
                    className={`${styles.block} ${styles.course}`}
                    style={style}
                  />
                );
              }
              const lines = partLines(item);
              const rows = blockRows(item, lines);
              return (
                <div key={item.code} className={`${styles.block} ${styles.module}`} style={style}>
                  <span className={styles.moduleCode}>{item.code}</span>
                  <div
                    className={styles.parts}
                    style={{
                      gridTemplateColumns: `repeat(${block.span * item.columnsPerQuarter}, minmax(0, 1fr))`,
                      gridTemplateRows: rows.template,
                    }}
                  >
                    {item.tiles.map((tile, i) => (
                      <CourseLink
                        key={tile.item.part ? partScoreKey(tile.item.course.code, tile.item.part.name) : tile.item.course.code}
                        course={tile.item.course}
                        part={tile.item.part}
                        numbers={numbersOf(tile.item.course.code, tile.item.part)}
                        rateState={rateOf(tile.item.course.code, tile.item.part)}
                        signedIn={signedIn}
                        from={from}
                        className={`${styles.course} ${styles.part}`}
                        narrow={tile.span < item.columnsPerQuarter}
                        style={{
                          gridColumn: `${tile.column + 1} / span ${tile.span}`,
                          gridRow: rows.tiles[i],
                        }}
                      />
                    ))}
                    {lines.map((line, i) => (
                      <span
                        key={`line:${line.code}`}
                        className={styles.courseLine}
                        aria-hidden="true"
                        style={{ gridColumn: `${line.column + 1} / span ${line.span}`, gridRow: rows.lines[i] }}
                      >
                        <span className={styles.courseLineName}>{line.name}</span>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
            {electives.length > 0 && (
              <button
                ref={tile}
                type="button"
                className={styles.electives}
                style={{ gridColumn: "1 / -1", gridRow: layout.rows + 2 }}
                aria-haspopup="dialog"
                onClick={() => setElectivesOpen(true)}
              >
                <span className={styles.electivesTitle}>Electives</span>
                <span className={`mono ${styles.electivesCount}`}>
                  {electives.length} {electives.length === 1 ? "course" : "courses"}
                </span>
                <span className={styles.electivesHint}>Choose and rate</span>
              </button>
            )}
          </div>
        </div>
      )}

      {electives.length > 0 && choice.year && (
        <ElectivesDialog
          open={electivesOpen}
          onClose={() => {
            setElectivesOpen(false);
            tile.current?.focus();
          }}
          title={`Electives · Year ${choice.year}`}
          courses={electives}
          numbersOf={numbersOf}
          signedIn={signedIn}
          from={from}
        />
      )}

      {filled && !signedIn && (
        <p className={styles.hint}>Opening a course asks you to log in first.</p>
      )}
    </section>
  );
}

function CourseLink({
  course,
  part,
  numbers,
  rateState,
  signedIn,
  from,
  className,
  style,
  narrow = false,
}: {
  course: CalendarCourse;
  // The part of the course this tile stands for, or null for the whole course.
  part: CalendarPart | null;
  // null when the ratings could not be loaded: the course is shown without circles.
  numbers: PartNumbers | null;
  // Green ring: the student may rate it now. Blue ring: they have rated it.
  rateState?: RateState;
  signedIn: boolean;
  // Where on the calendar the student is, so the course page can lead back there (lib/calendar-return.ts).
  from: string | null;
  className: string;
  style: CSSProperties;
  // A part that shares its quarter with others: a tile narrower than a quarter.
  narrow?: boolean;
}) {
  // A rated course glows in the colour of its difficulty number. The glow is only for the eye.
  // A score that is not a finite number (a bad row) gets no glow instead of breaking the page.
  const score = numbers?.score ?? null;
  const glow = score !== null && Number.isFinite(score) ? score : null;
  return (
    // No prefetch: the course sheet needs an account, and for a signed-out visitor every
    // prefetch would only be answered with the login page.
    <Link
      href={tileHref(course, part, signedIn, from)}
      prefetch={false}
      className={className}
      style={glow === null ? style : ({ ...style, "--glow": difficultyColour(glow) } as CSSProperties)}
      data-glow={glow === null ? undefined : ""}
      data-rate={rateState}
      data-narrow={narrow ? "" : undefined}
      aria-label={
        (part
          ? `${course.code} ${course.name}, part ${part.name}, quarter ${part.quarter}`
          : `${course.code} ${course.name}, ${quarterLabel(course.quarters).toLowerCase()}`) +
        (numbers ? `, ${ratingText(numbers)}` : "") +
        (rateState === "open" ? ", you can rate it now" : rateState === "done" ? ", you have rated it" : "")
      }
    >
      <span className={styles.text}>
        <span className={styles.code}>{course.code}</span>
        {/* Soft hyphens only in what the eye sees: the aria-label above keeps the plain name. */}
        <span className={styles.name}>{narrow ? softHyphens(part ? part.name : course.name) : part ? part.name : course.name}</span>
      </span>
      {numbers && <Ratings numbers={numbers} />}
    </Link>
  );
}
