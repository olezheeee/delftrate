// The booklet line of the course card names what the time shares count.
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Practice } from "@/lib/practice";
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

const parted = () =>
  renderToStaticMarkup(
    <Resources
      code="X"
      resources={null as unknown as CourseResources}
      booklets={{
        // The pair of the whole course is ignored when parts are given.
        knowledge: { topics: 1, lectures: 1 },
        exams: { papers: 1, noun: "past papers" },
        parts: [
          { slug: "part-a", name: "Part A", knowledge: { topics: 5, lectures: 6 }, exams: { papers: 3, noun: "past papers" } },
          { slug: "part-b", name: "Part B", knowledge: { topics: 4, lectures: 0 }, exams: null },
        ],
      }}
    />,
  ).replace(/<!-- -->/g, "");

it("links the booklets of every part, named by the part", () => {
  const html = parted();
  expect(html).toContain('href="/courses/X/booklet/knowledge/part-a"');
  expect(html).toContain('href="/courses/X/booklet/exams/part-a"');
  expect(html).toContain('href="/courses/X/booklet/knowledge/part-b"');
  expect(html).toContain("Part A · Booklet 1");
  expect(html).toContain("Part A · Booklet 2");
  expect(html).toContain("Part B · Booklet 1");
  expect(html.indexOf("Part A · Booklet 1")).toBeLessThan(html.indexOf("Part B · Booklet 1"));
});

it("shows no whole-course booklet link when parts are given", () => {
  const html = parted();
  expect(html).not.toContain('href="/courses/X/booklet/knowledge"');
  expect(html).not.toContain('href="/courses/X/booklet/exams"');
  expect(html).not.toContain("1 topic,");
});

it("shows the tile without a link for a part with no exam booklet", () => {
  const html = parted();
  expect(html).toContain("Part B · Booklet 2");
  expect(html).toContain("No exam booklet");
  expect(html).not.toContain("/booklet/exams/part-b");
});

const practised = (practice: Practice | null) =>
  renderToStaticMarkup(
    <Resources
      code="X"
      resources={null as unknown as CourseResources}
      booklets={{
        knowledge: null,
        exams: null,
        parts: [{ slug: "part-a", name: "Part A", knowledge: { topics: 5, lectures: 6 }, exams: null, practice }],
      }}
    />,
  ).replace(/<!-- -->/g, "");

it("shows the practice tile of a part that has a practice page", () => {
  const html = practised({ href: "/practice/X/part-a/index.html", topics: 14, questions: 1900, exams: 5 });
  expect(html).toContain('href="/practice/X/part-a/index.html"');
  expect(html).toContain("Part A · Practice");
  expect(html).toContain("Notes, videos and practice questions");
  expect(html).toContain(
    "14 topics with videos and key ideas, over 1,900 questions with worked answers, and 5 practice exams",
  );
});

it("shows the practice tile alone for a part without booklets", () => {
  const practice = { href: "/practice/X/part-a/index.html", topics: 14, questions: 1900, exams: 5 };
  const html = renderToStaticMarkup(
    <Resources
      code="X"
      resources={null as unknown as CourseResources}
      booklets={{
        knowledge: null,
        exams: null,
        parts: [{ slug: "part-a", name: "Part A", knowledge: null, exams: null, practice }],
      }}
    />,
  );
  expect(html).toContain('href="/practice/X/part-a/index.html"');
  expect(html).not.toContain("Booklet");
  expect(html).not.toContain("/booklet/");
});

it("shows no practice tile for a part without a practice page", () => {
  const html = practised(null);
  expect(html).not.toContain("Practice");
  expect(html).not.toContain("/practice/");
});
