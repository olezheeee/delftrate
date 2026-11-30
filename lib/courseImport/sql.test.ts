import type { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "../../supabase/testing/database";
import { loadCourseFiles, type Course } from "./schema";
import { dollarQuote, importRows, importSql, TOTALS_SQL } from "./sql";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

let db: PGlite;
afterEach(async () => {
  // A test that builds no database leaves the previous one here, already closed.
  if (db && !db.closed) await db.close();
});

function course(code: string, professors: string[], extra: Partial<Course> = {}): Course {
  return { code, name: `Course ${code}`, programme: "CSE", year: 1, quarters: [1, 2], professors, parts: [], ...extra };
}

// query, not exec: query sends one prepared statement, which (like `supabase db query
// --file`) may hold only one command. exec would accept a multi-statement script that the
// real command refuses.
async function run(courses: Course[]) {
  await db.query(importSql(courses));
}

async function count(table: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${table}`);
  return rows[0].n;
}

async function snapshot() {
  const out: Record<string, unknown[]> = {};
  for (const t of ["courses", "professors", "course_professors", "course_parts", "course_part_professors"]) {
    out[t] = (await db.query(`select * from public.${t} order by 1, 2`)).rows;
  }
  return out;
}

const DATA = [
  course("T1", ["Ada", "Bob"]),
  course("T2", ["Bob"], { programme: "AE", year: 2 }),
];

describe("course import SQL", () => {
  it("creates courses, professors and links", async () => {
    db = await createTestDatabase();
    await run(DATA);
    expect(await count("courses")).toBe(2);
    expect(await count("professors")).toBe(2); // Bob teaches two courses, exists once
    expect(await count("course_professors")).toBe(3);
    const { rows } = await db.query<{ code: string; names: string }>(
      `select c.code, string_agg(p.name, ',' order by p.name) as names
       from public.courses c join public.course_professors cp on cp.course_id = c.id
       join public.professors p on p.id = cp.professor_id group by c.code order by c.code`,
    );
    expect(rows).toEqual([
      { code: "T1", names: "Ada,Bob" },
      { code: "T2", names: "Bob" },
    ]);
    const t2 = await db.query<{ programme_id: string; year: number }>(
      "select programme_id, year from public.courses where code = 'T2'",
    );
    expect(t2.rows[0]).toEqual({ programme_id: "AE", year: 2 });
  });

  it("leaves the same rows when run twice", async () => {
    db = await createTestDatabase();
    await run(DATA);
    const first = await snapshot();
    await run(DATA);
    expect(await snapshot()).toEqual(first);
  });

  it("keeps a rating when the course is imported again with a new name, year and quarters", async () => {
    db = await createTestDatabase();
    await run(DATA);
    const ids = async () =>
      (await db.query<{ c: string; p: string }>(
        `select c.id as c, p.id as p from public.courses c, public.professors p
         where c.code = 'T1' and p.name = 'Ada'`,
      )).rows[0];
    const { c, p } = await ids();
    const student = await createUser(db, { programme: "CSE", year: 2 });
    await as(db, student, (tx) =>
      tx.query("select public.submit_rating($1, $2, 6, 6, 6, 6, 6, 6)", [c, p]),
    );

    await run([
      course("T1", ["Ada", "Bob"], { name: "Renamed", year: 3, quarters: [3, 4] }),
      DATA[1],
    ]);

    const after = await db.query<{ id: string; name: string; year: number; quarters: number[] }>(
      "select id, name, year, quarters from public.courses where code = 'T1'",
    );
    expect(after.rows[0]).toEqual({ id: c, name: "Renamed", year: 3, quarters: [3, 4] });
    expect((await ids()).c).toBe(c);
    const ratings = await db.query<{ n: number }>(
      "select count(*)::int as n from public.professor_ratings where course_id = $1 and professor_id = $2",
      [c, p],
    );
    expect(ratings.rows[0].n).toBe(1);
  });

  it("writes firstCohort, null when absent, and updates it", async () => {
    db = await createTestDatabase();
    await run([course("F1", ["Ada"], { firstCohort: 2026 }), course("F2", ["Ada"])]);
    const read = async () =>
      (await db.query<{ code: string; first_cohort: number | null }>(
        "select code, first_cohort from public.courses where code in ('F1', 'F2') order by code",
      )).rows;
    expect(await read()).toEqual([
      { code: "F1", first_cohort: 2026 },
      { code: "F2", first_cohort: null },
    ]);
    await run([course("F1", ["Ada"]), course("F2", ["Ada"], { firstCohort: 2025 })]);
    expect(await read()).toEqual([
      { code: "F1", first_cohort: null },
      { code: "F2", first_cohort: 2025 },
    ]);
  });

  it("writes previously and elective, null/false when absent, and updates them", async () => {
    db = await createTestDatabase();
    const previously = { code: "CSE2310", year: 2, quarters: [2] };
    await run([
      course("P1", ["Ada"], { firstCohort: 2026, previously }),
      course("P2", ["Ada"], { elective: true, quarters: [] }),
    ]);
    const read = async () =>
      (await db.query(
        `select code, previous_code, previous_year, previous_quarters, is_elective
         from public.courses where code in ('P1', 'P2') order by code`,
      )).rows;
    expect(await read()).toEqual([
      { code: "P1", previous_code: "CSE2310", previous_year: 2, previous_quarters: [2], is_elective: false },
      { code: "P2", previous_code: null, previous_year: null, previous_quarters: null, is_elective: true },
    ]);
    await run([
      course("P1", ["Ada"], { firstCohort: 2026, previously: { ...previously, quarters: [1, 2] } }),
      course("P2", ["Ada"]),
    ]);
    expect(await read()).toEqual([
      { code: "P1", previous_code: "CSE2310", previous_year: 2, previous_quarters: [1, 2], is_elective: false },
      { code: "P2", previous_code: null, previous_year: null, previous_quarters: null, is_elective: false },
    ]);
  });

  it("ignores previously.name and previously.elective", async () => {
    db = await createTestDatabase();
    const previously = { code: "CSE2310", year: 2, quarters: [2] };
    const plain = course("N1", ["Ada"], { firstCohort: 2026, previously });
    const extra = course("N1", ["Ada"], {
      firstCohort: 2026,
      previously: { ...previously, name: "Old Name", elective: true },
    });
    expect(importSql([extra])).toBe(importSql([plain]));
    await run([extra]);
    const { rows } = await db.query(
      "select previous_code, previous_year, previous_quarters, is_elective from public.courses where code = 'N1'",
    );
    expect(rows).toEqual([{ previous_code: "CSE2310", previous_year: 2, previous_quarters: [2], is_elective: false }]);
  });

  it("reuses existing professors and leaves other seed data alone", async () => {
    db = await createTestDatabase({ seed: true });
    const before = await snapshot();
    const seedProfessors = await count("professors");
    const seedCourses = await count("courses");
    await run([course("NEW1", ["Dr. Marijke van Houten", "Newcomer"])]);
    expect(await count("professors")).toBe(seedProfessors + 1);
    expect(await count("courses")).toBe(seedCourses + 1);
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.professors where name = 'Dr. Marijke van Houten'",
    );
    expect(rows[0].n).toBe(1);
    // every row that existed before is still there, unchanged
    for (const table of ["courses", "professors", "course_professors", "course_parts", "course_part_professors"] as const) {
      const now = await snapshot();
      for (const row of before[table]) expect(now[table]).toContainEqual(row);
    }
  });

  it("is a single statement, as `supabase db query --file` requires, also for awkward data", async () => {
    db = await createTestDatabase();
    // Names that contain dollar-quote tags must not end either literal early.
    const tricky = [course("D1", ["Dr. $import$ Tag", "Prof. $import_json$ Tag"], { name: "Costs $$ and $x$" })];
    await run(tricky); // query() rejects more than one command, like the CLI
    const { rows } = await db.query<{ name: string }>("select name from public.professors order by name");
    expect(rows.map((r) => r.name)).toEqual(["Dr. $import$ Tag", "Prof. $import_json$ Tag"]);
    const c = await db.query<{ name: string }>("select name from public.courses where code = 'D1'");
    expect(c.rows[0].name).toBe("Costs $$ and $x$");
  });

  it("reports the totals in a separate single statement", async () => {
    db = await createTestDatabase();
    await run(DATA);
    const { rows } = await db.query<Record<string, unknown>>(TOTALS_SQL);
    const totals = Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, Number(v)]));
    expect(totals).toEqual({
      courses: 2,
      professors: 2,
      course_professors: 3,
      course_parts: 0,
      course_part_professors: 0,
      taught_in_parallel: 0,
    });
  });

  describe("taught_in_parallel", () => {
    async function flags() {
      const { rows } = await db.query<{ code: string; taught_in_parallel: boolean }>(
        "select code, taught_in_parallel from public.courses order by code",
      );
      return Object.fromEntries(rows.map((r) => [r.code, r.taught_in_parallel]));
    }
    const pair = (flagged: boolean) => [
      course("P1", ["Ada", "Bob"], { taughtInParallel: true }),
      course("P2", ["Ada", "Bob"], flagged ? { taughtInParallel: true } : {}),
    ];

    it("writes the flag as true and as false", async () => {
      db = await createTestDatabase();
      await run(pair(false));
      expect(await flags()).toEqual({ P1: true, P2: false });
    });
    it("changes the flag on a re-import", async () => {
      db = await createTestDatabase();
      await run(pair(false));
      await run(pair(true));
      expect(await flags()).toEqual({ P1: true, P2: true });
      await run([course("P1", ["Ada", "Bob"]), course("P2", ["Ada", "Bob"])]);
      expect(await flags()).toEqual({ P1: false, P2: false });
    });
    it("does not touch a course that did not change", async () => {
      db = await createTestDatabase();
      await run(pair(false));
      // xmin is the id of the transaction that last wrote the row: it moves on every update.
      const xmins = () => db.query("select code, xmin::text as xmin from public.courses order by code");
      const before = await xmins();
      await run(pair(false));
      expect((await xmins()).rows).toEqual(before.rows);
    });
    it("counts the flagged courses in the totals", async () => {
      db = await createTestDatabase();
      await run(pair(false));
      const { rows } = await db.query<{ taught_in_parallel: number }>(TOTALS_SQL);
      expect(Number(rows[0].taught_in_parallel)).toBe(1);
    });
  });

  it("stops and changes nothing when a name matches two professors", async () => {
    db = await createTestDatabase();
    await db.exec("insert into public.professors (name) values ('Twin'), ('Twin'), ('Solo')");
    const before = await snapshot();
    await expect(run([course("T9", ["Solo", "Twin", "Fresh"])])).rejects.toThrow(/'Twin'/);
    expect(await snapshot()).toEqual(before);
  });

  it("round-trips quotes, apostrophes and backslashes exactly", async () => {
    db = await createTestDatabase();
    // String.raw keeps the backslashes: in a plain template literal `\ ` is just a space.
    const name = String.raw`"Quoted" Course \ back's 'slash' \n \\`;
    const prof = String.raw`Dr. Seán O'Neill \ "Q"`;
    expect(name).toContain("\\");
    await run([course("Q1", [prof], { name })]);
    const c = await db.query<{ name: string }>("select name from public.courses where code = 'Q1'");
    expect(c.rows[0].name).toBe(name);
    const p = await db.query<{ name: string }>("select name from public.professors");
    expect(p.rows.map((r) => r.name)).toEqual([prof]);
  });

  // PGlite refuses standard_conforming_strings = off, so this is checked on the SQL text:
  // the data sits in the script byte for byte, inside dollar quotes, with no escaping that
  // a server setting could read differently.
  it("embeds the data verbatim in a dollar-quoted literal, not an escaped one", () => {
    const data = [course("S1", ["Ada"], { name: String.raw`a\nb "q" c's` })];
    const sql = importSql(data);
    expect(sql).toContain(`$import_json$${JSON.stringify(importRows(data))}$import_json$::jsonb`);
  });

  it("chooses a dollar-quote tag that cannot end the literal early", () => {
    expect(dollarQuote("plain")).toBe("$import_json$plain$import_json$");
    expect(dollarQuote("x $import_json$ y")).toBe("$import_json_1$x $import_json$ y$import_json_1$");
    expect(dollarQuote("ends in $import_json")).toBe("$import_json_1$ends in $import_json$import_json_1$");
  });

  it("stops and changes nothing when a name differs only in capitals or spaces from one in the database", async () => {
    db = await createTestDatabase();
    await db.exec("insert into public.professors (name) values ('Dr.  Jane DOE')");
    const before = await snapshot();
    await expect(run([course("N1", ["Dr. Jane Doe"])])).rejects.toThrow(/'Dr\. Jane Doe' in the files, 'Dr\.  Jane DOE' in the database/);
    expect(await snapshot()).toEqual(before);
  });

  it("does not rewrite a course whose data did not change", async () => {
    db = await createTestDatabase();
    await run(DATA);
    const version = async () =>
      (await db.query<{ v: string }>("select xmin::text as v from public.courses where code = 'T1'")).rows[0].v;
    const first = await version();
    await run(DATA);
    expect(await version()).toBe(first);
    await run([course("T1", ["Ada", "Bob"], { name: "Renamed" }), DATA[1]]);
    const second = await version();
    expect(second).not.toBe(first);
    // Quarters alone count as a change too; the same quarters in another order do not.
    await run([course("T1", ["Ada", "Bob"], { name: "Renamed", quarters: [2, 3] }), DATA[1]]);
    const third = await version();
    expect(third).not.toBe(second);
    await run([course("T1", ["Ada", "Bob"], { name: "Renamed", quarters: [3, 2] }), DATA[1]]);
    expect(await version()).toBe(third);
  });

  it("stores quarters sorted, also when given unsorted, and never changes the table's columns", async () => {
    db = await createTestDatabase();
    const columns = async () =>
      (await db.query("select column_name, data_type from information_schema.columns where table_name = 'courses' order by 1")).rows;
    const before = await columns();
    // importSql is called here without the validator, which would have sorted them.
    await run([course("Q1", ["Ada"], { quarters: [2, 1] }), course("Q2", ["Ada"], { quarters: [4] })]);
    const { rows } = await db.query<{ code: string; quarters: number[] }>(
      "select code, quarters from public.courses where code in ('Q1', 'Q2') order by code",
    );
    expect(rows).toEqual([
      { code: "Q1", quarters: [1, 2] },
      { code: "Q2", quarters: [4] },
    ]);
    expect(await columns()).toEqual(before);
  });

  describe("course parts", () => {
    const withParts = (parts: Course["parts"]) => course("P1", ["Ada", "Bob"], { quarters: [1, 2, 3], parts });
    const A = { name: "Part A", quarter: 1, professors: ["Ada"] };
    const B = { name: "Part B", quarter: 2, professors: ["Ada", "Bob"] };
    const parts = async () =>
      (await db.query<{ id: string; name: string; position: number; quarter: number; names: string | null }>(
        `select cp.id, cp.name, cp.position, cp.quarter,
                (select string_agg(p.name, ',' order by p.name) from public.course_part_professors l
                 join public.professors p on p.id = l.professor_id where l.part_id = cp.id) as names
         from public.course_parts cp order by cp.position`,
      )).rows;

    it("writes parts with positions, quarters and lecturers", async () => {
      db = await createTestDatabase();
      await run([withParts([A, B])]);
      expect(await parts()).toEqual([
        expect.objectContaining({ name: "Part A", position: 1, quarter: 1, names: "Ada" }),
        expect.objectContaining({ name: "Part B", position: 2, quarter: 2, names: "Ada,Bob" }),
      ]);
    });

    it("leaves the same counts and part ids when run twice", async () => {
      db = await createTestDatabase();
      const data = [withParts([A, B])];
      await run(data);
      const tables = ["courses", "professors", "course_professors", "course_parts", "course_part_professors"];
      const counts = async () => Promise.all(tables.map(count));
      const first = { counts: await counts(), parts: await parts() };
      expect(first.counts).toEqual([1, 2, 2, 2, 3]);
      await run(data);
      expect({ counts: await counts(), parts: await parts() }).toEqual(first);
    });

    it("updates positions and quarters in place when the file changes", async () => {
      db = await createTestDatabase();
      await run([withParts([A, B])]);
      const ids = Object.fromEntries((await parts()).map((p) => [p.name, p.id]));
      await run([withParts([B, { ...A, quarter: 3 }])]);
      const after = await parts();
      expect(after.map((p) => [p.name, p.position, p.quarter])).toEqual([
        ["Part B", 1, 2],
        ["Part A", 2, 3],
      ]);
      for (const p of after) expect(p.id).toBe(ids[p.name]);
    });

    it("renames a part in place when only its capitals change", async () => {
      db = await createTestDatabase();
      await run([withParts([{ ...A, name: "General" }, B])]);
      const before = (await parts()).find((p) => p.name === "General")!;
      await run([withParts([{ ...A, name: "general" }, B])]);
      const after = await parts();
      expect(after).toHaveLength(2);
      expect(after[0]).toEqual(expect.objectContaining({ id: before.id, name: "general", names: "Ada" }));
    });

    it("stops with a clear message, changing nothing, when the course_parts table is missing", async () => {
      db = await createTestDatabase();
      await db.exec("drop table public.course_part_professors, public.course_parts cascade");
      await expect(run([course("M1", ["Ada"])])).rejects.toThrow(/apply the migrations first/);
      expect(await count("courses")).toBe(0);
    });

    it("locks the tables in a fixed order", () => {
      const sql = importSql([course("L1", ["Ada"])]);
      const at = (t: string) => sql.indexOf(`lock table ${t} in share row exclusive mode`);
      const order = [
        at("public.courses"),
        at("public.professors"),
        at("public.course_professors"),
        at("public.course_parts, public.course_part_professors"),
      ];
      expect(order.every((i) => i > 0)).toBe(true);
      expect([...order].sort((x, y) => x - y)).toEqual(order);
    });

    it("stops and changes nothing when the database has a part that the file lacks", async () => {
      db = await createTestDatabase();
      await run([withParts([A, B])]);
      const before = await snapshot();
      await expect(run([withParts([A, { name: "Part C", quarter: 1, professors: ["Bob"] }])])).rejects.toThrow(
        /P1: 'Part B'/,
      );
      expect(await snapshot()).toEqual(before);
      // a course without parts in the file is stopped the same way
      await expect(run([withParts([])])).rejects.toThrow(/P1: 'Part A', P1: 'Part B'/);
      expect(await snapshot()).toEqual(before);
    });

    it("stops and changes nothing when the file moves a lecturer to another part", async () => {
      db = await createTestDatabase();
      await run([withParts([A, B])]);
      const before = await snapshot();
      // Ada leaves Part B; the database still has her there.
      await expect(run([withParts([A, { ...B, professors: ["Bob"] }])])).rejects.toThrow(
        /P1: 'Part B', 'Ada'/,
      );
      expect(await snapshot()).toEqual(before);
    });

    it("imports the real data files, with the AE parts", async () => {
      db = await createTestDatabase();
      const result = loadCourseFiles();
      expect(result.errors).toEqual([]);
      await run(result.courses);
      await run(result.courses);
      const n = async (code: string) =>
        (await db.query<{ n: number }>(
          `select count(*)::int as n from public.course_parts cp
           join public.courses c on c.id = cp.course_id where c.code = $1`,
          [code],
        )).rows[0].n;
      expect(await n("AE1110-I")).toBe(3);
      expect(await n("AE1241")).toBe(2);
    });
  });
});
