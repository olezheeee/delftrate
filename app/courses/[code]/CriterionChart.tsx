"use client";

import { useState, type KeyboardEvent } from "react";
import type { Scale } from "@/lib/dial";
import { percent, scaleColour, tallestIndex, votesLabel, type CriterionDetails } from "@/lib/vote-details";
import styles from "./CriterionChart.module.css";

const PEAK_ROOM = 16;
const PLOT_HEIGHT = 120;

export function CriterionChart({
  label,
  scale,
  details,
}: {
  label: string;
  scale: Scale;
  details: CriterionDetails;
}) {
  return (
    <div className={styles.root}>
      <Distribution label={label} scale={scale} details={details} />
    </div>
  );
}

function Distribution({ label, scale, details }: { label: string; scale: Scale; details: CriterionDetails }) {
  const { distribution, total } = details;
  // The columns are one stop for the keyboard, read with the arrow keys: eleven stops per
  // chart would be a long way to Tab through.
  const [active, setActive] = useState<number | null>(null);
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const last = distribution.length - 1;
    const now = active ?? -1;
    let next: number | null = null;
    if (event.key === "ArrowLeft") next = Math.max(0, now - 1);
    else if (event.key === "ArrowRight") next = Math.min(last, now + 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "Escape") next = null;
    else return;
    event.preventDefault();
    setActive(next);
  }
  const read = active === null ? null : distribution[active];
  const peak = tallestIndex(distribution);
  const most = peak < 0 ? 0 : distribution[peak].share;
  const room = PLOT_HEIGHT - PEAK_ROOM;
  return (
    <section className={styles.part} aria-label={`${label}: grade distribution`}>
      <p className={styles.caption}>Grade distribution · {votesLabel(total)}</p>
      <div
        className={styles.columns}
        tabIndex={0}
        role="group"
        aria-label={`${label} grade distribution. Use the left and right arrow keys to read each grade.`}
        // While the keyboard picks a grade, the mouse's hover tip stays off (see the CSS).
        data-keyboard={active !== null ? "" : undefined}
        onKeyDown={key}
        onBlur={() => setActive(null)}
        // The mouse takes over from the keyboard, so two tooltips never show at once.
        onPointerMove={() => {
          if (active !== null) setActive(null);
        }}
      >
        {distribution.map((bar, i) => {
          const height = bar.votes === 0 ? 0 : Math.max(2, Math.round((bar.share / most) * room));
          const tip = i < 2 ? styles.tipStart : i > 8 ? styles.tipEnd : "";
          return (
            <div key={bar.value} className={styles.slot} data-active={i === active ? "" : undefined}>
              {i === peak && <span className={styles.peak}>{percent(bar.share)}</span>}
              <span
                className={styles.column}
                style={{ height, background: scaleColour(bar.value, scale) }}
              />
              <span className={`${styles.tip} ${tip}`} aria-hidden="true">
                <strong>{percent(bar.share)}</strong>
                {votesLabel(bar.votes)} · rated {bar.value}
              </span>
            </div>
          );
        })}
      </div>
      <span className={styles.hidden} aria-live="polite">
        {read ? `${percent(read.share)}, ${votesLabel(read.votes)}, rated ${read.value}` : ""}
      </span>
      <div className={styles.xlabels} aria-hidden="true">
        {distribution.map((bar) => (
          <span key={bar.value}>{bar.value}</span>
        ))}
      </div>
      <table className={styles.hidden}>
        <caption>{label}: grade distribution</caption>
        <thead>
          <tr>
            <th>Value</th>
            <th>Share</th>
            <th>Votes</th>
          </tr>
        </thead>
        <tbody>
          {distribution.map((bar) => (
            <tr key={bar.value}>
              <td>{bar.value}</td>
              <td>{percent(bar.share)}</td>
              <td>{bar.votes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
