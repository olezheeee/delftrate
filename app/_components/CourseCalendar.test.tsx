// The "Start rating" button shows only to a signed-in student who has something open to rate.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CalendarCourse } from "@/lib/calendar";
import { CourseCalendar } from "./CourseCalendar";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/",
}));

const course = (code: string, elective = false): CalendarCourse => ({
  code,
  name: "Data Management",
  programme: "cse",
  year: 1,
  quarters: [1],
  elective,
});

const render = (
  signedIn: boolean,
  courses: CalendarCourse[] | null,
  rateStates: Record<string, "open" | "done"> | null,
) =>
  renderToStaticMarkup(
    <CourseCalendar
      courses={courses}
      scores={null}
      rateStates={rateStates}
      oldCurricula={{}}
      initial={{ programme: null, year: null }}
      signedIn={signedIn}
    />,
  );

const link = 'href="/start-rating"';

it("links to /start-rating when signed in with an open course", () => {
  expect(render(true, [course("CSE1")], { CSE1: "open" })).toContain(link);
});

it("has no link when signed out", () => {
  expect(render(false, [course("CSE1")], null)).not.toContain(link);
});

it("has no link when nothing is open", () => {
  expect(render(true, [course("CSE1")], { CSE1: "done" })).not.toContain(link);
  expect(render(true, [course("CSE1")], {})).not.toContain(link);
});

it("has no link when the only open course is an elective", () => {
  expect(render(true, [course("ELE1", true)], { ELE1: "open" })).not.toContain(link);
});
