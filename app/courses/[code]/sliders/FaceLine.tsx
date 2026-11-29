import type { CSSProperties } from "react";
import { round2 } from "@/lib/slider";
import styles from "./FaceLine.module.css";

/** A thin line under a face with a dot at the value: it shows where the press landed. */
export function FaceLine({ value, following }: { value: number | null; following: boolean }) {
  // `--f`: how far across the line the dot sits, 0 to 1.
  return (
    <span className={styles.line} aria-hidden="true">
      {value === null ? null : (
        <span
          className={following ? `${styles.dot} ${styles.still}` : styles.dot}
          style={{ "--f": round2(value / 10) } as CSSProperties}
        />
      )}
    </span>
  );
}
