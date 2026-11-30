// The old curriculum of each programme, read from data/courses/<PROGRAMME>.json. The files
// are part of the build (static imports), so nothing is read from disk at request time. The
// home page hands the result to the calendar, which draws it behind the Old / New switch.
import "server-only";
import ae from "@/data/courses/AE.json";
import cse from "@/data/courses/CSE.json";
import { oldCurriculumOf, type FileCourse, type FileOldCourse, type OldCurricula } from "./old-curriculum";

type CourseFile = { programme: string; courses: FileCourse[]; oldCourses?: FileOldCourse[] };

const FILES = [ae, cse] as unknown as CourseFile[];

const OLD_CURRICULA: OldCurricula = {};
for (const file of FILES) {
  const old = oldCurriculumOf(file);
  if (old) OLD_CURRICULA[file.programme] = old;
}

export function getOldCurricula(): OldCurricula {
  return OLD_CURRICULA;
}
