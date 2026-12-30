// What the course pages tell the Resources section about the booklets, worked out from the
// course material. Kept out of the pages so the course page and a part's page build it alike.
import { practiceFor } from "@/lib/practice";
import type { CourseMaterial } from "@/lib/resources-data";
import { papersNoun, type ExamBooklet, type KnowledgeBooklet } from "@/lib/resources";
import type { BookletPair, BookletSummary } from "./Resources";

// What the card needs to know about one pair of booklets.
function summarisePair({
  knowledge,
  exams,
}: {
  knowledge: KnowledgeBooklet | null;
  exams: ExamBooklet | null;
}): BookletPair {
  return {
    knowledge: knowledge && { topics: knowledge.topics.length, lectures: knowledge.basis.lectures },
    exams: exams && { papers: exams.basis.papers.length, noun: papersNoun(exams) },
  };
}

// The whole course: its own pair, and a pair per part where the course has parts.
export function bookletSummary(code: string, material: CourseMaterial): BookletSummary {
  return {
    ...summarisePair(material),
    practice: practiceFor(code, null),
    parts: material.parts.map((part) => ({
      slug: part.slug,
      name: part.name,
      ...summarisePair(part),
      practice: practiceFor(code, part.slug),
    })),
  };
}

// One part's page: no pair of the whole course (its booklets cover every part, not this one),
// only the pair of this part. `parts` is empty when the part has no booklets.
export function partBookletSummary(code: string, material: CourseMaterial, slug: string): BookletSummary {
  return {
    knowledge: null,
    exams: null,
    parts: material.parts
      .filter((part) => part.slug === slug)
      .map((part) => ({
        slug: part.slug,
        name: part.name,
        ...summarisePair(part),
        practice: practiceFor(code, part.slug),
      })),
  };
}
