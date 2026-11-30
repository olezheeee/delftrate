"use client";

// The old curriculum on the home calendar: the Old / New switch, its legend, and the grid of
// the old year. The grid has the same frame as the one in CourseCalendar (lanes, quarter
// names, the "now" line, blocks, the Electives tile) and reuses its classes; only the tiles
// differ. A course that moved into another one is a normal tile rated through that course.
// A course that is gone is a striped tile that cannot be opened or rated.
import Link from "next/link";
import { useRef, useState, type CSSProperties } from "react";
import {
  courseHref,
  difficultyColour,
  ratingText,
  softHyphens,
  type PartNumbers,
  type Placed,
} from "@/lib/calendar";
import {
  oldRateState,
  oldTileText,
  type Curriculum,
  type OldTile,
  type OldYearView,
} from "@/lib/old-curriculum";
import { calendarFrom } from "@/lib/calendar-return";
import type { RateStates } from "@/lib/rating-states";
import styles from "./CourseCalendar.module.css";
import oldStyles from "./OldCurriculum.module.css";
import { Ratings } from "./CourseRatings";
import { ElectivesDialog } from "./ElectivesDialog";

const QUARTERS = [1, 2, 3, 4];

// CSS grid lines count from 1; `offset` skips rows above the blocks (the quarter names).
function cell(placed: Placed<unknown>, offset = 0): CSSProperties {
  return {
    gridColumn: `${placed.column + 1} / span ${placed.span}`,
    gridRow: `${placed.row + 1 + offset} / span ${placed.height}`,
  };
}

// The third step of the calendar, after the programme and the year.
export function CurriculumSwitch({
  value,
  onChange,
}: {
  value: Curriculum;
  onChange: (curriculum: Curriculum) => void;
}) {
  return (
    <div className={styles.step}>
      <span className="mono" id="calendar-curriculum">
        3 · Curriculum
      </span>
      <div className={styles.pills} role="group" aria-labelledby="calendar-curriculum">
        {(["old", "new"] as const).map((curriculum) => (
          <button
            key={curriculum}
            type="button"
            className={styles.pill}
            aria-pressed={value === curriculum}
            onClick={() => onChange(curriculum)}
          >
            {curriculum === "old" ? "Old" : "New"}
          </button>
        ))}
      </div>
    </div>
  );
}

// What the old calendar is, and what the stripes mean.
export function OldCurriculumLegend({ firstCohort, removed }: { firstCohort: number; removed: boolean }) {
  return (
    <p className={styles.legend}>
      <span>
        Old curriculum, for students who started before {firstCohort}. You rate each course on the page
        of the course that replaced it.
      </span>
      {removed && (
        <span className={styles.legendItem}>
          <span className={oldStyles.stripes} aria-hidden="true" />
          Striped: no longer taught, so it cannot be rated.
        </span>
      )}
    </p>
  );
}

export function OldCurriculumGrid({
  view,
  year,
  now,
  numbersOf,
  rateStates,
  signedIn,
}: {
  view: OldYearView;
  year: number;
  // Today's place in the year, or null before it is known.
  now: { quarter: number; fraction: number } | null;
  // null when the ratings could not be loaded: the courses are shown without circles.
  numbersOf: (code: string) => PartNumbers | null;
  rateStates: RateStates | null;
  signedIn: boolean;
}) {
  const { layout } = view;
  const electives = layout.electives;
  // Carried by every course link, so the course page's "← Calendar" leads back to this old calendar.
  const from = calendarFrom(year, "old");
  const [electivesOpen, setElectivesOpen] = useState(false);
  const electivesTile = useRef<HTMLButtonElement>(null);

  return (
    <>
      <div className={styles.scroll}>
        <div
          className={styles.grid}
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
              style={{ gridColumn: quarter, gridRow: `1 / span ${layout.rows + 1}` }}
            />
          ))}
          {QUARTERS.map((quarter) => (
            <span
              key={quarter}
              className={`mono ${styles.quarter}`}
              style={{ gridColumn: quarter, gridRow: 1 }}
            >
              Q{quarter}
            </span>
          ))}
          {now && (
            <div
              className={styles.nowColumn}
              style={{ gridColumn: now.quarter, gridRow: `1 / span ${layout.rows + 1}` }}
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
            const style = { ...cell(block, 1), "--i": index } as CSSProperties;
            // A tile of its own is a block; a tile inside a module is a part of it.
            const draw = (code: string, inModule: boolean, tileStyle: CSSProperties) => {
              const tile = view.tiles.get(code);
              if (!tile) return null;
              return tile.target ? (
                <OldCourseLink
                  key={code}
                  tile={tile}
                  numbers={numbersOf(tile.target.code)}
                  rateStates={rateStates}
                  signedIn={signedIn}
                  from={from}
                  className={`${styles.course} ${inModule ? styles.part : styles.block}`}
                  style={tileStyle}
                />
              ) : (
                <RemovedTile key={code} tile={tile} className={inModule ? "" : styles.block} style={tileStyle} />
              );
            };
            // Old courses have no parts, so a block holds several tiles only for a module
            // (CSE1234-I and CSE1234-II): it is drawn like a module of the new calendar.
            if (!item.isModule) return draw(item.tiles[0].item.course.code, false, style);
            return (
              <div key={item.code} className={`${styles.block} ${styles.module}`} style={style}>
                <span className={styles.moduleCode}>{item.code}</span>
                <div
                  className={styles.parts}
                  style={{ gridTemplateColumns: `repeat(${block.span * item.columnsPerQuarter}, minmax(0, 1fr))` }}
                >
                  {item.tiles.map((t) => draw(t.item.course.code, true, cell(t)))}
                </div>
              </div>
            );
          })}
          {electives.length > 0 && (
            <button
              ref={electivesTile}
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

      {electives.length > 0 && (
        <ElectivesDialog
          open={electivesOpen}
          onClose={() => {
            setElectivesOpen(false);
            electivesTile.current?.focus();
          }}
          title={`Electives · Year ${year} · old curriculum`}
          courses={electives}
          numbersOf={numbersOf}
          signedIn={signedIn}
          from={from}
          oldTiles={view.tiles}
        />
      )}
    </>
  );
}

// A course that is still taught, under its old code: it links to the new course page.
function OldCourseLink({
  tile,
  numbers,
  rateStates,
  signedIn,
  from,
  className,
  style,
}: {
  tile: OldTile;
  numbers: PartNumbers | null;
  rateStates: RateStates | null;
  signedIn: boolean;
  from: string | null;
  className: string;
  style: CSSProperties;
}) {
  const target = tile.target;
  if (!target) return null;
  const rateState = oldRateState(rateStates, target);
  // A rated course glows in the colour of its difficulty number, as in the new calendar.
  const score = numbers?.score ?? null;
  const glow = score !== null && Number.isFinite(score) ? score : null;
  return (
    // No prefetch: the course sheet needs an account (see CourseCalendar).
    <Link
      href={courseHref(target.code, signedIn, from)}
      prefetch={false}
      className={className}
      style={glow === null ? style : ({ ...style, "--glow": difficultyColour(glow) } as CSSProperties)}
      data-glow={glow === null ? undefined : ""}
      data-rate={rateState}
      aria-label={
        oldTileText(tile) +
        (numbers ? `, ${ratingText(numbers)}` : "") +
        (rateState === "open" ? ", you can rate it now" : rateState === "done" ? ", you have rated it" : "")
      }
    >
      <span className={styles.text}>
        <span className={styles.code}>{tile.code}</span>
        <span className={styles.name}>{softHyphens(tile.name)}</span>
        {tile.nowName && <span className={oldStyles.nowName}>Now {tile.nowName}</span>}
      </span>
      {numbers && <Ratings numbers={numbers} />}
    </Link>
  );
}

// A course that is gone: no link, no ratings. Everything the eye sees is hidden from a screen
// reader, which gets the one sentence of oldTileText instead.
function RemovedTile({ tile, className, style }: { tile: OldTile; className: string; style: CSSProperties }) {
  return (
    <div className={className ? `${className} ${oldStyles.removed}` : oldStyles.removed} style={style}>
      <span className={styles.announce}>{oldTileText(tile)}</span>
      <span className={oldStyles.plate} aria-hidden="true">
        <span className={oldStyles.code}>{tile.code}</span>
        <span className={styles.name}>{softHyphens(tile.name)}</span>
        <span className={oldStyles.tag}>No longer taught</span>
      </span>
    </div>
  );
}
