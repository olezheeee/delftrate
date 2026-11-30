// The best-lecturer chart lists every lecturer, marks the student's own and hides counts early.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BestLecturerTally } from "@/lib/best-lecturer";
import { BestLecturer } from "./BestLecturer";

const bars = [
  { id: "a", name: "Anna Bos", votes: 6 },
  { id: "b", name: "Ben Smit", votes: 1 },
  { id: "c", name: "Cleo Vos", votes: 0 },
];

const render = (props: Parameters<typeof BestLecturer>[0]) =>
  renderToStaticMarkup(<BestLecturer {...props} />).replace(/<!-- -->/g, "");

it("lists every lecturer in the order given, including those with 0 votes", () => {
  const html = render({ tally: { total: 7, bars }, mine: null });
  const at = ["Anna Bos", "Ben Smit", "Cleo Vos"].map((name) => html.indexOf(name));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect(at).toEqual([...at].sort((x, y) => x - y));
});

it("marks only the student's own lecturer with Your choice and data-mine", () => {
  const html = render({ tally: { total: 7, bars }, mine: "b" });
  expect(html.match(/Your choice/g)).toHaveLength(1);
  expect(html.match(/data-mine=""/g)).toHaveLength(1);
  expect(html).toMatch(/<li data-mine=""><span class="[^"]*">Ben Smit/);
});

it("shows no counts below the threshold, only the total and the student's choice", () => {
  const tally: BestLecturerTally = { total: 3, bars: null };
  const html = render({ tally, mine: "b", lecturers: bars.map(({ id, name }) => ({ id, name })) });
  expect(html).toContain("Not enough votes yet · 3 votes so far");
  expect(html).toContain("Your choice: Ben Smit");
  expect(html).not.toContain("<ol");
  expect(html).not.toContain("Anna Bos");
});

it("reads 1 vote in the singular", () => {
  const html = render({ tally: { total: 1, bars: null }, mine: null });
  expect(html).toContain("1 vote so far");
  const counted = render({ tally: { total: 1, bars: [{ id: "a", name: "Anna Bos", votes: 1 }] }, mine: null });
  expect(counted).toContain("· 1 vote<");
  expect(counted).toContain(" vote</span>");
});

it("sets data-fit to the number of bars and caps it at 11", () => {
  const many = (n: number): BestLecturerTally => ({
    total: 9,
    bars: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, name: `Lecturer ${i}`, votes: i })),
  });
  expect(render({ tally: many(8), mine: null })).toContain('data-fit="8"');
  expect(render({ tally: many(11), mine: null })).toContain('data-fit="11"');
  expect(render({ tally: many(14), mine: null })).toContain('data-fit="11"');
});

it("hides the bars from assistive technology and scales them to the largest count", () => {
  const html = render({ tally: { total: 7, bars }, mine: null });
  expect(html.match(/aria-hidden="true"/g)).toHaveLength(3);
  expect(html).toContain("--share:1");
  expect(html).toContain("--share:0");
});
