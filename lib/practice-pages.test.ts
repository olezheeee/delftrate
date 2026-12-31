import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { practiceFor, scanMark } from "./practice";

// The pages that share one engine (public/practice/engine): the course is data, course.json and q/*.json.
const PUBLIC = join(import.meta.dirname, "../public");
const PRACTICE = join(PUBLIC, "practice");

type Field = { k: string; o?: string[]; c?: unknown; v?: unknown; pts?: [string, number][] };
type Question = { id: string; l: string; type: string; q: string; F: Field[]; h: string };
type Paper = { secs: { qs: { n: string; p: number; type: string; F: Field[] }[] }[] };

const read = (...path: string[]) => JSON.parse(readFileSync(join(...path), "utf8"));

// What the page needs to check an answer.
function checkable(field: Field): boolean {
  if (field.k === "mc") return field.o!.length > 1 && new Set(field.o).size === field.o!.length;
  if (field.k === "tf") return typeof field.c === "boolean";
  if (field.k === "multi") return (field.c as number[]).every((i) => i < field.o!.length);
  if (field.k === "num") return Number.isFinite(field.v);
  if (field.k === "expr") return typeof field.v === "string";
  return field.k === "self" && field.pts!.every(([text, points]) => text !== "" && points > 0);
}

describe.each(["AE1108-I", "AE1110-II", "AE1130-II"])("the practice page of %s", (code) => {
  const page = practiceFor(code, null)!;
  const folder = join(PUBLIC, page.href, "..");
  const course = read(folder, "course.json");
  const types = new Set(course.types.map((type: { id: string }) => type.id));
  const topics = new Set(course.topics.map((topic: { id: string }) => topic.id));

  it("has the topics, questions and exams its tile promises", () => {
    expect(course.code).toBe(code);
    expect(scanMark(course.key)).not.toBeNull();
    expect(course.topics).toHaveLength(page.topics);
    const banks = course.topics.map((topic: { id: string }) => read(folder, "q", `${topic.id}.json`).length);
    expect(banks.reduce((a: number, b: number) => a + b, 0)).toBeGreaterThan(page.questions);
    expect(read(folder, "q/exam.json").mock).toHaveLength(page.exams);
  });

  it("can check every question", () => {
    const seen = new Set<string>();
    for (const { id } of course.topics)
      for (const question of read(folder, "q", `${id}.json`) as Question[]) {
        expect(seen.has(question.id), question.id).toBe(false);
        seen.add(question.id);
        expect(types.has(question.type) && question.F.length > 0 && question.F.every(checkable), question.id).toBe(true);
      }
    for (const paper of read(folder, "q/exam.json").mock as Paper[]) {
      const questions = paper.secs.flatMap((section) => section.qs);
      for (const question of questions) expect(types.has(question.type) && question.F.every(checkable), question.n).toBe(true);
      expect(questions.reduce((sum, question) => sum + question.p, 0)).toBeCloseTo(course.exam.points, 5);
    }
  });

  // Approved for the live site (content/resources/README.md): the real papers and the lecture slides, in s/.
  it("has its past exam questions, real papers and lecture slides, with every picture they name", () => {
    expect(readdirSync(folder).filter((name) => !/^prof[12]\.webp$/.test(name)).sort()).toEqual(["course.json", "figs.js", "index.html", "q", "s"]);
    const past = read(folder, "s/past.json");
    expect(past.past.length).toBeGreaterThan(0);
    expect(past.real.length).toBeGreaterThan(0);
    for (const question of past.past) expect(topics.has(question.topic) && types.has(question.type), question.id).toBe(true);
    const decks = readdirSync(join(folder, "s")).filter((name) => name.endsWith(".json") && name !== "past.json" && name !== "rec.json");
    expect(decks.length).toBeGreaterThan(0);
    for (const deck of decks) {
      expect(topics.has(deck.slice(0, -5)), deck).toBe(true);
      for (const [, , picture] of read(folder, "s", deck) as [number, string, string][]) expect(existsSync(join(folder, picture)), picture).toBe(true);
    }
    for (const [picture] of readFileSync(join(folder, "s/past.json"), "utf8").matchAll(/s\/[\w./-]+\.(?:webp|png)/g))
      expect(existsSync(join(folder, picture)), picture).toBe(true);
  });

  it("has a picture of each lecturer who is scanned", () => {
    const pictures = readdirSync(folder).filter((name) => name.startsWith("prof"));
    expect(pictures).toHaveLength(course.profs ?? 1);
  });

  it("finds its styles and scripts", () => {
    const html = readFileSync(join(folder, "index.html"), "utf8");
    for (const [, file] of html.matchAll(/(?:src|href)="(\.\.[^"]+)"/g)) expect(existsSync(join(folder, file)), file).toBe(true);
    expect(html).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)="https?:/);
  });
});

// The pictures and the player of the videos come from YouTube, on the Videos tab only.
it("loads nothing from another site but the videos", () => {
  const sites = new Set<string>();
  for (const file of ["practice.js", "practice.css"])
    for (const [, site] of readFileSync(join(PRACTICE, "engine", file), "utf8").matchAll(/https?:\/\/([\w.-]+)/g)) sites.add(site);
  sites.delete("www.w3.org");
  expect([...sites].sort()).toEqual(["i.ytimg.com", "www.youtube-nocookie.com", "www.youtube.com"]);
});

// The engine is a page script, so the two functions that read a typed number are taken out of its text.
describe("a number typed as an answer", () => {
  const source = readFileSync(join(PRACTICE, "engine", "practice.js"), "utf8");
  const code = /\nconst toNum=[\s\S]*?\nconst okNum=.*\n/.exec(source)![0];
  type Num = { v: number; tol?: number; abs?: number; alt?: number[] };
  const { toNum, okNum } = new Function("CK", `${code}return {toNum,okNum}`)({
    parse() {
      throw new Error("not a formula");
    },
  }) as { toNum: (typed: string, decimal?: boolean) => number; okNum: (field: Num, value: number) => boolean };
  // As judge does: right when either reading of a comma is.
  const right = (v: number, typed: string) => okNum({ v }, toNum(typed)) || okNum({ v }, toNum(typed, true));

  it("is read with a decimal comma or a decimal point", () => {
    expect(toNum("3,49")).toBe(3.49);
    expect(toNum("3.49 m/s")).toBe(3.49);
    expect(toNum("0,125")).toBe(0.125);
    expect(toNum("-0,002 m")).toBe(-0.002);
    expect(toNum("1.2e5")).toBe(120000);
  });

  it("is read with commas or spaces between thousands", () => {
    expect(toNum("1,234")).toBe(1234);
    expect(toNum("1,234,567")).toBe(1234567);
    expect(toNum("1,234.5")).toBe(1234.5);
    expect(toNum("12 500 N")).toBe(12500);
    expect(toNum("1,234,567", true)).toBe(1234567);
    expect(toNum("1,234.5", true)).toBe(1234.5);
  });

  it("is right in either reading of one comma before three digits", () => {
    expect(right(0.125, "0,125")).toBe(true);
    expect(right(-3.142, "-3,142")).toBe(true);
    expect(right(3.142, "3,142 rad")).toBe(true);
    expect(right(3142, "3,142")).toBe(true);
    expect(right(1234, "1,234 N")).toBe(true);
    expect(right(125, "0,125")).toBe(false);
    expect(right(3.142, "3,542")).toBe(false);
    expect(right(1.234567, "1,234,567")).toBe(false);
  });
});

it("has the real papers and the lecture slides of Calculus 1B", () => {
  const folder = join(PUBLIC, practiceFor("WI1421LR", "calculus-1b")!.href, "..");
  const past = read(folder, "s/past.json");
  expect(past.past.length).toBeGreaterThan(0);
  expect(past.real.length).toBeGreaterThan(0);
  expect(readdirSync(join(folder, "s")).filter((name) => /^l\d+\.json$/.test(name)).length).toBeGreaterThan(0);
});

it("knows a whole course and a part apart", () => {
  expect(practiceFor("WI1421LR", null)).toBeNull();
  expect(practiceFor("AE1130-II", "dynamics")).toBeNull();
  expect(scanMark("constructor")).toBeNull();
});
