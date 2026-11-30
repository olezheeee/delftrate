import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CoursePart } from "@/lib/course-parts";
import type { CourseDetails } from "@/lib/course-sheet-data";
import { PartIndex } from "./PartIndex";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const part = (id: string, name: string, lecturer: string, load: number | null): CoursePart =>
  ({
    id,
    name,
    quarter: 1,
    everyLecturer: false,
    lecturers: [{ id: `p-${id}`, name: lecturer }],
    load,
    averages: null,
    votes: 0,
  }) as unknown as CoursePart;

const course = { code: "AE1110-I", name: "Introduction to Aerospace Engineering-I", programme: "ae", year: 1, quarters: [1] } as unknown as CourseDetails;
const parts = [
  part("1", "General", "A Lecturer", null),
  part("2", "Aerodynamics", "B Lecturer", 3.2),
  part("3", "Flight mechanics", "J M Hoekstra", null),
];

const html = renderToStaticMarkup(
  <PartIndex course={course} parts={parts} resources={null} booklets={{ knowledge: null, exams: null }} />,
).replace(/<!-- -->/g, "");

it("links each part to its own page and names it with its lecturer", () => {
  expect(html).toContain('href="/courses/AE1110-I/part/flight-mechanics"');
  expect(html).toContain('href="/courses/AE1110-I/part/general"');
  for (const name of ["General", "Aerodynamics", "Flight mechanics", "J M Hoekstra"]) expect(html).toContain(name);
});

it("shows the load of a part that has one and says so for one that has not", () => {
  expect(html).toContain("3.2");
  expect(html).toContain("Not enough votes yet");
});

it("offers no Rate button on the index", () => {
  expect(html).not.toContain("Rate");
});
