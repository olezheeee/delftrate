import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = join(import.meta.dirname, "../content/resources");
const knowledge = (code: string) => JSON.parse(readFileSync(join(ROOT, code, "knowledge.json"), "utf8"));

afterEach(() => {
  vi.doUnmock("@/content/resources/AE1111-I/exams.json");
  vi.resetModules();
  vi.restoreAllMocks();
});

it("gives the knowledge booklet alone for a course with no exams.json", async () => {
  const { getCourseMaterial } = await import("./resources-data");
  const material = await getCourseMaterial("AE1222-II");
  expect(material.knowledge).toEqual(knowledge("AE1222-II"));
  expect(material.exams).toBeNull();
});

// Alone, the knowledge booklet would tell students that no past papers were summarised.
it("gives neither booklet when exams.json is there but not valid", async () => {
  vi.doMock("@/content/resources/AE1111-I/exams.json", () => ({ default: { course: "AE1111-I" } }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { getCourseMaterial } = await import("./resources-data");
  const material = await getCourseMaterial("AE1111-I");
  expect(material.knowledge).toBeNull();
  expect(material.exams).toBeNull();
});

// Booklets per part. The reading takes its files as an argument, so these do not depend on
// any course's content.
const knowledgeOf = (title: string) => ({ ...knowledge("AE1111-I"), course: "ZZ100", title });
const examsOf = (title: string) =>
  ({ ...JSON.parse(readFileSync(join(ROOT, "AE1111-I", "exams.json"), "utf8")), course: "ZZ100", title });
const MANIFEST = {
  course: "ZZ100",
  parts: [
    { slug: "part-a", name: "Part A" },
    { slug: "part-b", name: "Part B" },
    { slug: "part-c", name: "Part C" },
  ],
};

// A source with the given files; every other file is missing, as an import that fails.
function source(files: Record<string, unknown>) {
  const asked: string[] = [];
  const get = (name: string) => {
    asked.push(name);
    return name in files ? Promise.resolve({ default: files[name] }) : Promise.reject(new Error("missing"));
  };
  return {
    asked,
    source: {
      resources: () => get("resources"),
      manifest: () => get("parts"),
      knowledge: () => get("knowledge"),
      exams: () => get("exams"),
      partKnowledge: (slug: string) => get(`${slug}/knowledge`),
      partExams: (slug: string) => get(`${slug}/exams`),
    },
  };
}

describe("booklets per part", () => {
  it("loads the parts in the order of parts.json, and leaves the top-level pair empty", async () => {
    const { source: files, asked } = source({
      parts: { ...MANIFEST, parts: [MANIFEST.parts[1], MANIFEST.parts[0]] },
      "part-a/knowledge": knowledgeOf("Calculus, Part A"),
      "part-a/exams": examsOf("Calculus, Part A"),
      "part-b/knowledge": knowledgeOf("Calculus, Part B"),
      // A top-level pair beside the manifest is not read.
      knowledge: knowledgeOf("Calculus"),
    });
    const { readCourseMaterial } = await import("./resources-data");
    const material = await readCourseMaterial("ZZ100", files);
    expect(material.parts.map((part) => part.slug)).toEqual(["part-b", "part-a"]);
    expect(material.parts[0].name).toBe("Part B");
    expect(material.parts[0].exams).toBeNull();
    expect(material.parts[1].exams?.title).toBe("Calculus, Part A");
    expect(material.knowledge).toBeNull();
    expect(material.exams).toBeNull();
    expect(asked).not.toContain("knowledge");
  });

  it("leaves out a part that is missing or whose title lacks its name", async () => {
    // part-b has the wrong title; part-c has no files at all.
    const { source: files } = source({
      parts: MANIFEST,
      "part-a/knowledge": knowledgeOf("Calculus, Part A"),
      "part-b/knowledge": knowledgeOf("Calculus"),
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { readCourseMaterial } = await import("./resources-data");
    const material = await readCourseMaterial("ZZ100", files);
    expect(material.parts.map((part) => part.slug)).toEqual(["part-a"]);
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("drops a part whose exams.json is there but not valid", async () => {
    const { source: files } = source({
      parts: { ...MANIFEST, parts: MANIFEST.parts.slice(0, 2) },
      "part-a/knowledge": knowledgeOf("Calculus, Part A"),
      "part-a/exams": { course: "ZZ100" },
      "part-b/knowledge": knowledgeOf("Calculus, Part B"),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { readCourseMaterial } = await import("./resources-data");
    const material = await readCourseMaterial("ZZ100", files);
    expect(material.parts.map((part) => part.slug)).toEqual(["part-b"]);
  });

  it("never imports a slug that is not a plain slug", async () => {
    const { source: files, asked } = source({
      parts: { ...MANIFEST, parts: [{ slug: "../AE1110-I", name: "Part A" }, MANIFEST.parts[1]] },
      "part-b/knowledge": knowledgeOf("Calculus, Part B"),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { readCourseMaterial } = await import("./resources-data");
    const material = await readCourseMaterial("ZZ100", files);
    // An invalid manifest is no manifest: the course falls back to its top-level pair (none here).
    expect(material.parts).toEqual([]);
    expect(asked.filter((name) => name.includes("/"))).toEqual([]);
  });

  it("ignores a manifest filed under another course", async () => {
    const { source: files, asked } = source({
      parts: { ...MANIFEST, course: "ZZ101" },
      "part-a/knowledge": knowledgeOf("Calculus, Part A"),
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { readCourseMaterial } = await import("./resources-data");
    expect((await readCourseMaterial("ZZ100", files)).parts).toEqual([]);
    expect(asked.filter((name) => name.includes("/"))).toEqual([]);
  });

  it("has no parts for a course without parts.json, and logs nothing about it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getCourseMaterial } = await import("./resources-data");
    const material = await getCourseMaterial("AE1222-II");
    expect(material.parts).toEqual([]);
    expect(material.knowledge).not.toBeNull();
    expect(error).not.toHaveBeenCalled();
  });
});

it("keeps a part that has a practice page and no booklets, and logs nothing about it", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { getCourseMaterial } = await import("./resources-data");
  const { parts } = await getCourseMaterial("WI1421LR");
  expect(parts.map((part) => [part.slug, part.knowledge !== null])).toEqual([
    ["calculus-1a", true],
    ["calculus-1b", false],
  ]);
  expect(error).not.toHaveBeenCalled();
});
