import type { ReactNode } from "react";
import styles from "./TrialRow.module.css";

/** Three slider tiles side by side; each tile spans the three rows of this grid as a subgrid. */
export function TrialRow({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}
