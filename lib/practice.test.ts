import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { practiceFor } from "./practice";

it("gives the practice page of a part that has one", () => {
  expect(practiceFor("WI1421LR", "calculus-1b")).toEqual({
    href: "/practice/WI1421LR/calculus-1b/index.html",
    topics: 14,
    questions: 2200,
    exams: 5,
  });
});

it("gives nothing for a course or part without one", () => {
  expect(practiceFor("WI1421LR", "calculus-1a")).toBeNull();
  expect(practiceFor("AE1111-II", "calculus-1b")).toBeNull();
});

it("gives nothing for the names every object has", () => {
  for (const name of ["constructor", "__proto__"]) {
    expect(practiceFor(name, "calculus-1b")).toBeNull();
    expect(practiceFor("WI1421LR", name)).toBeNull();
    expect(practiceFor(name, name)).toBeNull();
  }
});

const FOLDER = join(import.meta.dirname, "../public/practice/WI1421LR/calculus-1b");

it("has the page the tile links to, and every picture its questions show", () => {
  expect(existsSync(join(FOLDER, "index.html"))).toBe(true);
  const exam = readFileSync(join(FOLDER, "q/exam.json"), "utf8");
  for (const [picture] of exam.matchAll(/q\/img\/\w+\.webp/g)) {
    expect(existsSync(join(FOLDER, picture)), picture).toBe(true);
  }
});

it("has every gameplay video its menu offers", () => {
  const page = readFileSync(join(FOLDER, "index.html"), "utf8");
  const names = [.../const CKS=(.*);/.exec(page)![1].matchAll(/\['(\w+)'/g)].map(([, name]) => name);
  expect(names).toEqual(["gta", "planes", "subway", "minecraft"]);
  for (const name of names)
    for (const end of ["mp4", "webp"])
      expect(existsSync(join(FOLDER, `../../vendor/cooked/${name}.${end}`)), `${name}.${end}`).toBe(true);
});

// The rule of content/resources/README.md: no exam papers, exam questions or model answers here.
it("holds only questions written for it, no past papers", () => {
  const exam = JSON.parse(readFileSync(join(FOLDER, "q/exam.json"), "utf8"));
  expect(Object.keys(exam).sort()).toEqual(["drill", "mock", "types"]);
  expect(exam.mock).toHaveLength(practiceFor("WI1421LR", "calculus-1b")!.exams);
});

// The pictures and the player of the videos come from YouTube, on the Videos tab only. www.youtube.com is a link.
// The photo of the professor scan comes from TU Delft's own site.
it("loads nothing from another site but the videos and the photo of the scan", () => {
  const page = readFileSync(join(FOLDER, "index.html"), "utf8");
  expect(page).not.toMatch(/<(?:script|link|img)[^>]+(?:src|href)="https?:/);
  const sites = new Set([...page.matchAll(/https?:\/\/([\w.-]+)/g)].map(([, site]) => site));
  sites.delete("www.w3.org");
  expect([...sites].sort()).toEqual([
    "filelist.tudelft.nl",
    "i.ytimg.com",
    "www.youtube-nocookie.com",
    "www.youtube.com",
  ]);
});

// The page finds the answer of a question by this hash of its text (the same function is in index.html).
const hash = (text: string) => {
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};

it("has an answer to check for every exam question", () => {
  const read = (file: string) => JSON.parse(readFileSync(join(FOLDER, file), "utf8"));
  const exam = read("q/exam.json");
  const keys = read("q/chk.json").exam;
  const drill = Object.values(exam.drill as Record<string, string[][]>).flat();
  const mock = (exam.mock as [number, [number, number, string, string[][]][]][]).flatMap(([, questions]) =>
    questions.flatMap(([, , , parts]) => parts),
  );
  for (const [question] of [...drill, ...mock]) expect(keys[hash(question)]?.length, question).toBeGreaterThan(0);
  expect(Object.keys(keys).length).toBeLessThanOrEqual(drill.length + mock.length);
});
