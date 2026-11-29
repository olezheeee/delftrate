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

it("says course material for a booklet with no lectures counted", () => {
  const html = card(0);
  expect(html).toContain("with the course material and exam weight of each");
  expect(html).not.toContain("lecture time");
});
