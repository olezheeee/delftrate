// The ratings of a tile mark early numbers (from fewer than 5 votes) and only those.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Ratings } from "./CourseRatings";

const render = (props: Parameters<typeof Ratings>[0]["numbers"]) =>
  renderToStaticMarkup(<Ratings numbers={props} />).replace(/<!-- -->/g, "");

const early = ' an early rating from fewer than 5 votes';

it("marks nothing without flags", () => {
  const html = render({ score: 5.4, load: 6.3, teach: 8 });
  expect(html).not.toContain("data-early");
  expect(html).not.toContain("~");
  expect(html).not.toContain("early rating");
});

it("marks an early difficulty with data-early, a ~ and the early title", () => {
  const html = render({ score: 5.4, load: 6.3, teach: 8, scoreEarly: true });
  expect(html.match(/data-early=""/g)).toHaveLength(1);
  expect(html).toContain("~5.4");
  expect(html).toContain("Difficulty: 5.4 out of 10, an early rating from fewer than 5 votes. Higher is harder.");
  expect(html).toContain('title="Subject load: 6.3 out of 10"');
});

it("says whole course in the early title of a borrowed difficulty", () => {
  const html = render({ score: 5.4, load: null, teach: null, scoreEarly: true, borrowed: true });
  expect(html).toContain("Difficulty of the whole course: 5.4 out of 10, an early rating from fewer than 5 votes. Higher is harder.");
});

it("marks early rings by their own flag", () => {
  const html = render({ score: 5.4, load: 6.3, teach: 8, loadEarly: true, teachEarly: true });
  expect(html.match(/data-early=""/g)).toHaveLength(2);
  expect(html).not.toContain("~");
  expect(html).toContain(`Subject load: 6.3 out of 10,${early}"`);
  expect(html).toContain(`Professor: 8.0 out of 10,${early}"`);
});

it("ignores a flag on a number that is not there", () => {
  const html = render({ score: null, load: null, teach: null, scoreEarly: true, loadEarly: true, teachEarly: true });
  expect(html).not.toContain("data-early");
  expect(html).not.toContain("~");
});
