import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const ROOT = join(import.meta.dirname, "../content/resources");
const knowledge = (code: string) => JSON.parse(readFileSync(join(ROOT, code, "knowledge.json"), "utf8"));

afterEach(() => {
  vi.doUnmock("@/content/resources/AE1110-I/exams.json");
  vi.resetModules();
  vi.restoreAllMocks();
});

it("gives the knowledge booklet alone for a course with no exams.json", async () => {
  const { getCourseMaterial } = await import("./resources-data");
  const material = await getCourseMaterial("AE1110-II");
  expect(material.knowledge).toEqual(knowledge("AE1110-II"));
  expect(material.exams).toBeNull();
});

// Alone, the knowledge booklet would tell students that no past papers were summarised.
it("gives neither booklet when exams.json is there but not valid", async () => {
  vi.doMock("@/content/resources/AE1110-I/exams.json", () => ({ default: { course: "AE1110-I" } }));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { getCourseMaterial } = await import("./resources-data");
  const material = await getCourseMaterial("AE1110-I");
  expect(material.knowledge).toBeNull();
  expect(material.exams).toBeNull();
});
