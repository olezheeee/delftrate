// Checks every resource list and booklet in this folder. To check one course only:
//   npx vitest run content -t CSE21C
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partSlug } from "@/lib/part-pages";
import { practiceFor } from "@/lib/practice";
import { loadCourseFiles } from "@/lib/courseImport/schema";
import {
  HOURS_PER_ECTS,
  crossCheck,
  crossCheckPart,
  isCourseCode,
  markedParts,
  parseBookletParts,
  parseExamBooklet,
  parseKnowledgeBooklet,
  parseResources,
  topicStatistics,
  type BookletPart,
  type ExamBooklet,
  type KnowledgeBooklet,
} from "@/lib/resources";

const ROOT = import.meta.dirname;
const FILES = ["resources.json", "knowledge.json", "exams.json", "parts.json"];
const PART_FILES = ["knowledge.json", "exams.json"];
const courses = readdirSync(ROOT).filter((name) => statSync(join(ROOT, name)).isDirectory());

// `file` may name a file in a part's folder: "part-a/knowledge.json".
function read(code: string, file: string): unknown {
  const path = join(ROOT, code, file);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

// The parts a course lists in parts.json, or [] for a course with one pair of booklets.
function partsOf(code: string): BookletPart[] {
  const raw = read(code, "parts.json");
  return raw === undefined ? [] : parseBookletParts(raw).parts;
}

// Those with booklets: a part with a practice page may have none, and then it has no folder.
function partsWithBooklets(code: string): BookletPart[] {
  return partsOf(code).filter((part) => existsSync(join(ROOT, code, part.slug)) || !practiceFor(code, part.slug));
}

// The two booklets of a course, or of one of its parts, read and checked as the page reads
// them: nothing in a file is dropped, and the exam booklet adds up to the hours of the course.
function checkPair(code: string, folder: string, part: BookletPart | null) {
  const rawKnowledge = read(code, `${folder}knowledge.json`);
  const rawExams = read(code, `${folder}exams.json`);
  let knowledge: KnowledgeBooklet | null = null;
  let exams: ExamBooklet | null = null;
  if (rawKnowledge !== undefined) {
    knowledge = parseKnowledgeBooklet(rawKnowledge);
    expect(knowledge).toEqual(rawKnowledge);
  }
  if (rawExams !== undefined) {
    exams = parseExamBooklet(rawExams);
    expect(exams).toEqual(rawExams);
  }
  // The exam booklet needs the knowledge booklet. The other way round is allowed: a course
  // whose archive holds no past papers has no exams.json, and the page says so.
  expect(knowledge !== null || exams === null, "exams.json without knowledge.json").toBe(true);
  // A part's booklets need the knowledge booklet: the page has nothing to draw without it.
  if (part) expect(knowledge, `${folder}knowledge.json is missing`).not.toBeNull();
  expect(part ? crossCheckPart(code, part, knowledge, exams) : crossCheck(code, knowledge, exams)).toEqual([]);
  // The suggested study time divides the hours of the course and nothing else.
  if (knowledge && exams?.available) {
    const hours = topicStatistics(knowledge, exams).reduce((sum, row) => sum + (row.hours ?? 0), 0);
    expect(hours, "the suggested hours add up to the course").toBe(knowledge.ects * HOURS_PER_ECTS);
  }
}

// A highlighter that is used on everything says nothing. The booklet of what to know
// marks some things to know by heart, and neither booklet marks more than a quarter.
function checkMarks(code: string, folder: string) {
  const rawKnowledge = read(code, `${folder}knowledge.json`);
  const rawExams = read(code, `${folder}exams.json`);
  if (rawKnowledge !== undefined) {
    const knowledge = parseKnowledgeBooklet(rawKnowledge);
    const found = marked([
      ...knowledge.topics.flatMap((topic) => [...topic.know, ...topic.do, ...topic.pitfalls]),
      ...knowledge.prerequisites,
      ...knowledge.studyAdvice,
    ]);
    expect(found.marks, `${folder}knowledge.json: marks`).toBeGreaterThanOrEqual(5);
    expect(found.share, `${folder}knowledge.json: share of the text that is marked`).toBeLessThanOrEqual(0.25);
  }
  if (rawExams !== undefined) {
    const exams = parseExamBooklet(rawExams);
    const found = marked([...exams.recurring, ...exams.trends, ...exams.strategy, ...exams.pitfalls]);
    expect(found.share, `${folder}exams.json: share of the text that is marked`).toBeLessThanOrEqual(0.25);
  }
}

// How much of a set of lines is marked as "know this by heart": the number of marks, and
// their share of the characters.
function marked(lines: string[]): { marks: number; share: number } {
  const parts = lines.flatMap((line) => markedParts(line));
  const all = parts.reduce((sum, part) => sum + part.text.length, 0);
  const inMarks = parts.filter((part) => part.marked);
  return { marks: inMarks.length, share: all === 0 ? 0 : inMarks.reduce((sum, part) => sum + part.text.length, 0) / all };
}

it("has a folder per course, named by its course code", () => {
  expect(courses.length).toBeGreaterThan(0);
  for (const code of courses) expect(isCourseCode(code), code).toBe(true);
});

describe.each(courses)("%s", (code) => {
  it(`${code}: holds only the known files, and the folders parts.json lists`, () => {
    const known = [...FILES, ...partsOf(code).map((part) => part.slug)];
    expect(readdirSync(join(ROOT, code)).filter((file) => !known.includes(file))).toEqual([]);
  });

  it(`${code}: the resource list is valid`, () => {
    const raw = read(code, "resources.json");
    expect(raw, "resources.json is missing").toBeDefined();
    const resources = parseResources(raw);
    expect(resources.course).toBe(code);
    // What parseResources returns is what the page shows: nothing in the file is dropped.
    expect(resources).toEqual(raw);
  });

  it(`${code}: the booklets are valid and belong together`, () => {
    // A course with parts has a pair per part and none of its own.
    if (partsOf(code).length === 0) checkPair(code, "", null);
  });

  it(`${code}: marks what to know by heart, and not too much of it`, () => {
    if (partsOf(code).length === 0) checkMarks(code, "");
  });
});

const withParts = courses.filter((code) => existsSync(join(ROOT, code, "parts.json")));

describe.each(withParts)("%s, booklets per part", (code) => {
  const manifest = parseBookletParts(read(code, "parts.json"));
  const withBooklets = partsWithBooklets(code).map((part) => [part.slug, part] as const);

  it(`${code}: the manifest is the course's, and the course has no booklets of its own`, () => {
    expect(manifest).toEqual(read(code, "parts.json"));
    expect(manifest.course).toBe(code);
    expect(existsSync(join(ROOT, code, "knowledge.json")), "knowledge.json beside parts.json").toBe(false);
    expect(existsSync(join(ROOT, code, "exams.json")), "exams.json beside parts.json").toBe(false);
  });

  // The page finds a part by the slug of its name, so a folder named otherwise would never be found.
  it(`${code}: each slug is the slug of its part's name`, () => {
    expect(manifest.parts.every((part) => part.slug === partSlug(part.name))).toBe(true);
  });

  it.each(withBooklets)("%s: holds only its booklets", (slug) => {
    const folder = join(ROOT, code, slug);
    expect(existsSync(folder) && statSync(folder).isDirectory(), `${slug}/ is missing`).toBe(true);
    expect(readdirSync(folder).filter((file) => !PART_FILES.includes(file))).toEqual([]);
  });

  it.each(withBooklets)("%s: the booklets are valid and belong together", (slug, part) => {
    checkPair(code, `${slug}/`, part);
  });

  it.each(withBooklets)("%s: marks what to know by heart, and not too much of it", (slug) => {
    checkMarks(code, `${slug}/`);
  });

  // The names the page shows are the names of the parts in data/courses, in the same order.
  it(`${code}: the part names are the course's part names in data/courses`, () => {
    const course = loadCourseFiles().courses.find((found) => found.code === code);
    expect(course, `${code} is not in data/courses`).toBeDefined();
    expect(manifest.parts.map((part) => part.name)).toEqual(course!.parts.map((part) => part.name));
  });
});
