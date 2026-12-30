// Reads the study material of a course from content/resources/<CODE>/.
//
// The files are part of the build: the bundler takes every JSON file in that folder along,
// and import() picks the one of the course that was asked for. Nothing is read from disk at
// request time, so this works the same on a laptop and where the site is hosted.
import { practiceFor } from "./practice";
import {
  crossCheck,
  crossCheckPart,
  isCourseCode,
  isPartSlug,
  parseBookletParts,
  parseExamBooklet,
  parseKnowledgeBooklet,
  parseResources,
  type BookletPart,
  type CourseResources,
  type ExamBooklet,
  type KnowledgeBooklet,
} from "./resources";

export type CourseMaterial = {
  resources: CourseResources | null;
  knowledge: KnowledgeBooklet | null;
  exams: ExamBooklet | null;
  // A pair of booklets per part, in the order of parts.json. [] for a course with one pair.
  parts: PartMaterial[];
};

// `knowledge` is null only for a part that has a practice page and no booklets.
export type PartMaterial = BookletPart & { knowledge: KnowledgeBooklet | null; exams: ExamBooklet | null };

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

// Where the files come from. Each import() names its file in the template itself, so that the
// bundler can see which files may be asked for; the code and the slug are the only variables.
// The reading below takes the source as an argument so that a test can give it other files.
export type MaterialSource = {
  resources: () => Promise<{ default: unknown }>;
  manifest: () => Promise<{ default: unknown }>;
  knowledge: () => Promise<{ default: unknown }>;
  exams: () => Promise<{ default: unknown }>;
  partKnowledge: (slug: string) => Promise<{ default: unknown }>;
  partExams: (slug: string) => Promise<{ default: unknown }>;
};

async function loadPart(code: string, part: BookletPart, source: MaterialSource): Promise<PartMaterial | null> {
  // The slug ends up in a file path: parts.json is checked, and this is the second lock.
  if (!isPartSlug(part.slug)) return null;
  const where = `${code}/${part.slug}`;
  const [knowledge, exams] = await Promise.all([
    load(`${where}/knowledge.json`, () => source.partKnowledge(part.slug), parseKnowledgeBooklet),
    load(`${where}/exams.json`, () => source.partExams(part.slug), parseExamBooklet),
  ]);
  if (knowledge === null) {
    if (exams === null && practiceFor(code, part.slug)) return { ...part, knowledge: null, exams: null };
    console.error(`Study material: ${where}/knowledge.json is missing.`);
    return null;
  }
  if (knowledge === INVALID || exams === INVALID) return null;
  const problems = crossCheckPart(code, part, knowledge, exams);
  if (problems.length > 0) {
    console.error(`Study material: ${where} is left out.`, problems);
    return null;
  }
  return { ...part, knowledge, exams };
}

export async function readCourseMaterial(code: string, source: MaterialSource): Promise<CourseMaterial> {
  const [read, manifestRead] = await Promise.all([
    load(`${code}/resources.json`, source.resources, parseResources),
    load(`${code}/parts.json`, source.manifest, parseBookletParts),
  ]);
  const resources = valid(read);
  const manifest = valid(manifestRead);
  const own = resources?.course === code ? resources : null;

  if (manifest && manifest.course === code) {
    const loaded = await Promise.all(manifest.parts.map((part) => loadPart(code, part, source)));
    return {
      resources: own,
      knowledge: null,
      exams: null,
      parts: loaded.filter((part): part is PartMaterial => part !== null),
    };
  }
  if (manifest) console.error(`Study material: ${code}/parts.json is for ${manifest.course}.`);

  const [knowledge, examsRead] = await Promise.all([
    load(`${code}/knowledge.json`, source.knowledge, parseKnowledgeBooklet),
    load(`${code}/exams.json`, source.exams, parseExamBooklet),
  ]);
  const exams = valid(examsRead);
  // A booklet filed under the wrong course is not shown. Nor is the knowledge booklet when the
  // exam booklet is there but cannot be read: alone, the page would say no past papers were
  // uploaded.
  const sound =
    knowledge !== INVALID && examsRead !== INVALID && crossCheck(code, knowledge, exams).length === 0;
  return {
    resources: own,
    knowledge: sound ? valid(knowledge) : null,
    exams: sound ? exams : null,
    parts: [],
  };
}

export async function getCourseMaterial(code: string): Promise<CourseMaterial> {
  // The code comes from the address bar and ends up in a file path: only a plain course
  // code may pass.
  if (!isCourseCode(code)) return { resources: null, knowledge: null, exams: null, parts: [] };
  return readCourseMaterial(code, {
    resources: () => import(`@/content/resources/${code}/resources.json`),
    manifest: () => import(`@/content/resources/${code}/parts.json`),
    knowledge: () => import(`@/content/resources/${code}/knowledge.json`),
    exams: () => import(`@/content/resources/${code}/exams.json`),
    partKnowledge: (slug) => import(`@/content/resources/${code}/${slug}/knowledge.json`),
    partExams: (slug) => import(`@/content/resources/${code}/${slug}/exams.json`),
  });
}
