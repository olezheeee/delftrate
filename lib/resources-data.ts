// Reads the study material of a course from content/resources/<CODE>/.
//
// The files are part of the build: the bundler takes every JSON file in that folder along,
// and import() picks the one of the course that was asked for. Nothing is read from disk at
// request time, so this works the same on a laptop and where the site is hosted.
import {
  crossCheck,
  isCourseCode,
  parseExamBooklet,
  parseKnowledgeBooklet,
  parseResources,
  type CourseResources,
  type ExamBooklet,
  type KnowledgeBooklet,
} from "./resources";

export type CourseMaterial = {
  resources: CourseResources | null;
  knowledge: KnowledgeBooklet | null;
  exams: ExamBooklet | null;
};

// A course without the file (a course with no folder yet, for one) is the usual case, not an
// error: the import fails and the answer is null. A file that is there but not valid is
// INVALID, which is not the same: a course with no exams.json has no past papers.
const INVALID = Symbol("invalid");

async function load<T>(file: string, importing: () => Promise<{ default: unknown }>, parse: (value: unknown) => T) {
  let raw: unknown;
  try {
    raw = (await importing()).default;
  } catch {
    return null;
  }
  try {
    return parse(raw);
  } catch (error) {
    // The test in content/resources/ keeps this from happening. If it does, the course card
    // still works, without the part that could not be read.
    console.error(`Study material: ${file} is not valid.`, error);
    return INVALID;
  }
}

const valid = <T>(value: T | null | typeof INVALID): T | null => (value === INVALID ? null : value);

export async function getCourseMaterial(code: string): Promise<CourseMaterial> {
  // The code comes from the address bar and ends up in a file path: only a plain course
  // code may pass.
  if (!isCourseCode(code)) return { resources: null, knowledge: null, exams: null };

  const [read, knowledge, examsRead] = await Promise.all([
    load(`${code}/resources.json`, () => import(`@/content/resources/${code}/resources.json`), parseResources),
    load(`${code}/knowledge.json`, () => import(`@/content/resources/${code}/knowledge.json`), parseKnowledgeBooklet),
    load(`${code}/exams.json`, () => import(`@/content/resources/${code}/exams.json`), parseExamBooklet),
  ]);
  const resources = valid(read);
  const exams = valid(examsRead);
  // A booklet filed under the wrong course is not shown. Nor is the knowledge booklet when the
  // exam booklet is there but cannot be read: alone, the page would say no past papers were
  // uploaded.
  const sound =
    knowledge !== INVALID && examsRead !== INVALID && crossCheck(code, knowledge, exams).length === 0;
  return {
    resources: resources?.course === code ? resources : null,
    knowledge: sound ? valid(knowledge) : null,
    exams: sound ? exams : null,
  };
}
