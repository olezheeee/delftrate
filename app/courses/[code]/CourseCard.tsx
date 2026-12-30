"use client";

// The card of one course: the combined score that counts up with the Rate button beside it, the
// rank tiles, the professor switcher, the subject and professor bars (a bar with votes opens a
// chart under it), the study plan and Resources. The rating game (a face slider per criterion and a progress
// strip) lives in a dialog that the Rate button opens (RatingDialog.tsx), with fireworks when the
// rating is posted. Posting sends one complete rating per chosen lecturer (submitRating in
// actions.ts); the page then renders again, so the saved values come back as `ownRating`.
//
// A course graded from separate exams ("parts") has a section "The parts" after the subject, with the averages
// of each part, and its rating dialog asks which parts the student took (PartColumns.tsx) instead of rating
// the subject once. A course without parts looks and rates as before.
//
// A part page (AE1110-I, whose parts are separate subjects) passes `part`: the card then shows that one
// part as if it were a course of its own, with the part's name as the title, a link back to the course,
// no "The parts" section and a dialog that rates the one part with the three subject sliders (no part
// choice, because there is only one). The page passes the part's own sheet, one part in `parts` and an
// own rating without a course-level subject. With `part` null nothing here changes.
// A part page of a course taught in parallel (Calculus I) keeps the best-lecturer mode, offering the part's lecturers.
//
// A course with parts opens part by part: a part can be rated from the day after the exam week of its own
// quarter. The page passes `closedParts` (part id to the day it opens) for the parts that are not open yet.
// The card then shows those parts disabled and builds the rating dialog from the open parts only: the part
// choice, the progress, the post, and the lecturers who teach at least one open part (`dialogLecturers` in lib/course-parts.ts).
// The card itself (the professor picker, "The parts", the best-lecturer chart) still shows everything.
// With `closedParts` empty, which is the default, nothing here changes.
//
// A course taught in parallel (`course.taughtInParallel`: many lecturers teach the same material at the
// same time, as in Calculus I and II) asks in its dialog first for the best lecturer the student has been
// to (one choice, rated with the three sliders) and then, optionally, for further lecturers
// (ParallelLecturerColumns.tsx). The best choice is posted as a vote, and the page shows the votes as the
// "Best lecturer" chart (BestLecturer.tsx) after the parts. The mode also works on the part page of such a course:
// the best lecturer is for the whole course, so it is the same vote from either part's page. A course not taught
// in parallel (AE1110-I) rates exactly as before.
//
// After the professor block comes "Resources" (Resources.tsx): the study material and the two
// booklets of the course.
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  useId,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { difficultyColour, loadColour, teachColour } from "@/lib/calendar";
import { programmeName } from "@/lib/auth/programmes";
import { calendarBackHref } from "@/lib/calendar-return";
import { studyPlan, type CourseRanks, type Rank } from "@/lib/course-insights";
import type { BestLecturerTally } from "@/lib/best-lecturer";
import type { CourseDetails } from "@/lib/course-sheet-data";
import { dialogLecturers, type CoursePart } from "@/lib/course-parts";
import { PROFESSOR_CRITERIA, SUBJECT_CRITERIA, type CourseSheet } from "@/lib/course-sheet";
import {
  MAX_LECTURERS,
  MAX_PARTS,
  postResultMessage,
  ratingLockMessage,
  type OwnRating,
  type PostResult,
  type RatingLock,
} from "@/lib/rating";
import {
  choiceSignature,
  currentBest,
  lecturerKey,
  parallelChoice,
  partKey,
  ratingProgress,
  switchBest,
} from "@/lib/rating-choice";
import type { CourseResources } from "@/lib/resources";
import { dialogStart, followSavedRating, savedRatingSignature } from "@/lib/saved-rating-sync";
import { VERDICT_LABELS, type Verdict } from "@/lib/score";
import {
  SUBJECT_BLOCK,
  detailsFor,
  scaleColour,
  scaleFor,
  type CourseVoteDetails,
} from "@/lib/vote-details";
import { courseNote } from "@/lib/course-notes";
import {
  EARLY_SCORE_LABEL,
  RANKED_FROM_NOTE,
  earlyCaption,
  earlyScoreSpeech,
  earlyScoreVotes,
  quartersText,
} from "../course-card-text";
import { submitRating } from "./actions";
import { ANONYMOUS_NOTE, hasSavedRating, rateButtonText, savedStatusText, submitButtonText } from "./rate-button";
import { Fireworks } from "./Fireworks";
import { BestLecturer } from "./BestLecturer";
import { LecturerColumns } from "./LecturerColumns";
import { ParallelLecturerColumns } from "./ParallelLecturerColumns";
import { PartColumns } from "./PartColumns";
import { FaceSlider } from "./sliders/FaceSlider";
import { TileRow } from "./sliders/TileRow";
import { CriterionChart } from "./CriterionChart";
import { RatingDialog } from "./RatingDialog";
import { ExamScanner } from "./ExamScanner";
import { showsExamScanner } from "./exam-scanner";
import styles from "./CourseCard.module.css";
import { Resources, type BookletSummary } from "./Resources";

// The one part a part page shows (a course whose parts are separate subjects, such as AE1110-I).
export type PartFocus = {
  name: string;
  quarter: number;
  // The course's own page, which lists its parts.
  courseHref: string;
  // The part has no numbers of its own yet while the course has: its calendar tile shows the course's.
  borrowsCourseNumbers: boolean;
  // Another part lists a lecturer of this part, so the lecturer ratings are given once for the whole course.
  sharesLecturers: boolean;
};

const MIN_VOTES_NOTE = "Not enough votes yet";
const COUNT_MS = 900;

// The colour of the dot next to each verdict.
const VERDICT_COLOURS: Record<Verdict, string> = {
  "hard-well-taught": "#7fd0f7",
  "brace-yourself": "#ff9d8a",
  "smooth-ride": "#8fe0b0",
  "manageable-solo": "#f2b46a",
};

function one(value: number): string {
  return value.toFixed(1);
}

// cubic-bezier(0.22, 1, 0.36, 1), the curve of the whole card, solved for progress t.
function easeOut(t: number): number {
  const [x1, y1, x2, y2] = [0.22, 1, 0.36, 1];
  const at = (a: number, b: number, s: number) => 3 * a * (1 - s) ** 2 * s + 3 * b * (1 - s) * s ** 2 + s ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (at(x1, x2, mid) < t) lo = mid;
    else hi = mid;
  }
  return at(y1, y2, (lo + hi) / 2);
}

// Counts from the value it showed before to `target`. Under reduced motion it jumps at once.
function useCountUp(target: number | null): number {
  // Starts at the target, so the server HTML already shows the real score.
  const [value, setValue] = useState(target ?? 0);
  const shown = useRef(target ?? 0);
  useEffect(() => {
    if (target === null || target === shown.current) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = shown.current;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = reduced ? 1 : Math.min(1, (now - start) / COUNT_MS);
      // The last frame is the target itself: the sum can end a hair beside it, which would
      // round to another tenth.
      shown.current = t < 1 ? from + (target - from) * easeOut(t) : target;
      setValue(shown.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

// The big number while it counts. A component of its own, so only this number renders again on
// every frame of the count, not the whole card with its rating controls.
function CountUp({ target }: { target: number }) {
  return <>{one(useCountUp(target))}</>;
}

// True from the first moment the element is on screen, and stays true.
function useInViewOnce<T extends Element>() {
  // A callback ref in state, so the effect runs again when the element appears later.
  const [element, ref] = useState<T | null>(null);
  const [seen, setSeen] = useState(false);
  // Before the first paint of the hydrated page: a block that is already on screen is marked
  // seen right away, so it keeps its final state and never plays the grow-in. Blocks below the
  // fold wait for the observer below.
  useLayoutEffect(() => {
    if (!element || seen) return;
    const box = element.getBoundingClientRect();
    // Deliberate: the re-render must happen before paint, which an observer callback cannot do.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (box.top < window.innerHeight && box.bottom > 0) setSeen(true);
  }, [element, seen]);
  useEffect(() => {
    if (!element || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setSeen(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, seen]);
  return [ref, seen] as const;
}

type Criterion = { key: string; label: string; hint: string };

// The averages of one block as bars, or the vote count while there are too few votes. A bar with
// details is a button: it opens the chart of that criterion right under it. Only one row of the
// whole card is open, so the card keeps which one (`openRow`, as "block:criterion").
function Averages({
  block,
  criteria,
  averages: fullAverages,
  early = null,
  votes,
  details,
  openRow,
  onToggle,
}: {
  block: string;
  criteria: readonly Criterion[];
  averages: Record<string, number> | null;
  // Early averages (3 or 4 votes): bars without a chart, and a caption.
  early?: Record<string, number> | null;
  votes: number;
  details: CourseVoteDetails;
  openRow: string | null;
  onToggle: (row: string) => void;
}) {
  const [ref, seen] = useInViewOnce<HTMLDivElement>();
  const prefix = useId();
  const averages = fullAverages ?? early;
  const isEarly = fullAverages === null && early !== null;
  return (
    <div ref={ref} data-seen={seen ? "" : undefined}>
      {averages ? (
        <>
        <ul className={styles.bars}>
          {criteria.map((criterion) => {
            const average = averages[criterion.key];
            const scale = scaleFor(criterion.key);
            const tone = scaleColour(average, scale);
            // Vote details do not exist below 5 votes.
            const found = isEarly ? null : detailsFor(details, block, criterion.key);
            const row = `${block}:${criterion.key}`;
            const open = found !== null && openRow === row;
            const panelId = `${prefix}-${criterion.key}`;
            const content = (
              <>
                <span className={`${styles.name} ${styles.body2}`}>{criterion.label}</span>
                <span className={`${styles.hint} ${styles.caption}`}>{criterion.hint}</span>
                <span className={styles.barLine}>
                  <span className={styles.track} aria-hidden="true">
                    {/* --tone is the colour of the calendar scale, from which the fill builds its
                        gradient and glow. */}
                    <span className={styles.fill} style={{ "--v": average / 10, "--tone": tone } as CSSProperties} />
                  </span>
                  <b className={`${styles.mono} ${styles.body2}`}>{one(average)}</b>
                  {/* Always takes its space, so the bars of rows with and without a chart line up. */}
                  <span className={styles.chevron} data-open={open ? "" : undefined} aria-hidden="true">
                    {found && (
                      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M3 4.5 6 7.5l3-3" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                  </span>
                </span>
              </>
            );
            return (
              <li key={criterion.key}>
                {found ? (
                  <button
                    type="button"
                    className={`${styles.bar} ${styles.target} ${styles.barButton}`}
                    aria-expanded={open}
                    aria-controls={open ? panelId : undefined}
                    onClick={() => onToggle(row)}
                  >
                    {content}
                  </button>
                ) : (
                  <div className={`${styles.bar} ${styles.target}`}>{content}</div>
                )}
                {open && found && (
                  <div id={panelId} className={styles.panel}>
                    <div className={styles.panelInner}>
                      <CriterionChart label={criterion.label} scale={scale} details={found} />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {isEarly && <p className={`${styles.earlyNote} ${styles.caption}`}>{earlyCaption(votes)}</p>}
        </>
      ) : (
        <p className={`${styles.waiting} ${styles.body2}`}>
          {MIN_VOTES_NOTE} · {votes} {votes === 1 ? "vote" : "votes"} so far
        </p>
      )}
    </div>
  );
}

// One rank tile. A missing value shows a question mark while there are too few votes (also for an
// early block, which is ranked from 5 votes) and a dash when there is nothing to rank, such as no
// professor; its note says why in words.
function Tile({
  value,
  of,
  caption,
  note = MIN_VOTES_NOTE,
}: {
  value: number | null;
  of?: number;
  caption: string;
  note?: string;
}) {
  const known = value !== null;
  return (
    <li className={`${styles.tile} ${styles.target}`}>
      <span className={`${styles.tileValue} ${styles.mono} ${styles.title1}`}>
        {known ? `${of === undefined ? value : `#${value}`}${of === undefined ? "%" : ""}` : <span aria-hidden="true">{note === MIN_VOTES_NOTE || note === RANKED_FROM_NOTE ? "?" : "–"}</span>}
        {known && of !== undefined && <small className={styles.caption}> of {of}</small>}
      </span>
      <span className={`${styles.tileCaption} ${styles.caption}`}>{known ? caption : note}</span>
      {!known && <span className={styles.srOnly}>{caption}</span>}
    </li>
  );
}

function rankTile(rank: Rank | undefined, caption: string, note?: string) {
  return <Tile value={rank?.rank ?? null} of={rank?.of} caption={caption} note={note} />;
}

const NO_PROFESSOR_NOTE = "No professor listed yet";

// The professor switcher: one radio group with a highlight that slides under the choice.
function Switcher({
  professors,
  selected,
  onSelect,
}: {
  professors: { id: string; name: string }[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    professors.findIndex((p) => p.id === selected),
  );

  // Writes straight to the highlight: only its transform moves, so React need not re-render.
  useLayoutEffect(() => {
    const place = () => {
      const target = radios.current[index];
      const mark = highlight.current;
      if (!target || !mark) return;
      // Top and height too: on a phone the buttons wrap onto more lines.
      mark.style.width = `${target.offsetWidth}px`;
      mark.style.height = `${target.offsetHeight}px`;
      mark.style.transform = `translate(${target.offsetLeft}px, ${target.offsetTop}px)`;
    };
    place();
    const frame = requestAnimationFrame(() => {
      if (highlight.current) highlight.current.dataset.ready = "";
    });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (group.current) observer?.observe(group.current);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [index, professors]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // With Alt, Ctrl or Cmd the arrows are the browser's own shortcuts (back, forward).
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const last = professors.length - 1;
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = index === 0 ? last : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else return;
    event.preventDefault();
    onSelect(professors[next].id);
    radios.current[next]?.focus();
  };

  return (
    <div className={styles.switchScroll}>
      <div
        ref={group}
        className={styles.switcher}
        role="radiogroup"
        aria-label="Professor"
        onKeyDown={onKeyDown}
      >
        <span ref={highlight} className={styles.highlight} aria-hidden="true" />
        {professors.map((p, i) => (
          <button
            key={p.id}
            ref={(element) => {
              radios.current[i] = element;
            }}
            type="button"
            role="radio"
            aria-checked={p.id === selected}
            tabIndex={p.id === selected ? 0 : -1}
            className={`${styles.radio} ${styles.body2}`}
            onClick={() => onSelect(p.id)}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CourseCard({
  course,
  sheet,
  resources,
  booklets,
  ranks,
  details = {},
  parts,
  ownRating,
  lock,
  part = null,
  bestTally = null,
  courseLecturers,
  closedParts = {},
  wholeOpen = true,
  viewOnly = false,
  calendarHref,
}: {
  course: CourseDetails;
  sheet: CourseSheet;
  resources: CourseResources | null;
  booklets: BookletSummary;
  ranks: CourseRanks;
  details?: CourseVoteDetails;
  parts: CoursePart[];
  ownRating: OwnRating;
  lock: RatingLock | null;
  part?: PartFocus | null;
  // The votes for the best lecturer; only the page of a course taught in parallel passes it.
  bestTally?: BestLecturerTally | null;
  // Every lecturer of the course, to name the student's best lecturer when this page does not list them (a part
  // page: the vote is for the whole course). Defaults to the sheet's lecturers.
  courseLecturers?: { id: string; name: string }[];
  // The parts that cannot be rated yet, as part id to the day they open (null when not known). Empty: every
  // part is open, and the card is as it always was.
  closedParts?: Readonly<Record<string, string | null>>;
  // Whether the course is open as a whole (its own last quarter has finished). Until then a course with parts
  // offers only the lecturers of its open parts, even when every part is open. Defaults to true, as it was.
  wholeOpen?: boolean;
  // The owner is looking at the page as another student ("View as"): nothing may be posted from
  // this page, also not after the view has ended in another tab or run out.
  viewOnly?: boolean;
  // Where "← Calendar" leads: the calendar the student opened the page from (lib/calendar-return.ts).
  // Defaults to the course's own programme and year.
  calendarHref?: string;
}) {
  const [professorId, setProfessorId] = useState(sheet.startProfessorId);
  const [rateOpen, setRateOpen] = useState(false);
  // The one open bar of the whole card, as "block:criterion", or null.
  const [openRow, setOpenRow] = useState<string | null>(null);
  const toggleRow = (row: string) => setOpenRow((current) => (current === row ? null : row));
  // Another professor has other votes, so an open professor bar closes. The subject bars stay.
  const pickProfessor = (id: string) => {
    if (id === professorId) return;
    setProfessorId(id);
    setOpenRow((current) => (current !== null && current.startsWith(`${SUBJECT_BLOCK}:`) ? current : null));
  };
  const [burst, setBurst] = useState(0);
  // The lecturers the student says taught them; the ones they rated before start ticked. The values
  // stay in `rating` when one is unticked.
  // On a course taught in parallel it holds only the further ("own") lecturers; the best one is `best`.
  const parallel = course.taughtInParallel === true;
  const hasParts = parts.length > 0;
  // Only the open parts can be rated, and only a lecturer of an open part can be rated until the whole course
  // is open; once it is, these are the plain `parts` and `sheet.professors`.
  const openParts = parts.filter((p) => !(p.id in closedParts));
  // The page counts the same list for the lock (lib/course-parts.ts).
  const offered = dialogLecturers(sheet.professors, parts, closedParts, wholeOpen);
  const lecturerIds = offered.map((p) => p.id);
  const openPartIds = openParts.map((p) => p.id);
  // The student's saved rating is the start, so the sliders show what they gave before. On a course with
  // parts without the course-level subject, which is the mean of the parts (lib/saved-rating-sync.ts).
  const [rating, setRating] = useState<Record<string, number>>(
    () => dialogStart(ownRating, lecturerIds, openPartIds, parallel, hasParts).rating,
  );
  const [best, setBest] = useState<string | null>(
    () => dialogStart(ownRating, lecturerIds, openPartIds, parallel, hasParts).best,
  );
  const [chosen, setChosen] = useState<Set<string>>(
    () => dialogStart(ownRating, lecturerIds, openPartIds, parallel, hasParts).chosen,
  );
  // The parts the student took, for a course with parts; the ones they rated before start ticked.
  const [chosenParts, setChosenParts] = useState<Set<string>>(
    () => dialogStart(ownRating, lecturerIds, openPartIds, parallel, hasParts).chosenParts,
  );
  const [pending, startPosting] = useTransition();
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const toggleLecturer = (id: string) => {
    // While a rating is on its way, the answer must belong to what was sent.
    if (pending) return;
    setSubmittedFor(null);
    setFailure(null);
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  // The best lecturer is one choice. It leaves the further lecturers, so it is never in both. The
  // previous best stays as a further lecturer when the student has rated it, so its values are not lost.
  const pickBest = (id: string) => {
    if (pending) return;
    setSubmittedFor(null);
    setFailure(null);
    const previous = currentBest(lecturerIds, best);
    const hasValues = (lecturer: string) =>
      ownRating.professors[lecturer] !== undefined ||
      PROFESSOR_CRITERIA.some((c) => rating[lecturerKey(lecturer, c.key)] !== undefined);
    setChosen((current) => switchBest(current, previous, id, hasValues));
    setBest(id);
  };
  const togglePart = (id: string) => {
    // Like the lecturers: while a rating is on its way, the answer must belong to what was sent.
    if (pending) return;
    // A part that has not finished yet cannot be chosen.
    if (id in closedParts) return;
    setSubmittedFor(null);
    setFailure(null);
    setChosenParts((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  // The choice the rating was posted for, so the ready message never shows for another one.
  const [submittedFor, setSubmittedFor] = useState<string | null>(null);
  // A page the student left stays mounted (cacheComponents), and comes back with the saved rating the server
  // holds now. On a course whose parts have pages of their own the lecturer ratings and the best lecturer are
  // shared, so they may have been changed on another part's page: the state then starts again from the saved
  // rating, or this page would post the old values back. Followed during rendering, as React advises for
  // state that follows a prop (see followSavedRating for when the state is kept).
  const [seenRating, setSeenRating] = useState(ownRating);
  if (savedRatingSignature(seenRating, hasParts) !== savedRatingSignature(ownRating, hasParts)) {
    setSeenRating(ownRating);
    const next = followSavedRating({
      previous: seenRating,
      next: ownRating,
      current: { rating, best, chosen, chosenParts },
      dialogOpen: rateOpen,
      lecturerIds,
      partIds: openPartIds,
      parallel,
      hasParts,
    });
    if (next !== null) {
      setRating(next.rating);
      setBest(next.best);
      setChosen(next.chosen);
      setChosenParts(next.chosenParts);
      setSubmittedFor(null);
      setFailure(null);
    }
  }
  const card = useRef<HTMLElement>(null);
  // Hidden start states (bars, tips) apply only once this runs, so no JavaScript shows the final
  // state. A layout effect, so it runs in the same frame as the in-view check of the blocks and
  // nothing on screen is first hidden and then grown back.
  useLayoutEffect(() => {
    card.current?.setAttribute("data-js", "");
  }, []);

  const professor = sheet.professors.find((p) => p.id === professorId) ?? null;
  const combined = professor?.combined ?? null;
  const earlyScore = combined === null ? (professor?.earlyScore ?? null) : null;
  const earlyVotes = professor ? earlyScoreVotes(sheet.subject.votes, professor.votes) : 0;
  // The best lecturer only while it is still listed: after a reload it may be gone, and then the student
  // chooses again. Everything below uses this, never `best` itself.
  const validBest = parallel ? currentBest(lecturerIds, best) : null;
  // The lecturers that are rated: in parallel mode nothing until a best lecturer is chosen.
  const effective = parallel ? parallelChoice(validBest, chosen) : chosen;
  // Only a course with parts counts parts; without them every call is exactly as it was.
  const partChoice = hasParts ? { ids: openParts.map((p) => p.id), chosen: chosenParts } : undefined;
  const { rated, total, left, complete, needsChoice, needsPart } = ratingProgress(
    lecturerIds,
    effective,
    rating,
    partChoice,
  );
  const signature = choiceSignature(lecturerIds, effective, partChoice, parallel ? validBest : undefined);
  const submitted = submittedFor !== null && submittedFor === signature;
  const note = courseNote(course.code);
  const saved = hasSavedRating(ownRating, part !== null, parts.map((p) => p.id), closedParts);
  const rateText = rateButtonText(saved, part !== null);
  const anonId = useId();
  // The same numbers as the saved rating: posting would change nothing. For a course with parts the
  // subject is the chosen parts, each of which must have been saved with these values.
  const subjectUnchanged = hasParts
    ? openParts
        .filter((p) => chosenParts.has(p.id))
        .every((p) => {
          const ownPart = ownRating.parts[p.id];
          return ownPart !== undefined && SUBJECT_CRITERIA.every((c) => ownPart[c.key] === rating[partKey(p.id, c.key)]);
        })
    : ownRating.subject !== null && SUBJECT_CRITERIA.every((c) => ownRating.subject?.[c.key] === rating[c.key]);
  const unchanged =
    subjectUnchanged &&
    // A new best lecturer is a change even when every slider is as saved.
    (!parallel || validBest === ownRating.best) &&
    lecturerIds
      .filter((id) => effective.has(id))
      .every((id) => {
        const ownLecturer = ownRating.professors[id];
        return (
          ownLecturer !== undefined && PROFESSOR_CRITERIA.every((c) => ownLecturer[c.key] === rating[lecturerKey(id, c.key)])
        );
      });
  // The server takes at most MAX_LECTURERS lecturers per post, so the dialog says so before posting.
  const tooMany =
    lecturerIds.filter((id) => effective.has(id)).length > MAX_LECTURERS ||
    (hasParts && openParts.filter((p) => chosenParts.has(p.id)).length > MAX_PARTS);
  // Rating is possible from this page: not locked, not viewing as another student.
  const canRate = lock === null && !viewOnly;
  const canPost = canRate && complete && !pending && !unchanged && !tooMany;
  // There is no delete: a lecturer unticked now keeps the earlier rating, only this post leaves it out.
  // In parallel mode nothing is posted until a best lecturer is chosen, so nothing is left out yet.
  const keptOut =
    parallel && validBest === null
      ? []
      : offered.filter((p) => ownRating.professors[p.id] !== undefined && !effective.has(p.id));
  const keptOutParts = openParts.filter((p) => ownRating.parts[p.id] !== undefined && !chosenParts.has(p.id));
  const keptOutNames = [...keptOut.map((p) => p.name), ...keptOutParts.map((p) => p.name)];
  const keptOutList =
    keptOutNames.length > 1
      ? `${keptOutNames.slice(0, -1).join(", ")} and ${keptOutNames[keptOutNames.length - 1]}`
      : (keptOutNames[0] ?? "");
  // In parallel mode there is no ticking of the best lecturer, so the note speaks of leaving out.
  const keptOutNote = parallel
    ? keptOutNames.length === 1
      ? `Your earlier rating of ${keptOutList} stays saved. Leaving it out of this post does not delete it.`
      : `Your earlier ratings of ${keptOutList} stay saved. Leaving them out of this post does not delete them.`
    : keptOutNames.length === 1
      ? `Your earlier rating of ${keptOutList} stays saved. Unticking only leaves it out of this post.`
      : `Your earlier ratings of ${keptOutList} stay saved. Unticking only leaves them out of this post.`;

  // The open parts the student has not rated and has not ticked; only on the page of a course with parts.
  const unratedOpenNames =
    hasParts && part === null
      ? openParts.filter((p) => ownRating.parts[p.id] === undefined && !chosenParts.has(p.id)).map((p) => p.name)
      : [];
  // The line under the sliders, most important first.
  const dialogStatus = (): string => {
    if (pending) return "Saving your rating…";
    if (failure !== null) return failure;
    if (needsPart) return "Choose the parts you took, then rate them.";
    if (needsChoice)
      return parallel ? "Choose the best lecturer you have been to, then rate them." : "Choose who taught you, then rate them.";
    if (!complete) return `${left} left to rate.`;
    if (tooMany) {
      return hasParts && openParts.filter((p) => chosenParts.has(p.id)).length > MAX_PARTS
        ? `Choose at most ${MAX_PARTS} parts per post.`
        : `Choose at most ${MAX_LECTURERS} lecturers per post.`;
    }
    if (submitted) return "Your rating is saved.";
    if (unchanged) return savedStatusText(unratedOpenNames);
    return "Ready to post.";
  };

  // The three subject sliders, kept under `keyOf(criterion)`. A course without parts keeps them under the
  // plain criterion; a part page keeps them under the part's key, so the rating goes to that part.
  const subjectSliders = (keyOf: (criterion: string) => string, idOf: (criterion: string) => string) => (
    <>
      <h3 className={`${styles.group} ${styles.body2}`}>The subject</h3>
      <TileRow>
        {SUBJECT_CRITERIA.map((criterion) => (
          <FaceSlider
            key={criterion.key}
            id={idOf(criterion.key)}
            label={criterion.label}
            hint={criterion.hint}
            value={rating[keyOf(criterion.key)] ?? null}
            onChange={set(keyOf(criterion.key))}
            scale={criterion.key === "interest" ? "quality" : "hardness"}
            ends={{ low: criterion.low, high: criterion.high }}
          />
        ))}
      </TileRow>
    </>
  );

  const post = () => {
    // Never posted from a "View as" page, whatever the cookie says by now.
    if (viewOnly) return;
    if (!canPost) return;
    const input = {
      courseId: course.id,
      subject: hasParts
        ? null
        : {
            difficulty: rating.difficulty,
            exam_level: rating.exam_level,
            interest: rating.interest,
          },
      // Sent only for a course with parts, so a course without them posts exactly what it did before.
      ...(hasParts && {
        parts: openParts
          .filter((p) => chosenParts.has(p.id))
          .map((p) => ({
            partId: p.id,
            values: {
              difficulty: rating[partKey(p.id, "difficulty")],
              exam_level: rating[partKey(p.id, "exam_level")],
              interest: rating[partKey(p.id, "interest")],
            },
          })),
      }),
      // Sent only on a course taught in parallel; the best lecturer is first in `lecturers` (the server sorts it).
      ...(parallel && { bestProfessorId: validBest }),
      lecturers: lecturerIds
        .filter((id) => effective.has(id))
        .map((id) => ({
          professorId: id,
          values: {
            engagement: rating[lecturerKey(id, "engagement")],
            understanding: rating[lecturerKey(id, "understanding")],
            approachability: rating[lecturerKey(id, "approachability")],
          },
        })),
    };
    const sentFor = signature;
    startPosting(async () => {
      let result: PostResult;
      try {
        result = await submitRating(input);
      } catch (error) {
        // The request itself failed, so it is not known whether the rating was saved.
        console.error("submitRating did not return", error);
        result = {
          ok: false,
          saved: [],
          notSaved: [],
          error: "We could not confirm that your rating was saved. Check your connection and reload the page.",
        };
        // The server may have saved some of it before the answer was lost: read the page again, so
        // the saved values and the vote counts are what the database holds.
        router.refresh();
      }
      // After an await the state updates need their own transition.
      startPosting(() => {
        if (result.ok) {
          // The dialog closes first: it sits in the top layer, above everything else on the
          // page, so the fireworks would otherwise play behind it.
          setRateOpen(false);
          setBurst((current) => current + 1);
          setSubmittedFor(sentFor);
          setFailure(null);
        } else {
          setFailure(postResultMessage(result, (id) => sheet.professors.find((p) => p.id === id)?.name));
        }
      });
    });
  };
  const set = (key: string) => (value: number | null) => {
    if (pending) return;
    setSubmittedFor(null);
    setFailure(null);
    // null comes from a rating control whose touch drag the browser cancelled to scroll, and puts
    // that control back to not rated.
    setRating((current) => {
      if (value !== null) return { ...current, [key]: value };
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const plan =
    sheet.subject.averages && professor?.averages ? studyPlan(sheet.subject.averages, professor.averages) : null;
  const [tipsRef, tipsSeen] = useInViewOnce<HTMLDivElement>();

  return (
    <>
      {/* Outside the card: the glass card's backdrop filter would hold the full-screen canvas to
          the card's own box and clip it. */}
      <Fireworks burst={burst} />
      <main ref={card} className={styles.card}>

        <header className={styles.head}>
          <Link
            href={calendarHref ?? calendarBackHref(course.programme, course.year, null)}
            className={`${styles.back} ${styles.body2}`}
          >
            ← Calendar
          </Link>
          <p className={`${styles.meta} ${styles.caption}`}>
            {course.code} · {programmeName(course.programme)} · Year {course.year}
            {part ? ` · Q${part.quarter}` : course.quarters.length > 0 && ` · ${quartersText(course.quarters)}`}
          </p>
          <h1 className={`${styles.title} ${styles.heading1}`}>{part ? part.name : course.name}</h1>
          {part && (
            <p className={`${styles.partOf} ${styles.caption}`}>
              Part of <Link href={part.courseHref}>{course.name}</Link>
            </p>
          )}
          {note !== null && <p className={`${styles.courseNote} ${styles.body2}`}>{note}</p>}
        </header>

        <section className={styles.score} aria-label="Overall difficulty">
          {/* Always in the page, and the only part of this section a screen reader reads: the
              visible label, number, verdict and "waiting" paragraph are hidden from it, so the
              score and the verdict are heard once, in this order. The text names the professor, so
              switching between two professors with the same score is still announced. */}
          <span className={styles.srOnly} aria-live="polite">
            {earlyScore !== null && professor
              ? earlyScoreSpeech(professor.name, one(earlyScore), earlyVotes)
              : combined && professor
              ? `Difficulty with ${professor.name}: ${one(combined.score)} out of 10, higher is harder. ${VERDICT_LABELS[combined.verdict]}.`
              : professor
                ? `No difficulty score yet with ${professor.name}. It appears once the subject and a professor each have enough votes.`
                : "No difficulty score yet. It appears once the subject and a professor each have enough votes."}
          </span>
          {combined ? (
            <>
              <p className={`${styles.scoreLabel} ${styles.mono} ${styles.caption}`} aria-hidden="true">
                Difficulty · higher is harder
              </p>
              <p className={styles.number} aria-hidden="true">
                <b className={`${styles.mono} ${styles.display}`} style={{ color: difficultyColour(combined.score) }}>
                  <CountUp target={combined.score} />
                </b>
                <small className={`${styles.mono} ${styles.title2}`}>/ 10</small>
              </p>
              <span className={`${styles.verdict} ${styles.body2}`} aria-hidden="true">
                <i
                  className={styles.dot}
                  style={{ background: VERDICT_COLOURS[combined.verdict] }}
                  aria-hidden="true"
                />
                {VERDICT_LABELS[combined.verdict]}
              </span>
            </>
          ) : earlyScore !== null ? (
            <>
              <p className={`${styles.scoreLabel} ${styles.mono} ${styles.caption}`} aria-hidden="true">
                {EARLY_SCORE_LABEL}
              </p>
              <p className={styles.number} aria-hidden="true">
                <b className={`${styles.mono} ${styles.display}`} style={{ color: difficultyColour(earlyScore) }}>
                  <CountUp target={earlyScore} />
                </b>
                <small className={`${styles.mono} ${styles.title2}`}>/ 10</small>
              </p>
              <span className={`${styles.earlyNote} ${styles.caption}`} aria-hidden="true">
                {earlyCaption(earlyVotes)}
              </span>
            </>
          ) : (
            <p className={`${styles.waiting} ${styles.body2}`} aria-hidden="true">
              No difficulty score yet. It appears once the subject and a professor each have
              enough votes.
            </p>
          )}
          <button
            type="button"
            className={styles.rate}
            data-rated={saved ? "" : undefined}
            aria-label={rateText.ariaLabel}
            aria-haspopup="dialog"
            aria-describedby={canRate ? `${anonId}-card` : undefined}
            onClick={() => setRateOpen(true)}
          >
            {rateText.label}
          </button>
          {/* Only when the student can rate from here: a locked or view-only page saves nothing. */}
          {canRate && (
            <p id={`${anonId}-card`} className={`${styles.anonNote} ${styles.caption}`}>{ANONYMOUS_NOTE}</p>
          )}
          {/* Posting closes the dialog, so the confirmation is said here, on the card. A failure shows
              in the dialog, and here too when the student closed it while saving. Always in the page,
              so the change of text is announced. */}
          <p role="status" className={`${styles.rateStatus} ${styles.caption}`}>
            {submitted ? "Your rating is saved." : !rateOpen && failure !== null ? failure : ""}
          </p>
          {/* A test feature on the Calculus 1B page only (exam-scanner.ts). */}
          {showsExamScanner(course.code, part?.name ?? null) && <ExamScanner />}
        </section>

        {/* When the ranks could not be read (the call to course_ranks() failed), the tiles are
            left out rather than showing a wrong reason. */}
        {ranks.available && (
        <ul className={styles.tiles} aria-label="Ranks">
          {rankTile(
            professor ? ranks.score[professor.id] : undefined,
            "Difficulty rank · #1 is the hardest",
            professor ? (professor.earlyScore !== null ? RANKED_FROM_NOTE : undefined) : NO_PROFESSOR_NOTE,
          )}
          <Tile
            value={ranks.lighterLoad}
            caption="Of rated courses have a lighter load"
            note={
              sheet.subject.averages
                ? "No other rated courses yet"
                : sheet.subject.early
                  ? RANKED_FROM_NOTE
                  : MIN_VOTES_NOTE
            }
          />
          {rankTile(
            professor ? ranks.professor[professor.id] : undefined,
            "Professor teaching rank",
            professor ? (professor.early ? RANKED_FROM_NOTE : undefined) : NO_PROFESSOR_NOTE,
          )}
        </ul>
        )}

        <section className={styles.block} aria-labelledby="subject-title">
          <div className={styles.blockHead}>
            <h2 className={`${styles.mono} ${styles.caption} ${styles.label}`} id="subject-title">
              The subject
            </h2>
            {sheet.subject.load !== null && (
              <b className={`${styles.mono} ${styles.title1}`} style={{ color: loadColour(sheet.subject.load) }}>
                <small className={styles.caption}>Load</small>
                {one(sheet.subject.load)}
              </b>
            )}
          </div>
          <Averages
            block={SUBJECT_BLOCK}
            criteria={SUBJECT_CRITERIA}
            averages={sheet.subject.averages}
            early={sheet.subject.early}
            votes={sheet.subject.votes}
            details={details}
            openRow={openRow}
            onToggle={toggleRow}
          />
          {part?.borrowsCourseNumbers && (
            <p className={`${styles.borrowed} ${styles.caption}`}>
              Until this part has enough votes of its own, its tile on the calendar shows the numbers of the whole
              course.
            </p>
          )}
        </section>

        {hasParts && !part && (
          <section className={styles.block} aria-labelledby="parts-title">
            <div className={styles.blockHead}>
              <h2 className={`${styles.mono} ${styles.caption} ${styles.label}`} id="parts-title">
                The parts
              </h2>
            </div>
            {parts.map((part) => (
              <div key={part.id} className={styles.partItem}>
                <div className={styles.blockHead}>
                  <div>
                    <h3 className={`${styles.partName} ${styles.body2}`}>{part.name}</h3>
                    <p className={`${styles.partMeta} ${styles.caption}`}>
                      Q{part.quarter}
                      {part.lecturers.length > 0 && !part.everyLecturer && ` · ${part.lecturers.map((l) => l.name).join(", ")}`}
                    </p>
                  </div>
                  {part.load !== null && (
                    <b className={`${styles.mono} ${styles.title1}`} style={{ color: loadColour(part.load) }}>
                      <small className={styles.caption}>Load</small>
                      {one(part.load)}
                    </b>
                  )}
                </div>
                <Averages
                  block={`part:${part.id}`}
                  criteria={SUBJECT_CRITERIA}
                  averages={part.averages}
                  early={part.early}
                  votes={part.votes}
                  details={{}}
                  openRow={openRow}
                  onToggle={toggleRow}
                />
              </div>
            ))}
          </section>
        )}

        {parallel && bestTally && (
          <BestLecturer tally={bestTally} mine={ownRating.best} lecturers={courseLecturers ?? sheet.professors} />
        )}

        {professor && (
          <div className={styles.pickRow}>
            {sheet.professors.length > 1 ? (
              <Switcher professors={sheet.professors} selected={professor.id} onSelect={pickProfessor} />
            ) : (
              <p className={`${styles.single} ${styles.body2}`}>
                <span className={styles.caption}>Taught by</span> {professor.name}
              </p>
            )}
          </div>
        )}

        <section className={styles.block} aria-labelledby="professor-title">
          <div className={styles.blockHead}>
            <h2 className={`${styles.mono} ${styles.caption} ${styles.label}`} id="professor-title">
              The professor{professor ? ` · ${professor.name}` : ""}
            </h2>
            {professor && professor.teach !== null && (
              <b className={`${styles.mono} ${styles.title1}`} style={{ color: teachColour(professor.teach) }}>
                <small className={styles.caption}>Teaching</small>
                {one(professor.teach)}
              </b>
            )}
          </div>
          {professor ? (
            <Averages
              block={professor.id}
              criteria={PROFESSOR_CRITERIA}
              averages={professor.averages}
              early={professor.early}
              votes={professor.votes}
              details={details}
              openRow={openRow}
              onToggle={toggleRow}
            />
          ) : (
            <p className={`${styles.waiting} ${styles.body2}`}>No professor is listed for this {part ? "part" : "course"} yet.</p>
          )}
        </section>

        {plan && (
          <section className={styles.block} aria-labelledby="plan-title">
            <div className={styles.blockHead}>
              <h2 className={`${styles.mono} ${styles.caption} ${styles.label}`} id="plan-title">
                How to study this
              </h2>
            </div>
            <p className={`${styles.planLine} ${styles.title2}`}>{plan.line}</p>
            <div ref={tipsRef} data-seen={tipsSeen ? "" : undefined}>
              <ol className={styles.tips}>
                {plan.tips.map((tip, i) => (
                  <li
                    key={tip}
                    className={`${styles.tip} ${styles.target}`}
                    style={{ "--delay": `${Math.min(i * 60, 400)}ms` } as CSSProperties}
                  >
                    <span className={`${styles.tipNumber} ${styles.mono} ${styles.body2}`}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className={styles.body1}>{tip}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}

        <Resources code={course.code} resources={resources} booklets={booklets} />

        <RatingDialog
          open={rateOpen}
          onClose={() => setRateOpen(false)}
          title={part ? `Rate ${part.name}` : `Rate ${course.code}`}
          subtitle={part ? `${course.code} ${course.name}` : course.name}
        >
          <p className={`${styles.legend} ${styles.caption}`}>0 to 10 in steps of 0.5</p>
          {lock !== null ? (
            // The face sliders have no disabled mode, so a locked course shows the reason instead.
            <p role="status" className={`${styles.status} ${styles.body2}`}>
              {ratingLockMessage(lock, course.programme, part ? "part" : "course")}
            </p>
          ) : (
            <>
              {viewOnly && (
                <p role="status" className={`${styles.status} ${styles.body2}`}>
                  You are viewing this page as another student. Ratings are not saved.
                </p>
              )}
              <div className={styles.strip} data-complete={complete ? "" : undefined}>
                <span className={`${styles.stripText} ${styles.body2}`}>
                  {rated} of {total} rated
                </span>
                <span className={styles.segments} aria-hidden="true">
                  {Array.from({ length: total }, (_, i) => (
                    <span key={i} className={styles.segment} data-on={i < rated ? "" : undefined} />
                  ))}
                </span>
              </div>
              {/* One complete rating per chosen lecturer goes to submitRating, with the subject values
                  in each. */}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  post();
                }}
                noValidate
              >
                {part ? (
                  subjectSliders((key) => partKey(parts[0].id, key), (key) => `rate-part-${parts[0].id}-${key}`)
                ) : hasParts ? (
                  <PartColumns
                    parts={parts}
                    chosen={chosenParts}
                    onToggle={togglePart}
                    closed={closedParts}
                    rating={rating}
                    onRate={set}
                  />
                ) : (
                  subjectSliders(
                    (key) => key,
                    (key) => `rate-${key}`,
                  )
                )}
                {/* Only in the best-lecturer mode: a course not taught in parallel looks as it always did. */}
                {parallel && part?.sharesLecturers && (
                  <p className={`${styles.keptOut} ${styles.caption}`}>
                    Your lecturer ratings count for all of {course.name}, on every part&apos;s page.
                  </p>
                )}
                {parallel ? (
                  <ParallelLecturerColumns
                    lecturers={offered}
                    best={validBest}
                    onPickBest={pickBest}
                    own={chosen}
                    onToggleOwn={toggleLecturer}
                    savedBest={ownRating.best}
                    named={courseLecturers}
                    rating={rating}
                    onRate={set}
                  />
                ) : (
                  <LecturerColumns
                    lecturers={offered}
                    chosen={chosen}
                    onToggle={toggleLecturer}
                    rating={rating}
                    onRate={set}
                  />
                )}
                <div className={styles.formFoot}>
                  <p role="status" className={`${styles.status} ${styles.body2}`}>
                    {dialogStatus()}
                  </p>
                  {/* aria-disabled, not disabled, while saving or unchanged: the button keeps focus. */}
                  <button
                    type="submit"
                    className={`${styles.post} ${styles.body2}`}
                    aria-describedby={viewOnly ? undefined : `${anonId}-dialog`}
                    disabled={!complete}
                    aria-disabled={!canPost || undefined}
                  >
                    {submitButtonText(pending, saved)}
                  </button>
                </div>
                {!viewOnly && (
                  <p id={`${anonId}-dialog`} className={`${styles.postNote} ${styles.caption}`}>{ANONYMOUS_NOTE}</p>
                )}
                {/* Any kept-out name, a lecturer's or a part's, gets the note. */}
                {keptOutNames.length > 0 && <p className={`${styles.keptOut} ${styles.caption}`}>{keptOutNote}</p>}
              </form>
            </>
          )}
        </RatingDialog>
      </main>
    </>
  );
}
