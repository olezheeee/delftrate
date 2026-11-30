// The booklet line of the course card names what the time shares count.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CourseResources } from "@/lib/resources";
import { Resources } from "./Resources";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const card = (lectures: number) =>
  renderToStaticMarkup(
    <Resources
      code="X"
      resources={null as unknown as CourseResources}
      booklets={{ knowledge: { topics: 9, lectures }, exams: { papers: 3, noun: "past papers" } }}
    />,
  ).replace(/<!-- -->/g, "");

it("says lecture time for a booklet counted from lectures", () => {
  expect(card(12)).toContain("with the lecture time and exam weight of each");
});

it("says share of the material for a booklet with no lectures counted", () => {
  const html = card(0);
  expect(html).toContain("with the share of the material and exam weight of each");
  expect(html).not.toContain("lecture time");
});

const withoutExams = () =>
  renderToStaticMarkup(
    <Resources
      code="X"
      resources={null as unknown as CourseResources}
      booklets={{ knowledge: { topics: 9, lectures: 12 }, exams: null }}
    />,
  ).replace(/<!-- -->/g, "");

it("shows a tile that is no link where a course has no exam booklet", () => {
  const html = withoutExams();
  expect(html).toContain("Booklet 1");
  expect(html).toContain('href="/courses/X/booklet/knowledge"');
  expect(html).toContain("Booklet 2");
  expect(html).toContain("No exam booklet");
  expect(html).toContain("No past papers were summarised for this course.");
  expect(html).not.toContain("/booklet/exams");
});

it("leaves out the exam weight in the line of Booklet 1 without an exam booklet", () => {
  const html = withoutExams();
  expect(html).toContain("9 topics, with the lecture time of each");
  expect(html).not.toContain("exam weight");
});

it("shows no tile for the exam booklet where the course has none of the booklets", () => {
  const html = renderToStaticMarkup(
    <Resources code="X" resources={null as unknown as CourseResources} booklets={{ knowledge: null, exams: null }} />,
  );
  expect(html).not.toContain("Booklet");
});
