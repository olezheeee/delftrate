// The "Start rating" button shows only to a signed-in student the server found something open for.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CalendarCourse } from "@/lib/calendar";
import { CourseCalendar } from "./CourseCalendar";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/",
}));

const course = (code: string): CalendarCourse => ({
  code,
  name: "Data Management",
  programme: "cse",
  year: 1,
  quarters: [1],
});

const render = (signedIn: boolean, canStart: boolean) =>
  renderToStaticMarkup(
    <CourseCalendar
      courses={[course("CSE1")]}
      scores={null}
      rateStates={signedIn ? { CSE1: "open" } : null}
      canStart={canStart}
      oldCurricula={{}}
      initial={{ programme: null, year: null }}
      signedIn={signedIn}
    />,
  );

const link = 'href="/start-rating"';

it("links to /start-rating when signed in and the server found something open", () => {
  expect(render(true, true)).toContain(link);
});

it("has no link when signed out", () => {
  expect(render(false, true)).not.toContain(link);
  expect(render(false, false)).not.toContain(link);
});

// Whether anything is open is the server's call (getHomeRateStates): an open tile on screen
// may be an elective, which the route skips.
it("has no link when the server found nothing to start, even with an open tile", () => {
  expect(render(true, false)).not.toContain(link);
});
