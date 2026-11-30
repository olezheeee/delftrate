// The parallel-lecturer step of the rating dialog, and LecturerColumns after LecturerRow was taken out of it.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LecturerColumns } from "./LecturerColumns";
import { ParallelLecturerColumns } from "./ParallelLecturerColumns";

const ten = Array.from({ length: 10 }, (_, i) => ({ id: `l${i}`, name: `Lecturer ${i}` }));
const none = () => () => {};

const render = (props: Partial<Parameters<typeof ParallelLecturerColumns>[0]> = {}) =>
  renderToStaticMarkup(
    <ParallelLecturerColumns
      lecturers={ten}
      best={null}
      onPickBest={() => {}}
      own={new Set()}
      onToggleOwn={() => {}}
      savedBest={null}
      rating={{}}
      onRate={none}
      {...props}
    />,
  ).replace(/<!-- -->/g, "");

const count = (html: string, part: string) => html.split(part).length - 1;

it("shows ten unchecked radios and only the note while no best lecturer is chosen", () => {
  const html = render();
  expect(count(html, 'type="radio"')).toBe(10);
  expect(html).not.toContain("checked");
  expect(html).toContain("Choose the best lecturer to rate them.");
  expect(html).not.toContain('role="slider"');
  expect(html).not.toContain("own lecturer");
});

it("shows one checked radio, the captioned best row and the own heading once a best lecturer is chosen", () => {
  const html = render({ best: "l3" });
  expect(count(html, "checked")).toBe(1);
  expect(count(html, "Best lecturer</p>")).toBe(1);
  expect(html).toContain("Select your own lecturer if you want to rate them as well.");
  expect(count(html, 'aria-pressed="')).toBe(9);
  expect(html).not.toContain("Choose the best lecturer to rate them.");
  // The best lecturer is a radio and a row heading, but no toggle button.
  expect(html).not.toMatch(/<button[^>]*>Lecturer 3</);
  expect(count(html, 'role="slider"')).toBe(3);
});

it("lists own lecturers in course order whatever the order of the set", () => {
  const html = render({ best: "l0", own: new Set(["l7", "l2", "l5"]) });
  const order = ["lecturer-l0", "lecturer-l2", "lecturer-l5", "lecturer-l7"].map((id) => html.indexOf(`id="${id}"`));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(count(html, 'role="slider"')).toBe(12);
});

it("mentions the change of best lecturer only when the saved one differs from the chosen one", () => {
  const note = "Your best lecturer was Lecturer 1. Posting makes Lecturer 4 your best lecturer.";
  expect(render({ best: "l4", savedBest: "l1" })).toContain(note);
  expect(render({ best: "l1", savedBest: "l1" })).not.toContain("Your best lecturer was");
  expect(render({ best: "l4", savedBest: null })).not.toContain("Your best lecturer was");
  expect(render({ best: null, savedBest: "l1" })).not.toContain("Your best lecturer was");
  expect(render({ best: "l4", savedBest: "gone" })).not.toContain("Your best lecturer was");
});

it("names a saved best lecturer that this page does not offer, from the course's lecturers", () => {
  const named = [...ten, { id: "elsewhere", name: "Lecturer of the other part" }];
  expect(render({ best: "l4", savedBest: "elsewhere", named })).toContain(
    "Your best lecturer was Lecturer of the other part. Posting makes Lecturer 4 your best lecturer.",
  );
});

it("leaves out the own lecturer block on a course with one lecturer", () => {
  const html = render({ lecturers: [ten[0]], best: "l0" });
  expect(html).toContain("Best lecturer</p>");
  expect(html).not.toContain("own lecturer");
  expect(html).not.toContain("aria-pressed");
});

it("renders nothing without lecturers", () => {
  expect(render({ lecturers: [] })).toBe("");
});

it("keeps the classic lecturer columns as they were before LecturerRow was taken out", () => {
  const html = renderToStaticMarkup(
    <LecturerColumns
      lecturers={[
        { id: "a", name: "Ann" },
        { id: "b", name: "Bob" },
      ]}
      chosen={new Set(["b"])}
      onToggle={() => {}}
      rating={{ "b:engagement": 3 }}
      onRate={none}
    />,
  ).replace(/<!-- -->/g, "");
  expect(html).toContain("Who taught you this course?");
  expect(html).toContain("Tap everyone who taught you.");
  expect(html).toContain('<section class="_lecturerRow');
  expect(html).toContain('aria-labelledby="lecturer-b"');
  expect(html).toContain('id="lecturer-b"');
  for (const key of ["engagement", "understanding"]) expect(html).toContain(`id="rate-b-${key}"`);
  expect(count(html, 'role="slider"')).toBe(3);
  expect(html).not.toContain("Best lecturer");
});
