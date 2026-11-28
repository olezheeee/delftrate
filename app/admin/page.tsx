import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAdminActivity, getAdminCourses } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/admin/access";
import { CourseSearch } from "./CourseSearch";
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
        {/* Reads the session, so it is rendered per request behind this boundary. Everything
            that names the panel sits inside it, so a student sees only the not-found page. */}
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
  const [activity, courses] = await Promise.all([getAdminActivity(), getAdminCourses()]);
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
      <span className="mono">Admin</span>
      <h1 className={styles.title}>
        Admin <em>panel.</em>
      </h1>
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
      <section className={styles.section} aria-labelledby="courses-h">
        <h2 id="courses-h" className={styles.h2}>
          Courses
        </h2>
        <CourseSearch courses={courses} programmes={programmes} />
      </section>
    </>
  );
}
