"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { filterCourses } from "@/lib/admin/filter-courses";
import styles from "./admin.module.css";

type Course = { id: string; code: string; name: string; programme_id: string; year: number };
type Programme = { id: string; name: string };

export function CourseSearch({ courses, programmes }: { courses: Course[]; programmes: Programme[] }) {
  const [query, setQuery] = useState("");
  const [programme, setProgramme] = useState("all");
  const names = useMemo(() => new Map(programmes.map((p) => [p.id, p.name])), [programmes]);
  const results = useMemo(() => filterCourses(courses, query, programme), [courses, query, programme]);

  return (
    <div>
      <label className={styles.label} htmlFor="course-search">
        Search courses by code or name
      </label>
      <input
        id="course-search"
        type="search"
        className={styles.input}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="e.g. AE2111 or systems design"
        autoComplete="off"
      />
      <div className={styles.filters} role="group" aria-label="Programme">
        {[{ id: "all", name: "All" }, ...programmes].map((p) => (
          <button
            key={p.id}
            type="button"
            className={styles.filter}
            aria-pressed={programme === p.id}
            onClick={() => setProgramme(p.id)}
          >
            {p.name}
          </button>
        ))}
      </div>
      <p className={styles.count} aria-live="polite">
        {results.length} of {courses.length} courses
      </p>
      {results.length === 0 ? (
        <p className={styles.empty}>No course matches</p>
      ) : (
        <ul className={styles.list}>
          {results.map((course) => (
            <li key={course.id}>
              <Link href={`/admin/courses/${encodeURIComponent(course.code)}`} className={styles.course}>
                <span className="mono">{course.code}</span>
                <span className={styles.courseName}>{course.name}</span>
                <span className={styles.courseMeta}>
                  {names.get(course.programme_id) ?? course.programme_id} · Year {course.year}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
