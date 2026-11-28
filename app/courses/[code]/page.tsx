import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { getCourseSheet } from "@/lib/course-sheet-data";
import { papersNoun } from "@/lib/resources";
import { getCourseMaterial } from "@/lib/resources-data";
import { CourseCard } from "./CourseCard";
import still from "@/app/_components/home-background.jpg";
import styles from "./CourseCard.module.css";

export const metadata: Metadata = { title: "Course — DelftRate" };

export default function CoursePage({ params }: PageProps<"/courses/[code]">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <CourseFrame params={params} />
      </Suspense>
    </div>
  );
}

// A design trial (Pack 16): only this one course page is drawn in glass, over the home page photo.
function lookFor(code: string): "glass" | undefined {
  return code === "AE2111-I" ? "glass" : undefined;
}

// The address is known long before the course is read, so the photo and a glass placeholder
// are drawn from it straight away, and the page does not flash from plain to glass.
async function CourseFrame({ params }: { params: PageProps<"/courses/[code]">["params"] }) {
  const code = decodeURIComponent((await params).code);
  const look = lookFor(code);
  return (
    <>
      {/* A sibling of the card, not inside it: a card with a backdrop filter would hold a fixed
          child to its own box instead of the screen. */}
      {look === "glass" && (
        <div className={styles.glassPhoto} style={{ backgroundImage: `url(${still.src})` }} aria-hidden="true" />
      )}
      <Suspense fallback={<div className={styles.skeleton} data-look={look} aria-hidden="true" />}>
        <Course code={code} look={look} />
      </Suspense>
    </>
  );
}

async function Course({ code, look }: { code: string; look: "glass" | undefined }) {
  await requireUser();
  const found = await getCourseSheet(code);
  if (!found) notFound();
  // The study material is keyed by the course code as the database spells it.
  const material = await getCourseMaterial(found.course.code);
  return (
    <CourseCard
      look={look}
      course={found.course}
      sheet={found.sheet}
      ranks={found.ranks}
      details={found.details}
      resources={material.resources}
      booklets={{
        knowledge: material.knowledge && {
          topics: material.knowledge.topics.length,
          lectures: material.knowledge.basis.lectures,
        },
        exams: material.exams && {
          papers: material.exams.basis.papers.length,
          noun: papersNoun(material.exams),
        },
      }}
    />
  );
}
