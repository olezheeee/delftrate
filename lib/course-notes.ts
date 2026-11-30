// Short facts about how a course is taught, shown on the course page under the title.
// Keyed by the course code as the database spells it. They live in code because one
// sentence does not justify a database column.
const NOTES: Readonly<Record<string, string>> = {
  "AE1111-II": "This course is mainly self-taught and done with the help of teaching assistants (TAs).",
};

export const NOTE_CODES = Object.keys(NOTES);

export function courseNote(code: string): string | null {
  return Object.hasOwn(NOTES, code) ? NOTES[code] : null;
}
