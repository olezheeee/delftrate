// The part choice of the rating dialog when some parts have not finished yet.
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { CoursePart } from "@/lib/course-parts";
import { PartColumns } from "./PartColumns";

const part = (id: string, name: string, quarter: number): CoursePart => ({
  id,
  name,
  quarter,
  lecturers: [],
  everyLecturer: true,
  votes: 0,
  averages: null,
  early: null,
  load: null,
});
const parts = [part("a", "Calculus 1A", 1), part("b", "Calculus 1B", 2)];
const none = () => () => {};

const render = (props: Partial<Parameters<typeof PartColumns>[0]> = {}) =>
  renderToStaticMarkup(
    <PartColumns parts={parts} chosen={new Set()} onToggle={() => {}} closed={{}} rating={{}} onRate={none} {...props} />,
  ).replace(/<!-- -->/g, "");

// Every button element in the tree the component returns, so a click can be tried without a browser.
function buttons(node: ReactNode): ReactElement<{ disabled?: boolean; onClick?: () => void; children?: ReactNode }>[] {
  if (!isValidElement(node)) return Array.isArray(node) ? node.flatMap(buttons) : [];
  const element = node as ReactElement<{ children?: ReactNode }>;
  const own = element.type === "button" ? [element as ReactElement<{ disabled?: boolean; onClick?: () => void }>] : [];
  return [...own, ...buttons(element.props.children)];
}

it("shows a closed part as a disabled button with the day it opens", () => {
  const html = render({ closed: { b: "2027-01-30" } });
  expect(html).toContain("Q2 · from 30 January");
  const b = html.slice(html.indexOf("Calculus 1B") - 200, html.indexOf("Calculus 1B"));
  expect(b).toContain("disabled");
  expect(html.match(/disabled/g)).toHaveLength(1);
  expect(html).toContain("A part can be rated from the day after its exam week.");
});

it("says not yet when the day a closed part opens is not known", () => {
  expect(render({ closed: { b: null } })).toContain("Q2 · not yet");
});

it("shows no sliders for a closed part, even if it is in the choice", () => {
  const html = render({ closed: { b: "2027-01-30" }, chosen: new Set(["b"]) });
  expect(html).not.toContain("rate-part-b");
  expect(html).toContain("Choose the parts you took to rate them.");
});

it("shows sliders for a chosen open part next to a closed one", () => {
  const html = render({ closed: { b: "2027-01-30" }, chosen: new Set(["a"]) });
  expect(html).toContain("rate-part-a-difficulty");
  expect(html).not.toContain("rate-part-b");
});

it("does not toggle a closed part when it is clicked, but toggles an open one", () => {
  const onToggle = vi.fn();
  const tree = PartColumns({ parts, chosen: new Set(), onToggle, closed: { b: "2027-01-30" }, rating: {}, onRate: none });
  const [open, closed] = buttons(tree).filter((button) => typeof button.props.onClick !== "undefined" || button.props.disabled);
  open.props.onClick?.();
  expect(onToggle).toHaveBeenCalledExactlyOnceWith("a");
  expect(closed.props.disabled).toBe(true);
  expect(closed.props.onClick).toBeUndefined();
});

it("renders every part as before when none is closed", () => {
  const html = render();
  expect(html).not.toContain("disabled");
  expect(html).toContain("Q1");
  expect(html).not.toContain("from");
  expect(html).not.toContain("exam week");
});
