"use client";

// A playful test feature on the Calculus 1B part page: a button opens a panel with a photo, a moving
// scan bar, a title that steps through fixed phrases and a progress bar that fills over 10 seconds.
// It says nothing about the professor.
import { useEffect, useId, useState } from "react";
import { SCAN_MS, SCAN_TICK_MS, scanDone, scanProgress, scanTitle } from "./exam-scanner";
import styles from "./ExamScanner.module.css";

// Hotlinked on purpose: the photo is never copied into the repo.
const PHOTO_SRC =
  "https://t.e7096c671.entry.domains/m7RFSXsJvCxReoc7w-S8Mi3zhvc=/278x371/filters:strip_exif()/https%3A%2F%2Ffilelist.tudelft.nl%2FPersonen%2Fu4j9r.jpg%3Fhash%3D07b78386e0";

export function ExamScanner() {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [photoFailed, setPhotoFailed] = useState(false);

  const done = scanDone(elapsed);
  const scanning = running && !done;

  // One interval while a scan runs; it stops on its own when the scan is done or closed. The time is read
  // from the clock, not counted in ticks, so a background tab (whose timers are slowed) still ends at 10 s.
  useEffect(() => {
    if (!running || done) return;
    const id = setInterval(() => setElapsed(Math.min(Date.now() - startedAt, SCAN_MS)), SCAN_TICK_MS);
    return () => clearInterval(id);
  }, [running, done, startedAt]);

  function start() {
    setStartedAt(Date.now());
    setElapsed(0);
    setRunning(true);
  }

  function toggle() {
    if (open) {
      setOpen(false);
      setRunning(false);
    } else {
      setOpen(true);
      start();
    }
  }

  const progress = scanProgress(elapsed);

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.trigger}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
      >
        Analyze professor for upcoming exam
      </button>
      {open && (
        <div id={panelId} className={styles.panel}>
          <div className={styles.frame} data-scanning={scanning ? "" : undefined}>
            {photoFailed ? (
              <div className={styles.placeholder} aria-hidden="true" />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element -- a hotlinked photo; next/image would need images.remotePatterns in next.config */
              <img
                src={PHOTO_SRC}
                alt=""
                width={278}
                height={371}
                referrerPolicy="no-referrer"
                decoding="async"
                onError={() => setPhotoFailed(true)}
                className={styles.photo}
              />
            )}
            <span className={styles.grid} aria-hidden="true" />
            <span className={styles.scanline} aria-hidden="true" />
          </div>
          <p role="status" className={styles.title}>
            {scanTitle(elapsed)}
          </p>
          <div
            className={styles.track}
            role="progressbar"
            aria-label="Scan progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <span className={styles.fill} style={{ transform: `scaleX(${progress})` }} />
          </div>
          {done && (
            <button
              type="button"
              className={styles.again}
              onClick={start}
            >
              Scan again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
