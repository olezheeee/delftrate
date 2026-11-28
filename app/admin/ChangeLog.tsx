import { describeChange, getChangeLog } from "@/lib/admin/log";
import styles from "./ChangeLog.module.css";

// Does not call requireAdmin itself: every page that renders it does that first, inside <Suspense>.
export async function ChangeLog({ courseId, limit }: { courseId?: string; limit?: number }) {
  const rows = await getChangeLog({ courseId, limit });
  if (rows.length === 0) return <p className={styles.empty}>No changes yet</p>;
  return (
    <ol className={styles.list}>
      {rows.map((row, i) => {
        const d = describeChange(row);
        return (
          <li key={`${row.changed_at}-${i}`} className={styles.item}>
            <span className={styles.what}>{d.what}</span>
            {d.where && <span className={styles.where}>{d.where}</span>}
            <span className={styles.meta}>
              <time dateTime={row.changed_at}>{d.when}</time> · {d.who}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
