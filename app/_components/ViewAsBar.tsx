import { stopViewAs } from "@/app/admin/view-as-actions";
import { programmeName } from "@/lib/auth/programmes";
import { getViewAs } from "@/lib/auth/view-as";
import styles from "./ViewAsBar.module.css";

// Shown on every page while "View as" is on, so the state is never invisible. Reads the
// session, so it must sit inside <Suspense>. Renders nothing for everyone else.
export async function ViewAsBar() {
  const view = await getViewAs();
  if (!view) return null;
  return (
    <div className={styles.bar} role="status">
      <span>
        Viewing as {programmeName(view.programme)}, year {view.year}. Ratings are not saved.
      </span>
      <form action={stopViewAs}>
        <button type="submit" className={styles.stop}>
          Stop
        </button>
      </form>
    </div>
  );
}
