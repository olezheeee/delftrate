import { cookies } from "next/headers";
import { stopViewAs } from "@/app/admin/view-as-actions";
import { programmeName } from "@/lib/auth/programmes";
import { formatViewAs, getViewAs, VIEW_AS_COOKIE, type ViewAs } from "@/lib/auth/view-as";
import styles from "./ViewAsBar.module.css";

// Shown on every page while "View as" is on, so the state is never invisible. It sits in the
// root layout, inside <Suspense>. Renders nothing for everyone else. A layout is not rendered
// again on in-app navigation, so the pages tell ViewAsSync which view they were rendered
// with, and it refreshes when the bar (marked with data-view-as) shows another one.
export async function ViewAsBar() {
  // Without the cookie there is no view, and no reason to read the session: this is the
  // answer for every visitor but the owner. Reading the cookie also ties the bar to the
  // request, so it is never fixed at build time.
  if (!(await cookies()).has(VIEW_AS_COOKIE)) return null;
  let view: ViewAs | null = null;
  try {
    view = await getViewAs();
  } catch (error) {
    // A page must not fail because the bar could not read the session.
    console.error("View as: the session or profile could not be read.", error);
  }
  if (!view) return null;
  return (
    <>
      {/* Keeps the end of the page clear of the fixed bar. */}
      <div className={styles.spacer} aria-hidden="true" />
      <div className={styles.bar} role="status" data-view-as={formatViewAs(view)}>
        <span>
          Viewing as {programmeName(view.programme)}, year {view.year}. Ratings are not saved.
        </span>
        <form action={stopViewAs}>
          <button type="submit" className={styles.stop}>
            Stop
          </button>
        </form>
      </div>
    </>
  );
}
