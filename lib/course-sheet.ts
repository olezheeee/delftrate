// What the course sheet shows: the subject block, one block per professor and the combined
// score with each of them. Built from the rows of the two stats functions through the
// shared score module. No React and no database here, so it is tested on its own.
import {
  defaultProfessor,
  load,
  scoreWithProfessor,
  teach,
  type ProfessorAverages,
  type ProfessorStatsRow,
  type SubjectAverages,
  type SubjectStatsRow,
  type Verdict,
} from "./score";

// The six things a student rates, in the order of the approved demo. `key` is the column
// name in the database and the argument name of submit_rating() without its "p_".
export const SUBJECT_CRITERIA = [
  { key: "difficulty", label: "Difficulty", hint: "How hard the material is", low: "light work", high: "😭🙏" },
  { key: "exam_level", label: "Exam level", hint: "How tough the exam is", low: "no prepp bby✅", high: "see u on resit🥀" },
  { key: "interest", label: "Interest", hint: "How interesting the subject is", low: "doomscroll time💀", high: "🤩🤩🤩" },
] as const satisfies readonly { key: keyof SubjectAverages; label: string; hint: string; low: string; high: string }[];

export const PROFESSOR_CRITERIA = [
  { key: "engagement", label: "Engagement", hint: "Makes lectures worth attending", low: "nah just skip atp", high: "tell me more bby😍" },
  { key: "understanding", label: "Understanding", hint: "Explains so it makes sense", low: "speaking straight gibberish", high: "explain to me like i’m 5 and autistic" },
  { key: "approachability", label: "Approachability", hint: "Easy to reach and to ask", low: "gl broski💀", high: "😇😇😇" },
] as const satisfies readonly { key: keyof ProfessorAverages; label: string; hint: string; low: string; high: string }[];

export type SheetSubject = {
  // The number of votes that counts towards the minimum.
  votes: number;
  // Null until there are enough votes.
  averages: SubjectAverages | null;
  load: number | null;
};

export type SheetProfessor = {
  id: string;
  name: string;
  votes: number;
  // Null until this professor has enough votes.
  averages: ProfessorAverages | null;
  teach: number | null;
  // The combined score of the course with this professor. Null until both the subject and
  // the professor have enough votes.
  combined: { score: number; verdict: Verdict } | null;
};

export type CourseSheet = {
  subject: SheetSubject;
  professors: SheetProfessor[];
  // The professor the sheet starts on: the best rated one with enough votes, otherwise the
  // first one. Null for a course without professors.
  startProfessorId: string | null;
};

function subjectAverages(row: SubjectStatsRow | null): SubjectAverages | null {
  if (!row?.enough_votes) return null;
  const { difficulty, exam_level, interest } = row;
  if (difficulty === null || exam_level === null || interest === null) return null;
  return { difficulty, exam_level, interest };
}

function professorAverages(row: ProfessorStatsRow | undefined): ProfessorAverages | null {
  if (!row?.enough_votes) return null;
  const { engagement, understanding, approachability } = row;
  if (engagement === null || understanding === null || approachability === null) return null;
  return { engagement, understanding, approachability };
}

// `professors` are the course's professors as the database lists them; `subjectRow` and
// `professorRows` are the rows of course_subject_stats() and course_professor_stats() for
// this course. A hidden professor is left out, also for an admin (who does receive it):
// the sheet shows what students see.
export function buildCourseSheet(
  professors: readonly { id: string; name: string; hidden: boolean }[],
  subjectRow: SubjectStatsRow | null,
  professorRows: readonly ProfessorStatsRow[],
): CourseSheet {
  const subject = subjectAverages(subjectRow);
  const visible = professors
    .filter((professor) => !professor.hidden)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const rowOf = (id: string) => professorRows.find((row) => row.professor_id === id && !row.hidden);

  const sheetProfessors = visible.map((professor): SheetProfessor => {
    const row = rowOf(professor.id);
    const averages = professorAverages(row);
    const combined = subjectRow && row ? scoreWithProfessor(subjectRow, row) : null;
    return {
      id: professor.id,
      name: professor.name,
      votes: row?.votes ?? 0,
      averages,
      teach: averages ? teach(averages) : null,
      combined: combined && { score: combined.score, verdict: combined.verdict },
    };
  });

  const best = defaultProfessor(professorRows.filter((row) => visible.some((p) => p.id === row.professor_id)));
  return {
    subject: { votes: subjectRow?.votes ?? 0, averages: subject, load: subject ? load(subject) : null },
    professors: sheetProfessors,
    startProfessorId: best?.professor_id ?? sheetProfessors[0]?.id ?? null,
  };
}

// The sheet started on the professor the address asks for, as a leaderboard row for one
// professor links to that professor. An id that is not one of the visible professors (an old
// link, a hidden professor or a typo) is ignored and the usual start stays.
export function withStartProfessor(sheet: CourseSheet, requested: string | string[] | undefined): CourseSheet {
  const id = typeof requested === "string" ? requested : undefined;
  if (id === undefined || !sheet.professors.some((professor) => professor.id === id)) return sheet;
  return { ...sheet, startProfessorId: id };
}
