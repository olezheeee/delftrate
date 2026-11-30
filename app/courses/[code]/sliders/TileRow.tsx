import type { ReactNode } from "react";
import styles from "./TileRow.module.css";

/** Three slider tiles side by side (one to a row on a phone); each tile spans the three rows of this grid as a subgrid. */
export function TileRow({ children }: { children: ReactNode }) {
  return <div className={styles.row}>{children}</div>;
}
