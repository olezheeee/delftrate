"use client";

// The pop-up of the Electives tile: every elective of the programme and year with its
// ratings, each linking to its course page. A native dialog, like the rating dialog of the
// course page: Esc closes it natively, a click on the backdrop closes it here, and the page
// behind it does not scroll while it is open.
import Link from "next/link";
import { useEffect, useId, useRef, type CSSProperties } from "react";
import { courseHref, difficultyColour, ratingText, type CalendarCourse, type CourseNumbers } from "@/lib/calendar";
import { oldTileText, type OldTile } from "@/lib/old-curriculum";
import { Ratings } from "./CourseRatings";
import styles from "./ElectivesDialog.module.css";

export function ElectivesDialog({
  open,
  onClose,
  title,
  courses,
  numbersOf,
  signedIn,
  from = null,
  oldTiles,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  courses: CalendarCourse[];
  // null when the ratings could not be loaded.
  numbersOf: (code: string) => CourseNumbers | null;
  signedIn: boolean;
  // Where on the calendar the student is, carried by every link (lib/calendar-return.ts).
  from?: string | null;
  // The old curriculum: a row whose code is in this map is an old course. It links to the
  // course that replaced it, or, when none did, is a striped row that cannot be opened.
  oldTiles?: ReadonlyMap<string, OldTile>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // True when the press that may end in a click started on the backdrop itself.
  const pressedBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
    // When the page is hidden (the route stays mounted after a navigation) or unmounted,
    // effects are cleaned up: the modal must not stay in the top layer.
    return () => {
      if (element.open) element.close();
    };
  }, [open]);

  // Locks the page scroll while open; the scrollbar's width stays as padding so the page
  // behind does not jump sideways.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = { overflow: root.style.overflow, padding: root.style.paddingRight };
    const bar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (bar > 0) root.style.paddingRight = `${bar}px`;
    return () => {
      root.style.overflow = before.overflow;
      root.style.paddingRight = before.padding;
    };
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === dialog.current;
      }}
      onClick={(event) => {
        if (event.target === dialog.current && pressedBackdrop.current) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <div className={styles.frame}>
        <header className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
            <span aria-hidden="true">✕</span>
          </button>
        </header>
        <ul className={styles.list}>
          {courses.map((course) => {
            const old = oldTiles?.get(course.code);
            if (old && !old.target) {
              return (
                <li key={course.code}>
                  <div className={styles.removed}>
                    <span className={styles.hidden}>{oldTileText(old)}</span>
                    <span className={styles.plate} aria-hidden="true">
                      <span className={`${styles.code} ${styles.removedCode}`}>{old.code}</span>
                      <span className={styles.name}>{old.name}</span>
                      <span className={styles.nowName}>No longer taught</span>
                    </span>
                  </div>
                </li>
              );
            }
            // An old course is rated through the course that replaced it.
            const target = old?.target ?? null;
            const numbers = numbersOf(target ? target.code : course.code);
            const rated = numbers !== null && [numbers.score, numbers.load, numbers.teach].some((value) => value !== null);
            const glow = numbers?.score ?? null;
            return (
              <li key={course.code}>
                <Link
                  href={courseHref(target ? target.code : course.code, signedIn, from)}
                  prefetch={false}
                  // The home route stays mounted (hidden) after the navigation: close the pop-up now.
                  onClick={onClose}
                  className={styles.row}
                  style={
                    glow !== null && Number.isFinite(glow)
                      ? ({ "--glow": difficultyColour(glow) } as CSSProperties)
                      : undefined
                  }
                  aria-label={(old ? oldTileText(old) : `${course.code} ${course.name}`) + (numbers ? `, ${ratingText(numbers)}` : "")}
                >
                  <span className={styles.text}>
                    <span className={styles.code}>{course.code}</span>
                    <span className={styles.name}>{course.name}</span>
                    {old?.nowName && <span className={styles.nowName}>Now {old.nowName}</span>}
                  </span>
                  {numbers &&
                    (rated ? <Ratings numbers={numbers} /> : <span className={styles.unrated}>Not rated yet</span>)}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
