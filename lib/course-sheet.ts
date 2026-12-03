// What the course sheet shows: the subject block, one block per professor and the combined
// score with each of them. Built from the rows of the two stats functions through the
// shared score module. No React and no database here, so it is tested on its own.
import {
  combinedScore,
  load,
  scoreWithProfessor,
  teach,
  tidy,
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
  // The early averages (3 or 4 votes), rounded to 0.5. Null at 5 votes or more and below 3.
  early: SubjectAverages | null;
  load: number | null;
};

export type SheetProfessor = {
  id: string;
  name: string;
  votes: number;
  // Null until this professor has enough votes.
  averages: ProfessorAverages | null;
  // The early averages (3 or 4 votes), rounded to 0.5.
  early: ProfessorAverages | null;
  teach: number | null;
  // The difficulty with this professor from the shown averages (full or early) when at least one of
  // the two blocks is early. Null otherwise: `combined` has the full one.
  earlyScore: number | null;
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

// An early value is shown rounded to 0.5. The database does that for students; doing it here too
// makes an admin (who receives exact values) see what students see.
export function roundEarly(value: number): number {
  return Math.round(Number(value) * 2) / 2;
}

export function roundEarlySubject(a: SubjectAverages): SubjectAverages {
  return { difficulty: roundEarly(a.difficulty), exam_level: roundEarly(a.exam_level), interest: roundEarly(a.interest) };
}

function subjectAverages(row: SubjectStatsRow | null): SubjectAverages | null {
  if (!row?.enough_votes) return null;
  const { difficulty, exam_level, interest } = row;
  if (difficulty === null || exam_level === null || interest === null) return null;
  return { difficulty, exam_level, interest };
}

function subjectEarly(row: SubjectStatsRow | null): SubjectAverages | null {
  if (!row || row.enough_votes || !row.averages_shown) return null;
  const { difficulty, exam_level, interest } = row;
  if (difficulty === null || exam_level === null || interest === null) return null;
  return roundEarlySubject({ difficulty, exam_level, interest });
}

function professorAverages(row: ProfessorStatsRow | undefined): ProfessorAverages | null {
  if (!row?.enough_votes) return null;
  const { engagement, understanding, approachability } = row;
  if (engagement === null || understanding === null || approachability === null) return null;
  return { engagement, understanding, approachability };
}

function professorEarly(row: ProfessorStatsRow | undefined): ProfessorAverages | null {
  if (!row || row.enough_votes || !row.averages_shown) return null;
  const { engagement, understanding, approachability } = row;
  if (engagement === null || understanding === null || approachability === null) return null;
  return {
    engagement: roundEarly(engagement),
    understanding: roundEarly(understanding),
    approachability: roundEarly(approachability),
  };
}

// The difficulty from the shown averages (full ?? early) when at least one block is early.
export function earlyScoreOf(
  subject: { averages: SubjectAverages | null; early: SubjectAverages | null },
  professor: { averages: ProfessorAverages | null; early: ProfessorAverages | null },
): number | null {
  const s = subject.averages ?? subject.early;
  const p = professor.averages ?? professor.early;
  if (!s || !p) return null;
  if (subject.averages && professor.averages) return null;
  return combinedScore(s, p);
}

// The professor a sheet starts on: the best taught one with enough votes, else the best early one
// (teaching rounded to 6 decimals, more votes, lower id), as the calendar picks. Null for none.
export function startProfessor(
  professors: readonly { id: string; votes: number; averages: ProfessorAverages | null; early: ProfessorAverages | null }[],
): string | null {
  for (const key of ["averages", "early"] as const) {
    let best: { id: string; votes: number; teach: number } | null = null;
    for (const p of professors) {
      const a = p[key];
      if (!a) continue;
      const t = tidy(teach(a));
      if (
        !best ||
        t > best.teach ||
        (t === best.teach && (p.votes > best.votes || (p.votes === best.votes && p.id < best.id)))
      ) {
        best = { id: p.id, votes: p.votes, teach: t };
      }
    }
    if (best) return best.id;
  }
  return null;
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
  const subjectEarlyAverages = subjectEarly(subjectRow);
  const visible = professors
    .filter((professor) => !professor.hidden)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const rowOf = (id: string) => professorRows.find((row) => row.professor_id === id && !row.hidden);

  const sheetProfessors = visible.map((professor): SheetProfessor => {
    const row = rowOf(professor.id);
    const averages = professorAverages(row);
    const early = professorEarly(row);
    const combined = subjectRow && row ? scoreWithProfessor(subjectRow, row) : null;
    return {
      id: professor.id,
      name: professor.name,
      votes: row?.votes ?? 0,
      averages,
      early,
      teach: averages ? teach(averages) : null,
      earlyScore: earlyScoreOf({ averages: subject, early: subjectEarlyAverages }, { averages, early }),
      combined: combined && { score: combined.score, verdict: combined.verdict },
    };
  });

  return {
    subject: {
      votes: subjectRow?.votes ?? 0,
      averages: subject,
      early: subjectEarlyAverages,
      load: subject ? load(subject) : null,
    },
    professors: sheetProfessors,
    startProfessorId: startProfessor(sheetProfessors) ?? sheetProfessors[0]?.id ?? null,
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
