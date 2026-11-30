// Format and validator for the hand-compiled course files in data/courses.
// This file is also run directly by Node's type stripping, so it uses only
// erasable TypeScript and imports only from node: built-ins.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const PROGRAMMES = ["AE", "CSE"] as const;
export type ProgrammeId = (typeof PROGRAMMES)[number];
export const YEARS = [1, 2, 3] as const;

export interface Course {
  code: string;
  name: string;
  programme: ProgrammeId;
  year: number;
  quarters: number[]; // sorted, unique, 1-4
  firstCohort?: number; // first academic year whose new students take it; absent = every cohort
  // The old course this one replaced; only with firstCohort. name is only set when it differs from
  // this course's name, elective only when the old course was an elective.
  previously?: { code: string; year: number; quarters: number[]; name?: string; elective?: true };
  elective?: boolean; // absent = not an elective; an elective may have no quarters yet
  taughtInParallel?: boolean; // absent = not taught in parallel
  professors: string[]; // normalised, unique, in file order
  parts: CoursePart[]; // [] when the file has no parts; otherwise in file order
}

// A copy of PAGES_ACROSS_QUARTERS and partsHaveOwnPages in lib/part-pages.ts, because this file may only import
// node: built-ins. Keep the two the same: lib/courseImport/schema.test.ts checks that they agree.
export const PAGES_ACROSS_QUARTERS: ReadonlySet<string> = new Set(["WI1421LR"]);

// Whether a course's parts have a page each: at least 2 parts, all in one quarter or the code in the list above.
export function partsHaveOwnPages(code: string, parts: readonly { quarter: number }[]): boolean {
  if (parts.length < 2) return false;
  return parts.every((part) => part.quarter === parts[0].quarter) || PAGES_ACROSS_QUARTERS.has(code);
}

export interface CoursePart {
  name: string; // normalised
  quarter: number; // 1-4, one of the course's quarters
  professors: string[]; // normalised, unique, in file order, each also in the course's professors
}

// A course of the old curriculum that is not a course of this file. Without now it is gone (shown
// on the old calendar but never rated); with now it was merged into that course and is rated
// through it. Never imported into the database.
export interface OldCourse {
  code: string;
  name: string; // normalised
  programme: ProgrammeId;
  year: number;
  quarters: number[]; // sorted, unique, 1-4; empty only for an elective
  elective?: true;
  now?: string; // code of a course in the same file that has firstCohort
}

export interface ValidationResult {
  courses: Course[];
  oldCourses: OldCourse[];
  errors: string[];
}

const FILE_KEYS = ["programme", "academicYear", "courses", "oldCourses"];
const COURSE_KEYS = ["code", "name", "year", "quarters", "professors", "firstCohort", "previously", "elective", "taughtInParallel", "parts"];
const PREVIOUS_KEYS = ["code", "year", "quarters", "name", "elective"];
const OLD_COURSE_KEYS = ["code", "name", "year", "quarters", "elective", "now"];
const PART_KEYS = ["name", "quarter", "professors"];
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// NFC first: the same accented name pasted from a PDF or a Mac can arrive in a decomposed
// form, and the loader matches professors on the exact string.
function normalise(text: string): string {
  return text.normalize("NFC").trim().replace(/\s+/g, " ");
}

// The code as written, trimmed, or "" when it is not a string. Shared by the course check
// and the duplicate-code check so the two can never disagree.
function trimmedCode(raw: unknown): string {
  return isRecord(raw) && typeof raw.code === "string" ? raw.code.trim() : "";
}

function isProgramme(value: unknown): value is ProgrammeId {
  return (PROGRAMMES as readonly unknown[]).includes(value);
}

function describeList(values: readonly number[]): string {
  const head = values.slice(0, -1).join(", ");
  return head ? `${head} or ${values[values.length - 1]}` : String(values[0]);
}

// A list of quarters, sorted. Returns [] and reports when it is wrong (or empty, unless allowed).
function checkQuarters(
  raw: unknown,
  name: string,
  allowEmpty: boolean,
  fail: (message: string) => void,
): number[] {
  if (!Array.isArray(raw) || (raw.length === 0 && !allowEmpty)) {
    fail(`${name} must be a non-empty array of 1, 2, 3 or 4`);
  } else if (!raw.every((q) => Number.isInteger(q) && q >= 1 && q <= 4)) {
    fail(`${name} must only contain the integers 1, 2, 3 or 4`);
  } else if (new Set(raw).size !== raw.length) {
    fail(`${name} must not contain duplicates`);
  } else {
    return [...(raw as number[])].sort((a, b) => a - b);
  }
  return [];
}

// Validate one course. Returns the course, or null when errors were pushed.
function validateCourse(
  raw: unknown,
  where: string,
  programme: ProgrammeId | null,
  errors: string[],
): Course | null {
  if (!isRecord(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  const before = errors.length;
  const codeText = trimmedCode(raw);
  const label = `${where}${codeText ? ` (${codeText})` : ""}`;
  const fail = (message: string) => errors.push(`${label}: ${message}`);

  for (const key of Object.keys(raw)) {
    if (!COURSE_KEYS.includes(key)) {
      fail(`unknown key "${key}" (allowed: ${COURSE_KEYS.join(", ")})`);
    }
  }

  let code = "";
  if (typeof raw.code !== "string") {
    fail("code must be a string");
  } else if (codeText === "") {
    fail("code must not be empty");
  } else if (!CODE_PATTERN.test(codeText)) {
    fail("code must use only uppercase letters, digits and hyphens");
  } else {
    code = codeText;
  }

  let name = "";
  if (typeof raw.name !== "string" || raw.name.trim() === "") {
    fail("name must be a non-empty string");
  } else {
    name = normalise(raw.name);
  }

  let year = 0;
  if (
    typeof raw.year !== "number" ||
    !(YEARS as readonly number[]).includes(raw.year)
  ) {
    fail(`year must be ${describeList(YEARS)}`);
  } else {
    year = raw.year;
  }

  const elective = raw.elective === true;
  if (raw.elective !== undefined && typeof raw.elective !== "boolean") {
    fail("elective must be true or false");
  }

  const taughtInParallel = raw.taughtInParallel === true;
  if (raw.taughtInParallel !== undefined && typeof raw.taughtInParallel !== "boolean") {
    fail("taughtInParallel must be true or false");
  }

  // Whether the course's own quarters and professors are valid. When they are not, the
  // parts are not compared with them, so one mistake is not reported again on every part.
  // Electives may have no quarters yet; every other course needs at least one.
  const beforeQuarters = errors.length;
  const quarters = checkQuarters(raw.quarters, "quarters", elective, fail);
  const quartersOk = errors.length === beforeQuarters;

  let firstCohort: number | undefined;
  if (raw.firstCohort !== undefined) {
    const f = raw.firstCohort;
    if (typeof f !== "number" || !Number.isInteger(f) || f < 2000 || f > 2100) {
      fail("firstCohort must be a whole year between 2000 and 2100");
    } else {
      firstCohort = f;
    }
  }

  let previously: Course["previously"];
  if (raw.previously !== undefined) {
    const p = raw.previously;
    if (firstCohort === undefined) {
      fail("previously can only be used together with firstCohort");
    } else if (!isRecord(p)) {
      fail("previously must be an object with code, year and quarters (and optionally name and elective)");
    } else {
      for (const key of Object.keys(p)) {
        if (!PREVIOUS_KEYS.includes(key)) {
          fail(`previously: unknown key "${key}" (allowed: ${PREVIOUS_KEYS.join(", ")})`);
        }
      }
      const pCode = typeof p.code === "string" ? p.code.trim() : "";
      if (!CODE_PATTERN.test(pCode)) {
        fail("previously.code must use only uppercase letters, digits and hyphens");
      }
      const pYearOk = typeof p.year === "number" && (YEARS as readonly number[]).includes(p.year);
      if (!pYearOk) fail(`previously.year must be ${describeList(YEARS)}`);
      const pQuarters = checkQuarters(p.quarters, "previously.quarters", false, fail);
      let pName: string | undefined;
      if (p.name !== undefined) {
        if (typeof p.name !== "string" || p.name.trim() === "") {
          fail("previously.name must be a non-empty string");
        } else if (name !== "" && normalise(p.name) === name) {
          fail("previously.name must differ from the course's name (leave it out when the name did not change)");
        } else {
          pName = normalise(p.name);
        }
      }
      let pElective = false;
      if (p.elective !== undefined) {
        if (typeof p.elective !== "boolean") fail("previously.elective must be true or false");
        else pElective = p.elective;
      }
      const pNameOk = p.name === undefined || pName !== undefined;
      const pElectiveOk = p.elective === undefined || typeof p.elective === "boolean";
      if (CODE_PATTERN.test(pCode) && pYearOk && pQuarters.length > 0 && pNameOk && pElectiveOk) {
        previously = { code: pCode, year: p.year as number, quarters: pQuarters };
        if (pName !== undefined) previously.name = pName;
        if (pElective) previously.elective = true;
      }
    }
  }

  const beforeProfessors = errors.length;
  const professors: string[] = [];
  // An elective may have no lecturers yet; every other course needs at least one.
  if (!Array.isArray(raw.professors) || (raw.professors.length === 0 && !elective)) {
    fail("professors must be a non-empty array of names");
  } else {
    const seen = new Set<string>();
    raw.professors.forEach((p: unknown, i: number) => {
      if (typeof p !== "string" || p.trim() === "") {
        fail(`professors[${i}] must be a non-empty string`);
        return;
      }
      const clean = normalise(p);
      if (seen.has(clean)) {
        fail(`professor "${clean}" is listed more than once`);
        return;
      }
      seen.add(clean);
      professors.push(clean);
    });
  }

  const courseProfessorsOk = errors.length === beforeProfessors;

  const parts: CoursePart[] = [];
  if (raw.parts !== undefined) {
    if (!Array.isArray(raw.parts) || raw.parts.length < 2) {
      fail(
        "parts must be an array of at least 2 parts (a course with one part is just the course; leave parts out)",
      );
    } else {
      const seenNames = new Set<string>();
      raw.parts.forEach((rawPart: unknown, i: number) => {
        const partLabel = `part #${i + 1}`;
        if (!isRecord(rawPart)) {
          errors.push(`${label}, ${partLabel}: must be an object`);
          return;
        }
        let at = partLabel;
        const partFail = (message: string) => errors.push(`${label}, ${at}: ${message}`);

        let partName = "";
        if (typeof rawPart.name !== "string" || rawPart.name.trim() === "") {
          partFail("name must be a non-empty string");
        } else {
          partName = normalise(rawPart.name);
          at = `${partLabel} ("${partName}")`;
          const key = partName.toLowerCase();
          if (seenNames.has(key)) {
            partFail(
              `name "${partName}" is used more than once in this course (names are compared without regard to capitals)`,
            );
            partName = "";
          } else {
            seenNames.add(key);
          }
        }

        for (const key of Object.keys(rawPart)) {
          if (!PART_KEYS.includes(key)) {
            partFail(`unknown key "${key}" (allowed: ${PART_KEYS.join(", ")})`);
          }
        }

        let partQuarter = 0;
        if (
          typeof rawPart.quarter !== "number" ||
          !Number.isInteger(rawPart.quarter)
        ) {
          partFail("quarter must be an integer");
        } else if (quartersOk && !quarters.includes(rawPart.quarter)) {
          partFail(
            `quarter must be one of the course's quarters (${quarters.join(", ")})`,
          );
        } else {
          partQuarter = rawPart.quarter;
        }

        const partProfessors: string[] = [];
        let professorsOk = true;
        if (!Array.isArray(rawPart.professors) || rawPart.professors.length === 0) {
          partFail("professors must be a non-empty array of names");
          professorsOk = false;
        } else {
          const seen = new Set<string>();
          rawPart.professors.forEach((p: unknown, j: number) => {
            if (typeof p !== "string" || p.trim() === "") {
              partFail(`professors[${j}] must be a non-empty string`);
              professorsOk = false;
              return;
            }
            const clean = normalise(p);
            if (seen.has(clean)) {
              partFail(`professor "${clean}" is listed more than once`);
              professorsOk = false;
              return;
            }
            seen.add(clean);
            if (courseProfessorsOk && !professors.includes(clean)) {
              partFail(
                `professor "${clean}" is not in the course's professors; add them to the course's professors list too`,
              );
              professorsOk = false;
              return;
            }
            partProfessors.push(clean);
          });
        }

        if (partName !== "" && partQuarter !== 0 && professorsOk) {
          parts.push({
            name: partName,
            quarter: partQuarter,
            professors: partProfessors,
          });
        }
      });
    }
  }

  // Every part listed made it through validation. A dropped part would make the checks below judge a
  // course that is not the one in the file.
  const partsOk = raw.parts === undefined || (Array.isArray(raw.parts) && parts.length === raw.parts.length);
  // Only on valid professors and parts: otherwise their own errors already say what is wrong, and these
  // checks would add a second, misleading one (a professors string is not "fewer than 2 professors").
  if (taughtInParallel && courseProfessorsOk && partsOk) {
    if (professors.length < 2) {
      fail("taughtInParallel needs at least 2 professors");
    }
    // The best lecturer vote is for the whole course and is shown on every part's page, so where the parts
    // have pages of their own each part must list every lecturer of the course (compared as sets). Parts
    // rated together on the course page (in different quarters, Physics-like) need no such rule.
    if (
      partsHaveOwnPages(code, parts) &&
      parts.some((part) => !professors.every((name) => part.professors.includes(name)))
    ) {
      fail(
        "taughtInParallel on a course whose parts have pages of their own (all in one quarter, or listed in PAGES_ACROSS_QUARTERS) needs every part to list every professor of the course (the best lecturer vote is for the whole course)",
      );
    }
  }

  if (errors.length > before || programme === null) return null;
  const out: Course = { code, name, programme, year, quarters, professors, parts };
  if (firstCohort !== undefined) out.firstCohort = firstCohort;
  if (previously !== undefined) out.previously = previously;
  if (elective) out.elective = true;
  if (taughtInParallel) out.taughtInParallel = true;
  return out;
}

// Validate one old course. Returns it, or null when errors were pushed. The cross-checks that
// need the other files (codes, now) are done by the caller.
function validateOldCourse(
  raw: unknown,
  where: string,
  programme: ProgrammeId | null,
  errors: string[],
): OldCourse | null {
  if (!isRecord(raw)) {
    errors.push(`${where}: must be an object`);
    return null;
  }
  const before = errors.length;
  const codeText = trimmedCode(raw);
  const label = `${where}${codeText ? ` (${codeText})` : ""}`;
  const fail = (message: string) => errors.push(`${label}: ${message}`);

  for (const key of Object.keys(raw)) {
    if (!OLD_COURSE_KEYS.includes(key)) {
      fail(`unknown key "${key}" (allowed: ${OLD_COURSE_KEYS.join(", ")})`);
    }
  }

  let code = "";
  if (typeof raw.code !== "string") {
    fail("code must be a string");
  } else if (codeText === "") {
    fail("code must not be empty");
  } else if (!CODE_PATTERN.test(codeText)) {
    fail("code must use only uppercase letters, digits and hyphens");
  } else {
    code = codeText;
  }

  let name = "";
  if (typeof raw.name !== "string" || raw.name.trim() === "") {
    fail("name must be a non-empty string");
  } else {
    name = normalise(raw.name);
  }

  let year = 0;
  if (typeof raw.year !== "number" || !(YEARS as readonly number[]).includes(raw.year)) {
    fail(`year must be ${describeList(YEARS)}`);
  } else {
    year = raw.year;
  }

  const elective = raw.elective === true;
  if (raw.elective !== undefined && typeof raw.elective !== "boolean") {
    fail("elective must be true or false");
  }

  const quarters = checkQuarters(raw.quarters, "quarters", elective, fail);

  let now: string | undefined;
  if (raw.now !== undefined) {
    const n = typeof raw.now === "string" ? raw.now.trim() : "";
    if (!CODE_PATTERN.test(n)) {
      fail("now must be a course code (uppercase letters, digits and hyphens)");
    } else {
      now = n;
    }
  }

  if (errors.length > before || programme === null) return null;
  const out: OldCourse = { code, name, programme, year, quarters };
  if (elective) out.elective = true;
  if (now !== undefined) out.now = now;
  return out;
}

// Validate several already-parsed files together.
export function validateCourseFiles(
  files: { label: string; data: unknown }[],
): ValidationResult {
  const errors: string[] = [];
  const courses: Course[] = [];
  const oldCourses: OldCourse[] = [];
  // Where each old code (an old course's, or a course's previously.code) was first written, across
  // all files: the old calendar looks old courses up by code.
  const oldCodeSeen = new Map<string, string>();
  const oldCourseWhere: { course: OldCourse; where: string }[] = [];
  const previousWhere: { code: string; own: string; where: string }[] = [];
  const firstSeen = new Map<string, string>();
  const duplicated = new Set<string>();
  // Professors by lower-case name: the first spelling seen and where. A second spelling
  // that differs only in capitals is almost always a typing mistake that would create a
  // second professor, so it is reported.
  const professorSpelling = new Map<string, { name: string; where: string }>();
  let firstYear: { value: string; label: string } | null = null;

  for (const { label, data } of files) {
    if (!isRecord(data)) {
      errors.push(`${label}: file must contain a JSON object`);
      continue;
    }
    for (const key of Object.keys(data)) {
      if (!FILE_KEYS.includes(key)) {
        errors.push(`${label}: unknown key "${key}" (allowed: ${FILE_KEYS.join(", ")})`);
      }
    }

    let programme: ProgrammeId | null = null;
    if (!isProgramme(data.programme)) {
      errors.push(`${label}: programme must be one of ${PROGRAMMES.join(", ")}`);
    } else {
      programme = data.programme;
      const base = label.split(/[\\/]/).pop() ?? label;
      if (base.toLowerCase().endsWith(".json")) {
        const expected = base.slice(0, -".json".length);
        if (expected !== programme) {
          errors.push(
            `${label}: programme "${programme}" does not match the file name (expected "${expected}")`,
          );
        }
      }
    }

    const year = data.academicYear;
    const m = typeof year === "string" ? /^(\d{4})-(\d{4})$/.exec(year) : null;
    if (!m || Number(m[2]) !== Number(m[1]) + 1) {
      errors.push(
        `${label}: academicYear must look like 2026-2027 (second year = first year + 1)`,
      );
    } else if (firstYear === null) {
      firstYear = { value: year as string, label };
    } else if (firstYear.value !== year) {
      errors.push(
        `${label}: academicYear is ${year} but ${firstYear.label} says ${firstYear.value}; every file must be for the same academic year`,
      );
    }

    if (!Array.isArray(data.courses)) {
      errors.push(`${label}: courses must be an array`);
      continue;
    }

    // The courses of this file that have firstCohort: the ones an old course may be merged into.
    const withFirstCohort = new Set<string>();
    for (const raw of data.courses) {
      if (isRecord(raw) && raw.firstCohort !== undefined) withFirstCohort.add(trimmedCode(raw));
    }

    data.courses.forEach((raw: unknown, i: number) => {
      const where = `${label}, course #${i + 1}`;
      const course = validateCourse(raw, where, programme, errors);

      // Duplicate check uses the code even when the course has other errors.
      const rawCode = trimmedCode(raw);
      if (rawCode !== "") {
        const first = firstSeen.get(rawCode);
        if (first === undefined) {
          firstSeen.set(rawCode, where);
        } else {
          errors.push(
            `${where} (${rawCode}): code already used by ${first}; a course code may appear only once`,
          );
          duplicated.add(rawCode);
        }
      }
      if (course) {
        const here = `${where} (${course.code})`;
        if (course.previously) {
          const old = course.previously.code;
          previousWhere.push({ code: old, own: course.code, where: here });
          const first = oldCodeSeen.get(old);
          if (first === undefined) {
            oldCodeSeen.set(old, here);
          } else {
            errors.push(
              `${here}: previously.code ${old} is already used by ${first}; an old course code may appear only once`,
            );
          }
        }
        for (const name of course.professors) {
          const key = name.toLowerCase();
          const first = professorSpelling.get(key);
          if (first === undefined) {
            professorSpelling.set(key, { name, where: here });
          } else if (first.name !== name) {
            errors.push(
              `${here}: professor "${name}" differs only in capitals from "${first.name}" in ${first.where}; write the same person the same way everywhere`,
            );
          }
        }
        courses.push(course);
      }
    });

    if (data.oldCourses !== undefined) {
      if (!Array.isArray(data.oldCourses)) {
        errors.push(`${label}: oldCourses must be an array`);
      } else {
        // The old calendar is for students who started before the new curriculum, which
        // firstCohort dates: without one the file has no old calendar to show these on.
        if (data.oldCourses.length > 0 && withFirstCohort.size === 0) {
          errors.push(`${label}: oldCourses needs a course with firstCohort in the same file`);
        }
        data.oldCourses.forEach((raw: unknown, i: number) => {
          const where = `${label}, old course #${i + 1}`;
          const old = validateOldCourse(raw, where, programme, errors);
          if (!old) return;
          const here = `${where} (${old.code})`;
          const first = oldCodeSeen.get(old.code);
          if (first !== undefined) {
            errors.push(
              `${here}: code already used by ${first}; an old course code may appear only once`,
            );
            return;
          }
          oldCodeSeen.set(old.code, here);
          if (old.now !== undefined && !withFirstCohort.has(old.now)) {
            errors.push(
              `${here}: now must be the code of a course in ${label} that has firstCohort`,
            );
            return;
          }
          oldCourseWhere.push({ course: old, where: here });
        });
      }
    }
  }

  // An old course must not share its code with a course: the old calendar would not know which is meant.
  for (const { course, where } of oldCourseWhere) {
    const taken = firstSeen.get(course.code);
    if (taken !== undefined) {
      errors.push(`${where}: code is also the code of a course (${taken}); an old course needs a code of its own`);
    } else {
      oldCourses.push(course);
    }
  }

  // Nor may an old code be another course's code (it may be the course's own, when only the
  // year or quarters changed): the old calendar would draw that course twice.
  for (const { code, own, where } of previousWhere) {
    const taken = firstSeen.get(code);
    if (taken !== undefined && code !== own) {
      errors.push(`${where}: previously.code ${code} is also the code of a course (${taken}); an old course needs a code of its own`);
    }
  }

  return {
    courses: courses.filter((c) => !duplicated.has(c.code)),
    oldCourses,
    errors,
  };
}

// Read every *.json in dir, parse it and validate all files together.
export function loadCourseFiles(dir?: string): ValidationResult {
  const folder = dir ?? resolve(import.meta.dirname, "..", "..", "data", "courses");
  const files: { label: string; data: unknown }[] = [];
  const errors: string[] = [];

  const names = readdirSync(folder)
    // Case-insensitive, so a file saved as AE.JSON is read and validated instead of being
    // skipped without a word.
    .filter((n) => n.toLowerCase().endsWith(".json"))
    .sort();
  for (const name of names) {
    try {
      files.push({
        label: name,
        data: JSON.parse(readFileSync(join(folder, name), "utf8")),
      });
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      errors.push(`${name}: could not be read as JSON (${reason})`);
    }
  }

  // Every programme needs its file: a missing one would otherwise be skipped quietly and
  // that programme's courses would not be refreshed.
  const present = new Set(names.map((n) => n.slice(0, -".json".length)));
  for (const programme of PROGRAMMES) {
    if (!present.has(programme)) errors.push(`${programme}.json: file is missing`);
  }

  const result = validateCourseFiles(files);
  return { courses: result.courses, oldCourses: result.oldCourses, errors: [...errors, ...result.errors] };
}
