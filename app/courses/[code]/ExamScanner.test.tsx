// The scanner starts closed: only the button, no photo, progress bar or Scan again.
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ExamScanner } from "./ExamScanner";

const html = renderToStaticMarkup(<ExamScanner />).replace(/<!-- -->/g, "");

it("starts with only the closed button", () => {
  expect(html).toContain("<button");
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain("Analyze professor for upcoming exam");
  expect(html).not.toContain("<img");
  expect(html).not.toContain('role="progressbar"');
  expect(html).not.toContain("Scan again");
});
