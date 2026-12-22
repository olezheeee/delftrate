// Tests of what a student is studying, on the Nudge profile (20261222000001): the limits a
// student cannot get past through the API, and that the profile's access rules cover the
// new columns.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

const MIGRATION = "20261222000001_nudge_profile_studies.sql";

const NONE = { degree_level: null, study_year: null, study_year_from: null, programme: null };
const SOME = { degree_level: "master", study_year: 2, study_year_from: 2026, programme: "Aerospace Engineering" };

let db: PGlite;
let a: string;
let b: string;

async function newUser(): Promise<string> {
  const { rows } = await db.query<{ id: string }>("insert into auth.users default values returning id");
  return rows[0].id;
}

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

const set = (userId: string, column: string, value: unknown) =>
  rows(userId, `insert into nudge.profiles (id, ${column}) values ($1, $2)
    on conflict (id) do update set ${column} = excluded.${column}`, [userId, value]);

const read = (userId: string) =>
  rows(userId, "select degree_level, study_year, study_year_from, programme from nudge.profiles");

const save = (userId: string) =>
  rows(userId, `insert into nudge.profiles (id, degree_level, study_year, study_year_from, programme)
    values ($1, $2, $3, $4, $5)`, [userId, SOME.degree_level, SOME.study_year, SOME.study_year_from, SOME.programme]);

afterEach(async () => {
  await db.close();
});

describe("studies on a profile", () => {
  beforeEach(async () => {
    db = await createTestDatabase();
    a = await newUser();
    b = await newUser();
  });

  it("a student saves and clears them on their own row", async () => {
    await save(a);
    expect(await read(a)).toEqual([SOME]);
    await rows(a, "update nudge.profiles set degree_level = null, study_year = null, study_year_from = null, programme = null");
    expect(await read(a)).toEqual([NONE]);
  });

  it("another student cannot read or change them", async () => {
    await save(a);
    expect(await read(b)).toEqual([]);
    expect(
      await rows(b, "update nudge.profiles set degree_level = 'phd', study_year = 1, programme = 'Other' returning 1"),
    ).toEqual([]);
    await expect(
      rows(b, `insert into nudge.profiles (id, programme) values ($1, 'Other')
        on conflict (id) do update set programme = excluded.programme`, [a]),
    ).rejects.toThrow(/row-level security/);
    expect(await read(a)).toEqual([SOME]);
  });

  it("gives a signed-out visitor nothing", async () => {
    await save(a);
    await expect(rows(null, "select degree_level, study_year, study_year_from, programme from nudge.profiles")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "update nudge.profiles set programme = 'Other'")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "insert into nudge.profiles (id, programme) values ($1, 'x')", [b])).rejects.toThrow(/permission denied/);
  });

  it("takes a known degree level only", async () => {
    for (const level of ["bachelor", "master", "phd"]) await set(a, "degree_level", level);
    for (const bad of ["", "Master", "msc", " phd"]) {
      await expect(set(a, "degree_level", bad)).rejects.toThrow(/profiles_degree_level_check/);
    }
  });

  it("takes a year from 1 to 8", async () => {
    await set(a, "study_year", 1);
    await set(a, "study_year", 8);
    for (const bad of [0, 9, -1]) {
      await expect(set(a, "study_year", bad)).rejects.toThrow(/profiles_study_year_check/);
    }
  });

  it("takes a plausible academic year", async () => {
    await set(a, "study_year_from", 2026);
    for (const bad of [2019, 2101]) {
      await expect(set(a, "study_year_from", bad)).rejects.toThrow(/profiles_study_year_from_check/);
    }
  });

  it("takes a programme of 1 to 120 characters, on one line, with nothing around it", async () => {
    await set(a, "programme", "x");
    await set(a, "programme", "x".repeat(120));
    for (const bad of ["", "   ", "x".repeat(121), " Physics", "Physics ", "Physics\n", "\tPhysics", "\n", "Phy\u200Bsics", "Phy\nsics"]) {
      await expect(set(a, "programme", bad)).rejects.toThrow(/profiles_programme_check/);
    }
  });
});

describe("a profile from before the columns", () => {
  beforeEach(async () => {
    db = await createTestDatabase({ before: MIGRATION });
    a = await newUser();
  });

  it("has nulls", async () => {
    await rows(a, "insert into nudge.profiles (id) values ($1)", [a]);
    const file = migrationFiles().find((path) => basename(path) === MIGRATION);
    await db.exec(readFileSync(file!, "utf8"));
    expect(await read(a)).toEqual([NONE]);
  });
});
