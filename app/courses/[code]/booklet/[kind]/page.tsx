import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { courseExists } from "@/lib/course-sheet-data";
import { getCourseMaterial } from "@/lib/resources-data";
import styles from "./Booklet.module.css";
import { SketchExam } from "./sketch/SketchExam";
import { SketchKnowledge } from "./sketch/SketchKnowledge";

export const metadata: Metadata = { title: "Booklet — DelftRate" };

export default function BookletPage({ params }: PageProps<"/courses/[code]/booklet/[kind]">) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.brand}>
          Delft<em>Rate</em>
        </Link>
      </header>
      {/* Reads the address and the session, so it is rendered per request. */}
      <Suspense fallback={<div className={styles.skeleton} aria-hidden="true" />}>
        <Booklet params={params} />
      </Suspense>
    </div>
  );
}

async function Booklet({ params }: { params: PageProps<"/courses/[code]/booklet/[kind]">["params"] }) {
  const { code: rawCode, kind } = await params;
  await requireUser();
  if (kind !== "knowledge" && kind !== "exams") notFound();

  // A broken escape in the address (such as %E0%A4%A) is a course that does not exist.
  let code: string;
  try {
    code = decodeURIComponent(rawCode);
  } catch {
    notFound();
  }
  const [exists, { knowledge, exams }] = await Promise.all([courseExists(code), getCourseMaterial(code)]);
  // A booklet belongs to a course of the site: without the course, its link back leads
  // nowhere. The exam booklet needs the knowledge booklet (it gives a topic its number and
  // colour); a course whose archive holds no past papers has only the knowledge booklet.
  if (!exists || !knowledge) notFound();

  // The knowledge booklet sets lecture time against exam points where there are exams.
  if (kind === "knowledge") return <SketchKnowledge knowledge={knowledge} exams={exams} />;
  if (!exams) notFound();
  return <SketchExam exams={exams} knowledge={knowledge} />;
}
