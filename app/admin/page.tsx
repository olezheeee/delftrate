import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAdminActivity, getAdminCourses, getHiddenProfessors, getInPersonVoters } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/admin/access";
import { PROGRAMMES, programmeName, YEARS } from "@/lib/auth/programmes";
import { formatViewAs, getViewAs, mayViewAs } from "@/lib/auth/view-as";
import { ViewAsSync } from "@/app/_components/ViewAsSync";
import { ChangeLog } from "./ChangeLog";
import { CourseSearch } from "./CourseSearch";
import { InPersonVoters } from "./InPersonVoters";
import { startViewAs, stopViewAs } from "./view-as-actions";
import styles from "./admin.module.css";

export const metadata: Metadata = {
  title: "DelftRate",
  robots: { index: false },
};

export default function AdminPage() {
  return (
    <div className={styles.shell}>
      <Link href="/" className={styles.brand}>
        Delft<em>Rate</em>
      </Link>
      <main className={styles.main}>
        {/* Reads the session, so it is rendered per request behind this boundary. The proxy has
            already turned away anyone who is not an admin; requireAdmin() below is the
            second gate. */}
        <Suspense fallback={<div className={styles.skeleton} />}>
          <AdminHome />
        </Suspense>
      </main>
    </div>
  );
}

const fmt = new Intl.NumberFormat("en");

async function AdminHome() {
  await requireAdmin(); // first: nothing is read before the admin check
  // Only the one account named in VIEW_AS_USER_ID gets the "View as" section.
  const canViewAs = await mayViewAs();
  const view = canViewAs ? await getViewAs() : null;
  const [activity, courses, hidden, inPerson] = await Promise.all([
    getAdminActivity(),
    getAdminCourses(),
    getHiddenProfessors(),
    getInPersonVoters(),
  ]);
  const { rows, total } = activity;
  const programmes = rows.map((r) => ({ id: r.programme_id, name: r.programme_name }));

  const columns = [
    { key: "registrations", label: "Registered" },
    { key: "today", label: "Today" },
    { key: "last_7_days", label: "7 days" },
    { key: "last_30_days", label: "30 days" },
    { key: "ratings", label: "Ratings" },
  ] as const;

  return (
    <>
      {/* Tells the "View as" bar in the layout which view this panel was rendered with; only
          for the account that has the feature. */}
      {canViewAs && <ViewAsSync view={view ? formatViewAs(view) : ""} />}
      <span className="mono">Admin</span>
      <h1 className={styles.title}>
        Admin <em>panel.</em>
      </h1>
      {canViewAs && (
        <section className={styles.section} aria-labelledby="viewas-h">
          <h2 id="viewas-h" className={styles.h2}>
            View as
          </h2>
          <p className={styles.note}>
            See the calendar and the course pages as a student of another programme and year. Ratings
            are not saved while this is on; everything else in this panel still works as usual. Scores
            with too few votes stay visible to you, because you are an admin.
          </p>
          <form action={startViewAs} className={styles.viewAs}>
            <label className={styles.label}>
              Programme
              <select name="programme" className={styles.input} defaultValue={view?.programme}>
                {PROGRAMMES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.label}>
              Year
              <select name="year" className={styles.input} defaultValue={view?.year}>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={styles.viewAsButton}>
              View as
            </button>
          </form>
          {view && (
            <form action={stopViewAs} className={styles.viewAsActive}>
              <span>
                Viewing as {programmeName(view.programme)}, year {view.year}
              </span>
              <button type="submit" className={styles.viewAsButton}>
                Stop
              </button>
            </form>
          )}
        </section>
      )}
      <section className={styles.section} aria-labelledby="activity-h">
        <h2 id="activity-h" className={styles.h2}>
          Activity
        </h2>
        <dl className={styles.stats}>
          {columns.map((c) => (
            <div key={c.key} className={styles.stat}>
              <dt className={styles.label}>{c.label}</dt>
              <dd className={styles.big}>{fmt.format(total[c.key])}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.note}>“Today” is counted from midnight, Amsterdam time.</p>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Programme</th>
                {columns.map((c) => (
                  <th key={c.key} scope="col">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.programme_id}>
                  <th scope="row">{row.programme_name}</th>
                  {columns.map((c) => (
                    <td key={c.key}>{fmt.format(row[c.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className={styles.section} aria-labelledby="inperson-h">
        <h2 id="inperson-h" className={styles.h2}>
          In-person voters
        </h2>
        <p className={styles.note}>
          Students who gave their ratings in person have no account. Set how many there are, and the
          “students” total on the home page counts them next to the registered accounts. Their ratings
          themselves are entered as manual votes on each course.
        </p>
        <InPersonVoters initial={inPerson} registered={total.registrations} />
      </section>
      <section className={styles.section} aria-labelledby="hidden-h">
        <h2 id="hidden-h" className={styles.h2}>
          Hidden professors
        </h2>
        {hidden.length === 0 ? (
          <p className={styles.empty}>No professor is hidden</p>
        ) : (
          <ul className={styles.hidden}>
            {hidden.map((p) => (
              <li key={p.id} className={styles.hiddenItem}>
                <span>{p.name}</span>
                <span className={styles.hiddenCodes}>
                  {p.courses.map((code) => (
                    <Link key={code} href={`/admin/courses/${encodeURIComponent(code)}`}>
                      {code}
                    </Link>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.section} aria-labelledby="log-h">
        <h2 id="log-h" className={styles.h2}>
          Change log
        </h2>
        <ChangeLog limit={20} />
        <Link href="/admin/log" className={styles.more}>
          Change log (newest 500)
        </Link>
      </section>
      <section className={styles.section} aria-labelledby="courses-h">
        <h2 id="courses-h" className={styles.h2}>
          Courses
        </h2>
        <CourseSearch courses={courses} programmes={programmes} />
      </section>
    </>
  );
}
