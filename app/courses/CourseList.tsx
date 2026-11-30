"use client";

// The list of all courses: search, four drop-down filters, sorting and the grid of cards.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { PROGRAMMES, programmeName, YEARS } from "@/lib/auth/programmes";
import {
  applyFilters,
  courseHref,
  filtersSearch,
  hasFilters,
  matchedProfessor,
  matchesQuery,
  NO_FILTERS,
  parseFilters,
  sortCourses,
  type CourseFilters,
  type CourseListEntry,
  type CourseSort,
  type ScoreBand,
} from "@/lib/course-list";
import { VERDICT_LABELS } from "@/lib/score";
import {
  cardLabel,
  countText,
  oneDecimal,
  ringDash,
  RING_RADIUS,
  scoreNote,
  VERDICT_COLOURS,
  votesText,
} from "./course-card-text";
import styles from "./CourseList.module.css";

const SORTS: { id: CourseSort; label: string }[] = [
  { id: "hardest", label: "Hardest" },
  { id: "easiest", label: "Easiest" },
  { id: "most", label: "Most rated" },
  { id: "az", label: "A–Z" },
];

const DIFFICULTY_OPTIONS: { id: ScoreBand; label: string }[] = [
  { id: "0-2", label: "0–2 · easiest" },
  { id: "3-4", label: "3–4" },
  { id: "5-6", label: "5–6" },
  { id: "7-8", label: "7–8" },
  { id: "9-10", label: "9–10 · hardest" },
];
const TEACHING_OPTIONS: { id: ScoreBand; label: string }[] = [
  { id: "0-2", label: "0–2 · weakest" },
  { id: "3-4", label: "3–4" },
  { id: "5-6", label: "5–6" },
  { id: "7-8", label: "7–8" },
  { id: "9-10", label: "9–10 · strongest" },
];

// Keeps the choices in the address, so a reload, the back button or a shared link brings
// them back. The page is not navigated: only the address bar changes.
function writeAddress(filters: CourseFilters) {
  const search = filtersSearch(filters);
  window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
}

export function CourseList({ entries }: { entries: CourseListEntry[] }) {
  const [query, setQuery] = useState("");
  // The filters are what the address names, from the start and whenever the address changes.
  // The page's state is kept across navigations, so without this a click on "Courses" (an
  // address with no filters) would leave the list filtered while the address shows none.
  // choose writes the address itself; replaceState updates useSearchParams, which then lands
  // here with the same filters.
  const address = useSearchParams().toString();
  const [filters, setFilters] = useState<CourseFilters>(() => parseFilters(new URLSearchParams(address)));
  const [seen, setSeen] = useState(address);
  if (seen !== address) {
    setSeen(address);
    setFilters(parseFilters(new URLSearchParams(address)));
  }
  const [sort, setSort] = useState<CourseSort>("hardest");

  const choose = (change: Partial<CourseFilters>) => {
    const next = { ...filters, ...change };
    setFilters(next);
    writeAddress(next);
  };
  const clearFilters = () => {
    setFilters(NO_FILTERS);
    writeAddress(NO_FILTERS);
  };
  const band = (value: string): ScoreBand | null => (value === "" ? null : (value as ScoreBand));

  const searched = entries.filter((entry) => matchesQuery(entry, query));
  const shown = sortCourses(applyFilters(searched, filters), sort);
  const trimmed = query.trim();

  return (
    <section aria-label="All courses">
      <div className={styles.controls}>
        <div className={styles.search}>
          <label htmlFor="course-search" className={styles.sr}>
            Search courses
          </label>
          <input
            id="course-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a course, professor or programme"
            autoComplete="off"
          />
        </div>
        <div className={styles.sort} role="group" aria-label="Sort courses">
          {SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={sort === option.id}
              onClick={() => setSort(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.filters}>
        <div className={styles.field}>
          <label htmlFor="filter-programme">Programme</label>
          <select
            id="filter-programme"
            value={filters.programme ?? ""}
            onChange={(event) =>
              choose({ programme: PROGRAMMES.find((p) => p.id === event.target.value)?.id ?? null })
            }
          >
            <option value="">All programmes</option>
            {PROGRAMMES.map((programme) => (
              <option key={programme.id} value={programme.id}>
                {programme.name}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="filter-year">Year</label>
          <select
            id="filter-year"
            value={filters.year ?? ""}
            onChange={(event) => choose({ year: event.target.value === "" ? null : Number(event.target.value) })}
          >
            <option value="">All years</option>
            {YEARS.map((year) => (
              <option key={year} value={year}>
                Year {year}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="filter-difficulty">Difficulty</label>
          <select
            id="filter-difficulty"
            value={filters.difficulty ?? ""}
            onChange={(event) => choose({ difficulty: band(event.target.value) })}
          >
            <option value="">Any difficulty</option>
            {DIFFICULTY_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.field}>
          <label htmlFor="filter-teaching">Teaching quality</label>
          <select
            id="filter-teaching"
            value={filters.teaching ?? ""}
            onChange={(event) => choose({ teaching: band(event.target.value) })}
          >
            <option value="">Any teaching quality</option>
            {TEACHING_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {(filters.difficulty || filters.teaching) && (
        <p className={styles.hint}>Courses with too few votes for a score are not shown.</p>
      )}
      <div className={styles.facname}>
        <span className="mono">
          {filters.programme === null ? "All programmes" : programmeName(filters.programme)}
          {trimmed ? ` · “${trimmed}”` : ""}
        </span>
        <span className={styles.count}>
          {hasFilters(filters) && (
            <button type="button" className={styles.clear} onClick={clearFilters}>
              Clear filters
            </button>
          )}
          <span className="mono" aria-live="polite">
            {countText(shown.length)}
          </span>
        </span>
      </div>
      <div className={styles.grid}>
        {shown.length === 0 ? (
          <div className={styles.empty}>
            No course matches that yet.
            <br />
            <button
              type="button"
              onClick={() => {
                setQuery("");
                clearFilters();
              }}
            >
              Clear search and filters
            </button>
          </div>
        ) : (
          shown.map((entry) => <Card key={entry.code} entry={entry} query={query} />)
        )}
      </div>
    </section>
  );
}

function Card({ entry, query }: { entry: CourseListEntry; query: string }) {
  const { verdict, score } = entry;
  // A search can find the course through a professor the card does not name. That professor
  // is named too, and the course opens on them.
  const matched = matchedProfessor(entry, query);
  return (
    <Link
      href={courseHref(entry.code, matched?.id)}
      className={styles.card}
      aria-label={cardLabel(entry, matched)}
    >
      <span className={styles.top}>
        {verdict ? (
          <span className={styles.verdict} style={{ "--c": VERDICT_COLOURS[verdict] } as CSSProperties}>
            <i />
            {VERDICT_LABELS[verdict]}
          </span>
        ) : (
          <span />
        )}
        <span className={styles.tag}>
          {entry.programme} · Y{entry.year}
        </span>
      </span>
      <span className={styles.name}>{entry.name}</span>
      <span className={styles.prof}>
        {entry.code} · {entry.professor?.name ?? "No professor listed"}
        {matched && <span className={styles.match}>Also taught by {matched.name}</span>}
      </span>
      <span className={styles.bottom}>
        <span className={styles.score}>
          <svg className={styles.ring} viewBox="0 0 58 58" aria-hidden="true">
            <circle className={styles.track} cx="29" cy="29" r={RING_RADIUS} />
            {score !== null && (
              <circle className={styles.value} cx="29" cy="29" r={RING_RADIUS} strokeDasharray={ringDash(score)} />
            )}
          </svg>
          <span>
            {score === null ? (
              <b className={styles.none}>{scoreNote(entry)}</b>
            ) : (
              <b>{oneDecimal(score)}</b>
            )}
            <span>{votesText(entry.votes)}</span>
          </span>
        </span>
        <span className={styles.meta}>
          <b>{oneDecimal(entry.sheet.subject.load)}</b> subject load
          <br />
          {/* Without a professor there is nothing to wait for, so a dash rather than a question mark. */}
          <b>{entry.professor ? oneDecimal(entry.professor.teach) : "–"}</b> professor
        </span>
      </span>
    </Link>
  );
}
