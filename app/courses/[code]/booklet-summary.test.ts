import { expect, it } from "vitest";
import type { ExamBooklet, KnowledgeBooklet } from "@/lib/resources";
import type { CourseMaterial } from "@/lib/resources-data";
import { bookletSummary, partBookletSummary } from "./booklet-summary";

const knowledge = (topics: number, lectures: number) =>
  ({ topics: new Array(topics).fill({}), basis: { lectures } }) as unknown as KnowledgeBooklet;
const exams = (papers: number) =>
  ({ kind: "exams", basis: { papers: new Array(papers).fill({}) } }) as unknown as ExamBooklet;

const material = {
  resources: null,
  knowledge: knowledge(9, 12),
  exams: null,
  parts: [
    { slug: "general", name: "General", knowledge: knowledge(3, 4), exams: exams(2) },
    { slug: "flight-mechanics", name: "Flight mechanics", knowledge: knowledge(5, 0), exams: null },
  ],
} as unknown as CourseMaterial;

it("summarises the whole course with its own pair and a pair per part", () => {
  const summary = bookletSummary("X", material);
  expect(summary.knowledge).toEqual({ topics: 9, lectures: 12 });
  expect(summary.exams).toBeNull();
  expect(summary.parts?.map((part) => part.slug)).toEqual(["general", "flight-mechanics"]);
  expect(summary.parts?.[1]).toMatchObject({ name: "Flight mechanics", knowledge: { topics: 5, lectures: 0 }, exams: null });
});

it("gives a part's page only the pair of that part", () => {
  const summary = partBookletSummary("X", material, "flight-mechanics");
  expect(summary.knowledge).toBeNull();
  expect(summary.exams).toBeNull();
  expect(summary.parts).toHaveLength(1);
  expect(summary.parts?.[0]).toMatchObject({ slug: "flight-mechanics", knowledge: { topics: 5, lectures: 0 } });
});

it("gives a part with no booklets an empty list of parts", () => {
  expect(partBookletSummary("X", material, "aerodynamics").parts).toEqual([]);
});

const calculus = {
  resources: null,
  knowledge: null,
  exams: null,
  parts: [
    { slug: "calculus-1a", name: "Calculus 1 A", knowledge: knowledge(3, 4), exams: null },
    { slug: "calculus-1b", name: "Calculus 1 B", knowledge: knowledge(5, 6), exams: null },
  ],
} as unknown as CourseMaterial;

it("gives the practice page to the part that has one, on the course page and on the part's page", () => {
  const [a, b] = bookletSummary("WI1421LR", calculus).parts ?? [];
  expect(a.practice).toBeNull();
  expect(b.practice?.href).toBe("/practice/WI1421LR/calculus-1b/index.html");
  expect(partBookletSummary("WI1421LR", calculus, "calculus-1a").parts?.[0].practice).toBeNull();
  expect(partBookletSummary("WI1421LR", calculus, "calculus-1b").parts?.[0].practice).toEqual(b.practice);
});
