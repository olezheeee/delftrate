import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ExamList } from "./ExamList";

const html = renderToStaticMarkup(
  <ExamList
    rows={[
      { code: "A1", name: "Calculus 1B", elective: false, level: { value: 6.8, early: false, whole: true }, prepare: "/practice/x.html" },
      { code: "A2", name: "Dynamics", elective: false, level: null, prepare: null },
    ]}
  />,
);

it("links only a subject that has a preparation page", () => {
  expect(html.match(/<a /g)).toHaveLength(1);
  expect(html).toContain('href="/practice/x.html"');
  expect(html).toContain("Coming soon");
});

it("says where a number comes from, and when there is none", () => {
  expect(html).toContain("6.8");
  expect(html).toContain("A1 · rating of the whole course");
  expect(html).toContain("Not rated yet");
});
