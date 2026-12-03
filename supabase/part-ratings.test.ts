// Tests of the ratings of course parts: a student rates each part, and the database derives
// their course-level subject rating from those part ratings.
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { combinedScore } from "../lib/score";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let cse: string; // CSE course with parts
let plain: string; // CSE course without parts
let ae: string; // AE course
let ada: string; // lecturer of part A
let bob: string; // lecturer of part B
let partA: string;
let partB: string;
let partC: string;
let aePart: string; // a part of the AE course
let student: string;
let other: string;
let aeStudent: string;
let admin: string;

async function one<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

type Parts = { ids?: (string | null)[] | null; d?: (number | null)[] | null; e?: (number | null)[] | null; i?: (number | null)[] | null };

// Rates parts; the arrays default to the same value per part, given as [difficulty, exam, interest].
function ratePart(
  userId: string | null,
  parts: string[],
  values: number[][],
  options: { course?: string | null; professor?: string | null; prof?: number[]; raw?: Parts } = {},
) {
  const raw = options.raw ?? {};
  const [eng, und, app] = options.prof ?? [8, 8, 8];
  return rows(
    userId,
    "select public.submit_part_rating($1, $2, $3::uuid[], $4::numeric[], $5::numeric[], $6::numeric[], $7, $8, $9)",
    [
      options.course === undefined ? cse : options.course,
      options.professor === undefined ? ada : options.professor,
      raw.ids === undefined ? parts : raw.ids,
      raw.d === undefined ? values.map((v) => v[0]) : raw.d,
      raw.e === undefined ? values.map((v) => v[1]) : raw.e,
      raw.i === undefined ? values.map((v) => v[2]) : raw.i,
      eng,
      und,
      app,
    ],
  );
}

const subjectRow = async (user: string, course = cse) =>
  (await db.query<Row>("select * from public.subject_ratings where user_id = $1 and course_id = $2", [user, course])).rows;

async function users(count: number): Promise<string[]> {
  const list: string[] = [];
  for (let n = 0; n < count; n++) list.push(await createUser(db, { programme: "CSE", year: 2 }));
  return list;
}

// The students are in year 2 and the courses in year 1, so every course has finished for
// them and may be rated (see 20261130230003_curriculum_cohorts.sql).
beforeEach(async () => {
  db = await createTestDatabase();
  cse = await one("insert into public.courses (code, name, programme_id, year) values ('CSE1', 'Algorithms', 'CSE', 1) returning id");
  plain = await one("insert into public.courses (code, name, programme_id, year) values ('CSE2', 'Logic', 'CSE', 1) returning id");
  ae = await one("insert into public.courses (code, name, programme_id, year) values ('AE1', 'Flight', 'AE', 1) returning id");
  ada = await one("insert into public.professors (name) values ('Ada') returning id");
  bob = await one("insert into public.professors (name) values ('Bob') returning id");
  await db.query("insert into public.course_professors (course_id, professor_id) values ($1, $2), ($1, $3), ($4, $2), ($5, $2)", [cse, ada, bob, plain, ae]);
  const part = (course: string, name: string, position: number) =>
    one<string>("insert into public.course_parts (course_id, name, position, quarter) values ($1, $2, $3, 1) returning id", [course, name, position]);
  partA = await part(cse, "A", 1);
  partB = await part(cse, "B", 2);
  partC = await part(cse, "C", 3);
  aePart = await part(ae, "X", 1);
  await db.query("insert into public.course_part_professors (part_id, course_id, professor_id) values ($1, $2, $3), ($4, $2, $5)", [partA, cse, ada, partB, bob]);
  student = await createUser(db, { programme: "CSE", year: 2 });
  other = await createUser(db, { programme: "CSE", year: 2 });
  aeStudent = await createUser(db, { programme: "AE", year: 2 });
  admin = await createUser(db, { programme: "CSE", year: 2, admin: true });
});

describe("submit_part_rating", () => {
  it("derives the course rating from the part ratings", async () => {
    await ratePart(student, [partA, partB], [[7, 7, 7], [8, 8, 8]], { prof: [6, 7, 8] });
    const found = await subjectRow(student);
    expect(found).toHaveLength(1);
    expect(Number(found[0].difficulty)).toBe(7.5);
    expect(Number(found[0].exam_level)).toBe(7.5);
    expect(Number(found[0].interest)).toBe(7.5);
    const prof = (await db.query<Row>("select * from public.professor_ratings where user_id = $1", [student])).rows;
    expect(prof).toHaveLength(1);
    expect(prof[0].professor_id).toBe(ada);
    expect([prof[0].engagement, prof[0].understanding, prof[0].approachability].map(Number)).toEqual([6, 7, 8]);
    expect(await one("select count(*)::int from public.part_ratings where user_id = $1", [student])).toBe(2);
  });

  it.each([
    [[7, 8, 8], 7.5],
    [[6.5, 7], 7],
    [[6.5, 6.5], 6.5],
  ])("rounds the mean of %j half up to the nearest 0.5: %d", async (values, expected) => {
    const ids = [partA, partB, partC].slice(0, values.length);
    await ratePart(student, ids, values.map((v) => [v, v, v]));
    const found = await subjectRow(student);
    expect(Number(found[0].difficulty)).toBe(expected);
    expect(Number(found[0].interest)).toBe(expected);
  });

  it("keeps the parts that are not sent and recomputes the mean", async () => {
    await ratePart(student, [partA, partB], [[7, 7, 7], [8, 8, 8]]);
    await ratePart(student, [partA], [[3, 3, 3]]);
    expect(await one("select count(*)::int from public.part_ratings where user_id = $1", [student])).toBe(2);
    // The mean of 3 and 8 is 5.5.
    expect(Number((await subjectRow(student))[0].difficulty)).toBe(5.5);
    expect(await one("select count(*)::int from public.subject_ratings where user_id = $1", [student])).toBe(1);
  });

  // What the page of one part posts (AE1110-I): that part alone, with that part's lecturer.
  it("rates one part with its own lecturer and leaves the other parts and lecturers alone", async () => {
    await ratePart(student, [partA], [[2, 2, 2]], { professor: ada, prof: [5, 5, 5] });
    await ratePart(student, [partB], [[9, 9, 9]], { professor: bob, prof: [9, 9, 9] });
    await ratePart(student, [partA], [[4, 4, 4]], { professor: ada, prof: [6, 6, 6] });
    const parts = await db.query<Row>(
      "select part_id, difficulty from public.part_ratings where user_id = $1 order by difficulty",
      [student],
    );
    expect(parts.rows.map((r) => [r.part_id, Number(r.difficulty)])).toEqual([
      [partA, 4],
      [partB, 9],
    ]);
    const profs = await db.query<Row>(
      "select professor_id, engagement from public.professor_ratings where user_id = $1 order by engagement",
      [student],
    );
    expect(profs.rows.map((r) => [r.professor_id, Number(r.engagement)])).toEqual([
      [ada, 6],
      [bob, 9],
    ]);
    // The course rating is the mean over both parts: (4 + 9) / 2 = 6.5.
    expect(Number((await subjectRow(student))[0].difficulty)).toBe(6.5);
  });

  it("counts the derived course row in rating_counts", async () => {
    await ratePart(student, [partA, partB], [[7, 7, 7], [8, 8, 8]]);
    const counts = (
      await db.query<Row>(
        "select criterion, value, votes_in, votes_out from private.rating_counts where course_id = $1 and professor_id is null order by criterion, value",
        [cse],
      )
    ).rows;
    expect(counts.map((c) => [c.criterion, Number(c.value), c.votes_in, c.votes_out])).toEqual([
      ["difficulty", 7.5, 1, 0],
      ["exam_level", 7.5, 1, 0],
      ["interest", 7.5, 1, 0],
    ]);
    await ratePart(student, [partA], [[3, 3, 3]]);
    expect(
      Number(await one("select sum(votes_in - votes_out) from private.rating_counts where course_id = $1 and professor_id is null and criterion = 'difficulty' and value = 7.5", [cse])),
    ).toBe(0);
    expect(
      Number(await one("select sum(votes_in - votes_out) from private.rating_counts where course_id = $1 and professor_id is null and criterion = 'difficulty' and value = 5.5", [cse])),
    ).toBe(1);
  });

  describe("checks", () => {
    const body = "A rating needs a course, a professor, at least one part and all values.";

    it("refuses a signed-out caller", async () => {
      await expect(ratePart(null, [partA], [[7, 7, 7]])).rejects.toThrow(/permission denied/);
    });

    it("refuses a null course or professor", async () => {
      await expect(ratePart(student, [partA], [[7, 7, 7]], { course: null })).rejects.toThrow(body);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { professor: null })).rejects.toThrow(body);
    });

    it("refuses a null scalar, empty arrays, a length mismatch and null elements", async () => {
      await expect(ratePart(student, [partA], [[7, 7, 7]], { prof: [8, null as unknown as number, 8] })).rejects.toThrow(body);
      await expect(ratePart(student, [], [])).rejects.toThrow(body);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { raw: { ids: null } })).rejects.toThrow(body);
      await expect(ratePart(student, [partA, partB], [[7, 7, 7]], { raw: { d: [7] } })).rejects.toThrow(body);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { raw: { e: [7, 7] } })).rejects.toThrow(body);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { raw: { i: null } })).rejects.toThrow(body);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { raw: { d: [null] } })).rejects.toThrow(body);
      await expect(ratePart(student, [partA, partB], [[7, 7, 7], [7, 7, 7]], { raw: { ids: [partA, null] } })).rejects.toThrow(body);
    });

    it("refuses a multi-dimensional array", async () => {
      await expect(
        rows(student, "select public.submit_part_rating($1, $2, $3::uuid[], '{{7,7},{7,7}}'::numeric[], '{7,7}', '{7,7}', 8, 8, 8)", [cse, ada, [partA, partB]]),
      ).rejects.toThrow(body);
    });

    it("refuses the same part twice", async () => {
      await expect(ratePart(student, [partA, partA], [[7, 7, 7], [8, 8, 8]])).rejects.toThrow("Each part may appear once in a rating.");
    });

    it("refuses values that are not 0 to 10 in steps of 0.5", async () => {
      const message = "Every value must be between 0 and 10, in steps of 0.5.";
      await expect(ratePart(student, [partA], [[7.25, 7, 7]])).rejects.toThrow(message);
      await expect(ratePart(student, [partA], [[7, 11, 7]])).rejects.toThrow(message);
      await expect(ratePart(student, [partA], [[7, 7, -1]])).rejects.toThrow(message);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { prof: [8, 8, 8.2] })).rejects.toThrow(message);
    });

    it("refuses a course of another programme", async () => {
      await expect(ratePart(aeStudent, [partA], [[7, 7, 7]])).rejects.toThrow("You can rate only courses of your own programme.");
    });

    it("refuses a professor who does not teach the course, or is hidden", async () => {
      const message = "This professor does not teach this course.";
      const eve = await one<string>("insert into public.professors (name) values ('Eve') returning id");
      await expect(ratePart(student, [partA], [[7, 7, 7]], { professor: eve })).rejects.toThrow(message);
      await db.query("update public.professors set hidden = true where id = $1", [ada]);
      await expect(ratePart(student, [partA], [[7, 7, 7]])).rejects.toThrow(message);
    });

    it("refuses a part of another course, and parts for a course without parts", async () => {
      const message = "This part does not belong to this course.";
      await expect(ratePart(aeStudent, [partA], [[7, 7, 7]], { course: ae })).rejects.toMatchObject({ code: "23503" });
      await expect(ratePart(student, [partA, aePart], [[7, 7, 7], [7, 7, 7]])).rejects.toThrow(message);
      await expect(ratePart(student, [partA], [[7, 7, 7]], { course: plain })).rejects.toMatchObject({ code: "23503" });
      await expect(ratePart(student, [partA], [[7, 7, 7]], { course: plain })).rejects.toThrow(message);
      expect(await one("select count(*)::int from public.part_ratings")).toBe(0);
    });

    it("uses the error codes of submit_rating", async () => {
      await expect(ratePart(null, [partA], [[7, 7, 7]])).rejects.toThrow();
      await expect(ratePart(aeStudent, [partA], [[7, 7, 7]])).rejects.toMatchObject({ code: "42501" });
      await expect(ratePart(student, [partA, partA], [[7, 7, 7], [7, 7, 7]])).rejects.toMatchObject({ code: "22023" });
      await expect(ratePart(student, [partA], [[7.25, 7, 7]])).rejects.toMatchObject({ code: "23514" });
      await expect(ratePart(student, [], [])).rejects.toMatchObject({ code: "23502" });
    });
  });
});

describe("submit_rating", () => {
  const rate = (course: string) =>
    rows(student, "select public.submit_rating($1, $2, 7, 7, 7, 8, 8, 8)", [course, ada]);

  it("is refused on a course with parts", async () => {
    await expect(rate(cse)).rejects.toThrow(/rated per part/);
    await expect(rate(cse)).rejects.toMatchObject({ code: "22023" });
  });

  it("still works on a course without parts", async () => {
    await rate(plain);
    expect(Number((await subjectRow(student, plain))[0].difficulty)).toBe(7);
  });
});

describe("part_ratings access", () => {
  it("is closed to signed-out visitors", async () => {
    await expect(rows(null, "select * from public.part_ratings")).rejects.toThrow(/permission denied/);
  });

  it("cannot be written directly by a student", async () => {
    await ratePart(student, [partA], [[7, 7, 7]]);
    await expect(
      rows(student, "insert into public.part_ratings (user_id, part_id, course_id, difficulty, exam_level, interest) values ($1, $2, $3, 1, 1, 1)", [student, partB, cse]),
    ).rejects.toThrow(/permission denied/);
    await expect(rows(student, "update public.part_ratings set difficulty = 1")).rejects.toThrow(/permission denied/);
    await expect(rows(student, "delete from public.part_ratings")).rejects.toThrow(/permission denied/);
  });

  it("shows a student only their own rows, admins included", async () => {
    await ratePart(student, [partA], [[7, 7, 7]]);
    await ratePart(other, [partA, partB], [[6, 6, 6], [5, 5, 5]]);
    expect(await rows(student, "select * from public.part_ratings")).toHaveLength(1);
    expect(await rows(other, "select * from public.part_ratings")).toHaveLength(2);
    expect(await rows(admin, "select * from public.part_ratings")).toHaveLength(0);
  });

  it("is removed together with its part", async () => {
    await ratePart(student, [partA, partB], [[7, 7, 7], [8, 8, 8]]);
    await db.query("delete from public.course_parts where id = $1", [partA]);
    const left = await db.query<Row>("select part_id from public.part_ratings");
    expect(left.rows.map((r) => r.part_id)).toEqual([partB]);
  });
});

describe("removing part ratings", () => {
  const value = async (user: string, course = cse) => {
    const found = await subjectRow(user, course);
    return found.length === 0 ? null : [found[0].difficulty, found[0].exam_level, found[0].interest].map(Number);
  };
  const net = (course: string, criterion: string, at: number) =>
    one<string>(
      "select coalesce(sum(votes_in - votes_out), 0) from private.rating_counts where course_id = $1 and professor_id is null and criterion = $2 and value = $3",
      [course, criterion, at],
    ).then(Number);

  it("works the course rating out again from the parts that are left", async () => {
    await ratePart(student, [partA, partB], [[3, 3, 3], [8, 8, 8]]);
    expect(await value(student)).toEqual([5.5, 5.5, 5.5]);
    await db.query("delete from public.course_parts where id = $1", [partA]);
    expect(await value(student)).toEqual([8, 8, 8]);
    // Counted like any other change: the 5.5 went, the 8 came in.
    expect(await net(cse, "difficulty", 5.5)).toBe(0);
    expect(await net(cse, "difficulty", 8)).toBe(1);
  });

  it("removes the course rating of a student who rated only the removed part", async () => {
    await ratePart(student, [partA, partB], [[3, 3, 3], [8, 8, 8]]);
    await ratePart(other, [partA], [[6, 6, 6]]);
    await db.query("delete from public.course_parts where id = $1", [partA]);
    expect(await value(other)).toBeNull();
    // A professor rating cannot stand without the subject rating, so it goes too.
    expect(await one("select count(*)::int from public.professor_ratings where user_id = $1", [other])).toBe(0);
    expect(await net(cse, "difficulty", 6)).toBe(0);
    expect(await net(cse, "engagement", 8)).toBe(0);
    // The other student keeps theirs.
    expect(await value(student)).toEqual([8, 8, 8]);
  });

  it("works out each student once when one statement removes several parts", async () => {
    await ratePart(student, [partA, partB, partC], [[3, 3, 3], [8, 8, 8], [5, 5, 5]]);
    await db.query("delete from public.course_parts where id = any($1::uuid[])", [[partA, partB]]);
    expect(await value(student)).toEqual([5, 5, 5]);
  });

  it("keeps the course rating when the course has no parts left", async () => {
    await ratePart(student, [partA, partB], [[3, 3, 3], [8, 8, 8]]);
    await db.query("delete from public.course_parts where course_id = $1", [cse]);
    // An ordinary course again: the last worked-out rating stays as the student's vote.
    expect(await value(student)).toEqual([5.5, 5.5, 5.5]);
  });

  it("still lets a whole course be deleted, and counts its votes as gone once", async () => {
    await ratePart(student, [partA, partB], [[3, 3, 3], [8, 8, 8]]);
    await ratePart(other, [partA], [[6, 6, 6]]);
    await db.query("delete from public.courses where id = $1", [cse]);
    expect(await one("select count(*)::int from public.subject_ratings where course_id = $1", [cse])).toBe(0);
    expect(await one("select count(*)::int from public.part_ratings where course_id = $1", [cse])).toBe(0);
    expect(await net(cse, "difficulty", 5.5)).toBe(0);
    expect(await net(cse, "difficulty", 6)).toBe(0);
  });

  it("still lets an account be deleted, without writing the course rating back", async () => {
    await ratePart(student, [partA, partB], [[3, 3, 3], [8, 8, 8]]);
    await ratePart(other, [partA, partB], [[6, 6, 6], [8, 8, 8]]);
    await db.query("delete from auth.users where id = $1", [student]);
    expect(await value(student)).toBeNull();
    expect(await one("select count(*)::int from public.part_ratings where user_id = $1", [student])).toBe(0);
    expect(await net(cse, "difficulty", 5.5)).toBe(0);
    // The other student is not touched.
    expect(await value(other)).toEqual([7, 7, 7]);
  });
});

describe("course_part_stats", () => {
  const stats = (userId: string | null) => rows(userId, "select * from public.course_part_stats($1)", [cse]);

  it("is closed to signed-out visitors", async () => {
    await expect(stats(null)).rejects.toThrow(/permission denied/);
  });

  it("returns every part in order, with averages only from the minimum, but to an admin always", async () => {
    await ratePart(student, [partA], [[7, 8, 9]]);
    const found = await stats(other);
    expect(found.map((r) => r.part_id)).toEqual([partA, partB, partC]);
    expect(found[0]).toMatchObject({
      difficulty: null,
      exam_level: null,
      interest: null,
      votes: 1,
      enough_votes: false,
      averages_shown: false,
    });
    expect(found[1]).toMatchObject({ votes: 0, enough_votes: false, averages_shown: false });
    const seen = await stats(admin);
    expect(Number(seen[0].difficulty)).toBe(7);
    expect(Number(seen[0].exam_level)).toBe(8);
    expect(Number(seen[0].interest)).toBe(9);
    expect(seen[1].difficulty).toBeNull();
  });

  it("hides the averages at 2 votes", async () => {
    for (const user of await users(2)) await ratePart(user, [partA], [[7, 8, 9]]);
    const found = await stats(student);
    expect(found[0]).toMatchObject({ votes: 2, enough_votes: false, averages_shown: false });
    expect(found[0].difficulty).toBeNull();
  });

  it("shows averages rounded to 0.5 from 3 votes, exact to an admin, and exact from 5", async () => {
    const [u1, u2, u3] = await users(3);
    await ratePart(u1, [partA], [[6, 6, 6]]);
    await ratePart(u2, [partA], [[6, 6.5, 6.5]]);
    await ratePart(u3, [partA], [[6.5, 6.5, 7.5]]);
    // difficulty 6.1666..., exam level 6.3333..., interest 6.6666...
    const early = (await stats(student))[0];
    expect(early).toMatchObject({ votes: 3, enough_votes: false, averages_shown: true });
    expect(Number(early.difficulty)).toBe(6);
    expect(Number(early.exam_level)).toBe(6.5);
    expect(Number(early.interest)).toBe(6.5);
    const seen = (await stats(admin))[0];
    expect(Number(seen.exam_level)).toBeCloseTo(19 / 3, 9);
    expect(seen).toMatchObject({ enough_votes: false, averages_shown: true });

    for (const user of await users(2)) await ratePart(user, [partA], [[6, 6, 6]]);
    const full = (await stats(student))[0];
    expect(full).toMatchObject({ votes: 5, enough_votes: true, averages_shown: true });
    expect(Number(full.exam_level)).toBeCloseTo(31 / 5, 9);
  });

  it("counts part manual votes towards the 3 votes", async () => {
    const [u1] = await users(1);
    await ratePart(u1, [partA], [[7, 7, 7]]);
    for (const criterion of ["difficulty", "exam_level", "interest"]) {
      await db.query("insert into public.part_manual_votes (part_id, course_id, criterion, value, count) values ($1, $2, $3, 6, 2)", [partA, cse, criterion]);
    }
    const found = (await stats(student))[0];
    expect(found).toMatchObject({ votes: 3, enough_votes: false, averages_shown: true });
    // (7 + 6 + 6) / 3 = 6.33... rounds to 6.5
    expect(Number(found.difficulty)).toBe(6.5);
  });
});

describe("calendar_part_scores", () => {
  const scores = (userId: string | null) => rows(userId, "select * from public.calendar_part_scores()");

  async function vote() {
    // Five students rate part A and Ada.
    for (const user of await users(5)) await ratePart(user, [partA], [[7, 8, 9]], { prof: [6, 7, 8] });
  }

  it("can be called signed out, and is empty without votes", async () => {
    expect(await scores(null)).toEqual([]);
  });

  it("follows the same sum as combinedScore", async () => {
    await vote();
    const row = (await scores(null)).find((r) => r.part === "A")!;
    expect(row.code).toBe("CSE1");
    expect(row.load).toBeCloseTo(7.5, 9);
    expect(row.teach).toBeCloseTo(7, 9);
    const expected = combinedScore(
      { difficulty: 7, exam_level: 8, interest: 9 },
      { engagement: 6, understanding: 7, approachability: 8 },
    );
    expect(Number(row.score)).toBeCloseTo(expected, 9);
    // Part B has neither votes nor a lecturer with votes.
    expect((await scores(null)).some((r) => r.part === "B")).toBe(false);
  });

  it("flags nothing for a full part with a full lecturer", async () => {
    await vote();
    const row = (await scores(null)).find((r) => r.part === "A")!;
    expect(row).toMatchObject({ score_early: false, load_early: false, teach_early: false });
  });

  it("counts a part from 3 votes, worked out from rounded averages, and flags it early", async () => {
    const [u1, u2, u3] = await users(3);
    await ratePart(u1, [partA], [[6, 6, 6]], { prof: [6, 7, 8] });
    await ratePart(u2, [partA], [[6, 6.5, 6.5]], { prof: [6, 7, 8] });
    await ratePart(u3, [partA], [[7.5, 6.5, 6.5]], { prof: [6, 7, 8] });
    for (const user of await users(2)) await ratePart(user, [partB], [[5, 5, 5]], { professor: bob, prof: [6, 7, 8] });
    // Part A: difficulty 6.5, exam level 6.333 -> 6.5, interest 6.333 -> 6.5; Ada has 3 votes (6, 7, 8).
    const row = (await scores(null)).find((r) => r.part === "A")!;
    const expected = combinedScore(
      { difficulty: 6.5, exam_level: 6.5, interest: 6.5 },
      { engagement: 6, understanding: 7, approachability: 8 },
    );
    expect(Number(row.score)).toBeCloseTo(expected, 9);
    expect(row.load).toBeCloseTo(6.5, 9);
    expect(row).toMatchObject({ score_early: true, load_early: true, teach_early: true });
    // Part B has only 2 votes.
    expect((await scores(null)).some((r) => r.part === "B")).toBe(false);
  });

  it("flags only the early side: an early part with a full lecturer", async () => {
    for (const user of await users(3)) await ratePart(user, [partA], [[7, 8, 9]], { prof: [6, 7, 8] });
    // Two more students rate part C: Ada now has 5 votes on the course, part A still has 3.
    for (const user of await users(2)) await ratePart(user, [partC], [[7, 8, 9]], { prof: [6, 7, 8] });
    const row = (await scores(null)).find((r) => r.part === "A")!;
    expect(row.teach).toBeCloseTo(7, 9);
    expect(row).toMatchObject({ load_early: true, teach_early: false, score_early: true });
  });

  it("loses the teaching value, and so the score, when the lecturer is hidden", async () => {
    await vote();
    await db.query("update public.professors set hidden = true where id = $1", [ada]);
    const row = (await scores(null)).find((r) => r.part === "A")!;
    expect(row.teach).toBeNull();
    expect(row.score).toBeNull();
    expect(row.load).toBeCloseTo(7.5, 9);
  });
});

describe("calendar_without_professor", () => {
  const found = (userId: string | null) => rows(userId, "select * from public.calendar_without_professor()");

  it("names the courses and parts without a visible professor, also to signed-out visitors", async () => {
    await db.query("insert into public.courses (code, name, programme_id, year) values ('CSE3', 'Nobody', 'CSE', 1)");
    // CSE1 has Ada and Bob, its parts A and B one each and C none; CSE2 has Ada; AE1 has Ada
    // and its part X none.
    const expected = [
      { code: "AE1", part: "X" },
      { code: "CSE1", part: "C" },
      { code: "CSE3", part: null },
    ];
    for (const user of [null, student, admin]) expect(await found(user)).toEqual(expected);
  });

  it("treats a hidden professor as no professor, for the course and for its parts", async () => {
    await db.query("update public.professors set hidden = true where id = $1", [ada]);
    // Bob still teaches CSE1 and its part B.
    expect(await found(null)).toEqual([
      { code: "AE1", part: null },
      { code: "AE1", part: "X" },
      { code: "CSE1", part: "A" },
      { code: "CSE1", part: "C" },
      { code: "CSE2", part: null },
    ]);
  });

  it("can be called by signed-out visitors and hands out only codes and part names", async () => {
    const fn = "public.calendar_without_professor()";
    expect(await one<boolean>("select has_function_privilege('anon', $1, 'execute')", [fn])).toBe(true);
    expect(await one<boolean>("select has_function_privilege('authenticated', $1, 'execute')", [fn])).toBe(true);
    const open = await one<boolean>(
      "select coalesce(bool_or(a.grantee = 0), false) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::regprocedure",
      [fn],
    );
    expect(open).toBe(false);
    const columns = (await db.query<Row>(`select * from ${fn} limit 0`)).fields.map((f) => f.name);
    expect(columns).toEqual(["code", "part"]);
  });
});

describe("the rating counts of the course rating", () => {
  it("keep one vote per student on the course", async () => {
    await ratePart(student, [partA, partB], [[7, 7, 7], [8, 8, 8]]);
    await ratePart(other, [partA], [[7, 7, 7]]);
    const sub = await rows(student, "select * from public.course_subject_stats($1)", [cse]);
    expect(sub[0].votes).toBe(2);
  });
});

describe("who may call the new functions", () => {
  const can = (role: string, fn: string) =>
    one<boolean>("select has_function_privilege($1, $2, 'execute')", [role, fn]);
  const rate = "public.submit_part_rating(uuid, uuid, uuid[], numeric[], numeric[], numeric[], numeric, numeric, numeric)";

  it("opens only the two calendar functions to signed-out visitors, and none to public", async () => {
    for (const fn of ["public.calendar_course_parts()", "public.calendar_part_scores()"]) {
      expect(await can("anon", fn)).toBe(true);
      expect(await can("authenticated", fn)).toBe(true);
    }
    for (const fn of [rate, "public.course_part_stats(uuid)"]) {
      expect(await can("anon", fn)).toBe(false);
      expect(await can("authenticated", fn)).toBe(true);
    }
    for (const fn of [
      rate,
      "public.course_part_stats(uuid)",
      "public.calendar_course_parts()",
      "public.calendar_part_scores()",
    ]) {
      const open = await one<boolean>(
        "select coalesce(bool_or(a.grantee = 0), false) from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = $1::regprocedure",
        [fn],
      );
      expect(open).toBe(false);
    }
  });

  it("keeps submit_rating closed to signed-out visitors after its replacement", async () => {
    const fn = "public.submit_rating(uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric)";
    expect(await can("anon", fn)).toBe(false);
    expect(await can("authenticated", fn)).toBe(true);
  });

  it("hands out no ids or lecturer names on the public calendar", async () => {
    const columns = async (fn: string) =>
      (await db.query<Row>(`select * from ${fn} limit 0`)).fields.map((f) => f.name);
    expect(await columns("public.calendar_course_parts()")).toEqual(["code", "name", "position", "quarter"]);
    expect(await columns("public.calendar_part_scores()")).toEqual([
      "code",
      "part",
      "score",
      "load",
      "teach",
      "score_early",
      "load_early",
      "teach_early",
    ]);
  });
});
