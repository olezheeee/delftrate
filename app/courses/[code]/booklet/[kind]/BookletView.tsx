// The server part shared by the two booklet pages: /booklet/<kind> for a course with one
// pair of booklets, /booklet/<kind>/<part> for a course with a pair per part. Reads the
// session, so the pages call it inside <Suspense>.
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getCoursePartList } from "@/lib/course-sheet-data";
import { partBackLink } from "@/lib/part-pages";
import { isPartSlug } from "@/lib/resources";
import { getCourseMaterial } from "@/lib/resources-data";
import { SketchExam } from "./sketch/SketchExam";
import { SketchKnowledge } from "./sketch/SketchKnowledge";

export async function BookletView({ code: rawCode, kind, part: slug }: { code: string; kind: string; part: string | null }) {
  await requireUser();
  if (kind !== "knowledge" && kind !== "exams") notFound();
  // The slug ends up in the path of a file: only a plain one goes further.
  if (slug !== null && !isPartSlug(slug)) notFound();

  // A broken escape in the address (such as %E0%A4%A) is a course that does not exist.
  let code: string;
  try {
    code = decodeURIComponent(rawCode);
  } catch {
    notFound();
  }
  const [partList, material] = await Promise.all([getCoursePartList(code), getCourseMaterial(code)]);
  // A booklet belongs to a course of the site: without the course, its link back leads
  // nowhere.
  if (partList === null) notFound();

  // A course with parts has no booklet of its own: the top-level address finds none and is a 404.
  const part = slug === null ? null : (material.parts.find((found) => found.slug === slug) ?? null);
  if (slug !== null && !part) notFound();
  const { knowledge, exams } = part ?? material;
  // The exam booklet needs the knowledge booklet (it gives a topic its number and
  // colour); a course whose archive holds no past papers has only the knowledge booklet.
  if (!knowledge) notFound();

  // A part that is a separate subject has a page of its own, and the booklet leads back to that
  // page; every other booklet leads back to the course.
  const back = part && slug !== null ? partBackLink(code, partList, slug) : undefined;

  // The knowledge booklet sets lecture time against exam points where there are exams.
  if (kind === "knowledge") return <SketchKnowledge knowledge={knowledge} exams={exams} part={part} back={back} />;
  if (!exams) notFound();
  return <SketchExam exams={exams} knowledge={knowledge} part={part} back={back} />;
}
