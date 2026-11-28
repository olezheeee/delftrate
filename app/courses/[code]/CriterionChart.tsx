"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Scale } from "@/lib/dial";
import {
  linePath,
  linearScale,
  monthLabel,
  monthNumber,
  labelIndices,
  nearestIndex,
  percent,
  scaleColour,
  tallestIndex,
  trendDomain,
  votesLabel,
  yTicks,
  type CriterionDetails,
} from "@/lib/vote-details";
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
      <Trend label={label} scale={scale} details={details} />
    </div>
  );
}

function Distribution({ label, scale, details }: { label: string; scale: Scale; details: CriterionDetails }) {
  const { distribution, total } = details;
  // The columns are one stop for the keyboard, read with the arrow keys, like the trend: eleven
  // stops per chart would be a long way to Tab through.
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

const MARGIN = { top: 10, right: 34, bottom: 22, left: 22 };
// The least room between two month labels: a label like "Nov 2025" is about 60px wide.
const LABEL_GAP = 96;
const SVG_HEIGHT = 140;

function Trend({ label, scale, details }: { label: string; scale: Scale; details: CriterionDetails }) {
  const { trend } = details;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(Math.max(200, Math.round(el.clientWidth))));
    observer.observe(el);
    setWidth(Math.max(200, Math.round(el.clientWidth)));
    return () => observer.disconnect();
  }, [trend.length]);

  const caption = <p className={styles.caption}>Average over time</p>;
  if (trend.length < 2) {
    const only = trend[0];
    return (
      <section className={styles.part} aria-label={`${label}: average over time`}>
        {caption}
        <p className={styles.empty}>
          Not enough history yet
          {only ? ` — the average has been ${only.average.toFixed(1)} since ${monthLabel(only.month)}` : ""}
        </p>
      </section>
    );
  }

  const domain = trendDomain(trend);
  const months = trend.map((p) => monthNumber(p.month));
  const x = linearScale([months[0], months[months.length - 1]], [MARGIN.left, width - MARGIN.right]);
  const y = linearScale([domain.min, domain.max], [SVG_HEIGHT - MARGIN.bottom, MARGIN.top]);
  const xs = months.map(x);
  const points = trend.map((p, i) => ({ x: xs[i], y: y(p.average) }));
  const last = trend[trend.length - 1];
  const lastPoint = points[points.length - 1];
  const colour = scaleColour(last.average, scale);

  function move(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    // The svg is scaled to the box, so a position on screen is turned into one of the drawing.
    const scaled = rect.width > 0 ? ((event.clientX - rect.left) * width) / rect.width : 0;
    setActive(nearestIndex(xs, scaled));
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const last = trend.length - 1;
    const now = active ?? last;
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

  const shown = active === null ? null : trend[active];
  const tipX = active === null ? 0 : xs[active];
  // In percent of the box: the drawing is scaled to the box, which can be narrower than width.
  const tipAt = (tipX / width) * 100;
  // left is reset on the right-hand side: the tip's class centres it with left: 50%.
  const tipSide =
    tipX > width / 2 ? { left: "auto", right: `calc(${100 - tipAt}% + 8px)` } : { left: `calc(${tipAt}% + 8px)` };

  return (
    <section className={styles.part} aria-label={`${label}: average over time`}>
      {caption}
      <div
        ref={box}
        className={styles.trend}
        tabIndex={0}
        role="group"
        aria-label={`${label} average over time. Use the left and right arrow keys to read each month.`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={() => setActive(null)}
        onKeyDown={key}
        onBlur={() => setActive(null)}
      >
        <svg
          className={styles.svg}
          viewBox={`0 0 ${width} ${SVG_HEIGHT}`}
          width={width}
          height={SVG_HEIGHT}
          aria-hidden="true"
        >
          {yTicks(domain).map((tick) => (
            <g key={tick}>
              <line className={styles.grid} x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} />
              <text className={styles.svgText} x={MARGIN.left - 6} y={y(tick) + 4} textAnchor="end">
                {tick}
              </text>
            </g>
          ))}
          {labelIndices(xs, LABEL_GAP).map((i, n, all) => (
            <text
              key={i}
              className={styles.svgText}
              x={xs[i]}
              y={SVG_HEIGHT - 5}
              textAnchor={n === 0 ? "start" : n === all.length - 1 ? "end" : "middle"}
            >
              {monthLabel(trend[i].month)}
            </text>
          ))}
          <path className={styles.line} d={linePath(points)} pathLength={1} stroke={colour} />
          {active !== null && (
            <line className={styles.cursor} x1={tipX} x2={tipX} y1={MARGIN.top} y2={SVG_HEIGHT - MARGIN.bottom} />
          )}
          <circle className={styles.dot} cx={lastPoint.x} cy={lastPoint.y} r={4} fill={colour} />
          <text className={styles.endLabel} x={lastPoint.x + 8} y={lastPoint.y + 4}>
            {last.average.toFixed(1)}
          </text>
        </svg>
        {shown && (
          <span className={`${styles.tip} ${styles.trendTip}`} style={{ ...tipSide, transform: "none" }} aria-hidden="true">
            <strong>{shown.average.toFixed(1)}</strong>
            {monthLabel(shown.month)} · {votesLabel(shown.votes)}
          </span>
        )}
        <span className={styles.hidden} aria-live="polite">
          {shown ? `${shown.average.toFixed(1)}, ${monthLabel(shown.month)}, ${votesLabel(shown.votes)}` : ""}
        </span>
      </div>
      <table className={styles.hidden}>
        <caption>{label}: average over time</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>Average</th>
            <th>Votes</th>
          </tr>
        </thead>
        <tbody>
          {trend.map((p) => (
            <tr key={p.month}>
              <td>{monthLabel(p.month)}</td>
              <td>{p.average.toFixed(1)}</td>
              <td>{p.votes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
