// The old calendar's pieces: a removed tile is not a link and says so, a tile that moved
// into a new course links to it, and the switch marks the curriculum shown.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { CalendarCourse } from "@/lib/calendar";
import { oldYearView } from "@/lib/old-curriculum";
import { CurriculumSwitch, OldCurriculumGrid, OldCurriculumLegend } from "./OldCurriculum";

const html = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<!-- -->/g, "");

const target: CalendarCourse = {
  code: "CSE12C",
  name: "Data Management",
  programme: "cse",
  year: 1,
  quarters: [3],
  elective: false,
};
const view = oldYearView(
  {
    firstCohort: 2026,
    courses: [
      { code: "CSE1505", name: "Information and Data Management", year: 1, quarters: [3], elective: false, now: "CSE12C" },
      { code: "CSE1500", name: "Web- & Database Technology", year: 1, quarters: [2], elective: false, now: null },
    ],
  },
  [target],
  "cse",
  1,
);

const grid = (signedIn = true) =>
  html(
    <OldCurriculumGrid
      view={view}
      year={1}
      now={null}
      numbersOf={() => null}
      rateStates={{ CSE12C: "open" }}
      signedIn={signedIn}
    />,
  );

it("draws a removed course without a link, with its tag and a hidden sentence", () => {
  const out = grid();
  const removed = out.slice(out.indexOf("CSE1500"));
  expect(removed).toContain("No longer taught");
  expect(out).toContain("CSE1500 Web- &amp; Database Technology, quarter 2, no longer taught, cannot be rated");
  expect(out.match(/href="/g)).toHaveLength(1);
  expect(out).not.toContain('href="/courses/CSE1500');
});

it("links a course that moved to its new page and shows the new name and rate state", () => {
  const out = grid();
  // With where the student is, so "← Calendar" on the course page comes back to this old calendar.
  expect(out).toContain('href="/courses/CSE12C?from=1-old"');
  expect(out).toContain("CSE1505");
  expect(out).toContain("Now Data Management");
  expect(out).toContain('data-rate="open"');
});

it("sends a signed-out visitor through the login page", () => {
  expect(grid(false)).toContain(`href="/login?next=${encodeURIComponent("/courses/CSE12C?from=1-old")}"`);
});

it("marks the pressed pill of the switch", () => {
  const out = html(<CurriculumSwitch value="old" onChange={() => {}} />);
  expect(out).toContain("3 · Curriculum");
  expect(out).toMatch(/aria-pressed="true"[^>]*>Old</);
  expect(out).toMatch(/aria-pressed="false"[^>]*>New</);
});

it("explains the stripes only when a course is removed", () => {
  expect(html(<OldCurriculumLegend firstCohort={2026} removed />)).toContain("Striped: no longer taught");
  const plain = html(<OldCurriculumLegend firstCohort={2026} removed={false} />);
  expect(plain).toContain("started before 2026");
  expect(plain).not.toContain("Striped");
});

it("draws every course of an old module, not only the first", () => {
  const split = oldYearView(
    {
      firstCohort: 2026,
      courses: [
        { code: "CSE1600-I", name: "First Half", year: 1, quarters: [1], elective: false, now: "CSE12C" },
        { code: "CSE1600-II", name: "Second Half", year: 1, quarters: [2], elective: false, now: null },
      ],
    },
    [target],
    "cse",
    1,
  );
  expect(split.layout.blocks).toHaveLength(1);
  const out = html(
    <OldCurriculumGrid view={split} year={1} now={null} numbersOf={() => null} rateStates={null} signedIn />,
  );
  expect(out).toContain(">CSE1600<");
  expect(out).toContain("CSE1600-I First Half");
  expect(out).toContain("CSE1600-II Second Half, quarter 2, no longer taught, cannot be rated");
  expect(out.match(/href="/g)).toHaveLength(1);
});
