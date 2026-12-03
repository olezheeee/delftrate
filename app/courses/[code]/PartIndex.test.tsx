import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { BestLecturerTally } from "@/lib/best-lecturer";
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
    early: null,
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

const calculusCourse = { ...course, code: "WI1421LR", name: "Calculus I", year: 1, quarters: [1, 2] } as unknown as CourseDetails;
const calculusParts = [part("a", "Calculus 1A", "A Lecturer", 3), part("b", "Calculus 1B", "A Lecturer", null)];
const lecturers = [
  { id: "p1", name: "M B van Hoven" },
  { id: "p2", name: "V Lenz" },
];
const best = {
  total: 3,
  bars: [
    { id: "p1", name: "M B van Hoven", votes: 2 },
    { id: "p2", name: "V Lenz", votes: 1 },
  ],
} as unknown as BestLecturerTally;

const render = (props: Partial<Parameters<typeof PartIndex>[0]>) =>
  renderToStaticMarkup(
    <PartIndex course={calculusCourse} parts={calculusParts} resources={null} booklets={{ knowledge: null, exams: null }} {...props} />,
  ).replace(/<!-- -->/g, "");

it("shows the best lecturer chart and marks the student's choice when the course has votes", () => {
  const out = render({ best, mine: "p2", lecturers });
  expect(out).toContain("Best lecturer");
  expect(out).toContain("M B van Hoven");
  expect(out).toContain("Your choice");
});

it("shows no best lecturer chart without votes, as for Introduction", () => {
  expect(html).not.toContain("Best lecturer");
  expect(render({})).not.toContain("Best lecturer");
});

it("says the lecturers are rated once only when the page is told every part lists the same lecturers", () => {
  expect(render({ sharedLecturers: true })).toContain("Lecturers are rated once for the whole course, from either part&#x27;s page.");
  expect(render({})).not.toContain("Lecturers are rated once");
  expect(html).not.toContain("Lecturers are rated once");
});

it("says any part's page when the course has more than two parts", () => {
  const three = [...calculusParts, part("c", "Calculus 1C", "A Lecturer", null)];
  expect(render({ parts: three, sharedLecturers: true })).toContain("from any part&#x27;s page.");
});

it("shows the load of early averages with the caption Early load", () => {
  const early = { difficulty: 6, exam_level: 8, interest: 5 };
  const out = render({ parts: [{ ...part("e", "Early part", "A Lecturer", null), early }] });
  expect(out).toContain("Early load");
  expect(out).toContain("7.0");
  expect(out).not.toContain("Not enough votes yet");
});
