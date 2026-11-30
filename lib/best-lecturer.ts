// The "best lecturer" vote of a course taught in parallel, turned into bars. No database.

// One row of the database's answer; the numbers may arrive as strings.
export type BestCountRow = {
  professor_id: string;
  votes: number | null;
  total: number;
};
export type BestLecturerBar = { id: string; name: string; votes: number };
// `bars` is null while the course has too few votes for the database to give the counts.
export type BestLecturerTally = {
  total: number;
  bars: BestLecturerBar[] | null;
};

export function tallyFromRows(
  rows: readonly BestCountRow[],
  lecturers: readonly { id: string; name: string }[],
): BestLecturerTally {
  const total = Number(rows[0]?.total ?? 0);
  if (rows.length === 0 || rows.some((row) => row.votes === null))
    return { total, bars: null };
  const votesOf = new Map(
    rows.map((row) => [row.professor_id, Number(row.votes)]),
  );
  const bars = lecturers.map((lecturer) => ({
    id: lecturer.id,
    name: lecturer.name,
    votes: votesOf.get(lecturer.id) ?? 0,
  }));
  // Array.sort is stable, so equal votes keep the order of the lecturers.
  bars.sort((a, b) => b.votes - a.votes);
  return { total, bars };
}
