// Tests of applying through the extension (20261209000001): the application details are the
// student's own row, held to the same bounds as the Nudge site's form, and Easy Apply has its
// own daily limit that needs the LinkedIn risk accepted first.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

let db: PGlite;
let a: string;
let b: string;

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

async function rows(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

// Runs a query as a signed-in student whose access token belongs to a live session.
async function signedIn(userId: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  const sessionId = await owner<string>("insert into auth.sessions (user_id) values ($1) returning id", [userId]);
  return as(db, userId, async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: userId, role: "authenticated", session_id: sessionId }),
    ]);
    return (await tx.query<Row>(sql, params)).rows;
  });
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await owner<string>("insert into auth.users default values returning id");
  b = await owner<string>("insert into auth.users default values returning id");
});

afterEach(async () => {
  await db.close();
});

describe("nudge.apply_details", () => {
  it("is one row per student, saved and changed by the student", async () => {
    await rows(a, "insert into nudge.apply_details (first_name, last_name, country, linkedin_url) values ('Sam', 'de Vries', 'NL', 'https://linkedin.com/in/sam')");
    await rows(a, "update nudge.apply_details set phone = '+31 6 12345678', city = 'Delft'");
    expect(await rows(a, "select first_name, last_name, phone, city, country, linkedin_url, user_id from nudge.apply_details")).toEqual([
      { first_name: "Sam", last_name: "de Vries", phone: "+31 6 12345678", city: "Delft", country: "NL", linkedin_url: "https://linkedin.com/in/sam", user_id: a },
    ]);
    await expect(rows(a, "insert into nudge.apply_details (first_name) values ('Again')")).rejects.toThrow(/apply_details_pkey/);
    await rows(a, "delete from nudge.apply_details");
    expect(await rows(a, "select 1 from nudge.apply_details")).toEqual([]);
  });

  it("stays the student's own", async () => {
    await rows(a, "insert into nudge.apply_details (first_name, last_name) values ('Sam', 'de Vries')");
    expect(await rows(b, "select first_name from nudge.apply_details")).toEqual([]);
    expect(await rows(b, "update nudge.apply_details set first_name = 'x' returning user_id")).toEqual([]);
    expect(await rows(b, "delete from nudge.apply_details returning user_id")).toEqual([]);
    await expect(rows(b, "insert into nudge.apply_details (user_id, first_name) values ($1, 'x')", [a])).rejects.toThrow(/row-level security/);
    // Nobody who is not signed in.
    expect(await owner<boolean>("select has_table_privilege('anon', 'nudge.apply_details', 'select, insert, update, delete')")).toBe(false);
  });

  it("goes when the account is deleted", async () => {
    await rows(a, "insert into nudge.apply_details (first_name, last_name) values ('Sam', 'de Vries')");
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner<number>("select count(*)::int from nudge.apply_details")).toBe(0);
  });

  it("holds every field to its bounds", async () => {
    const refused: [string, unknown][] = [
      ["first_name", ""],
      ["first_name", "   "],
      ["first_name", "x".repeat(101)],
      ["last_name", ""],
      ["last_name", " "],
      ["last_name", "x".repeat(101)],
      ["phone", "12345"],
      ["phone", "1".repeat(31)],
      ["phone", "abcdef"],
      ["city", ""],
      ["city", " "],
      ["city", "x".repeat(101)],
      ["country", "nl"],
      ["country", "NLD"],
      ["linkedin_url", "http://linkedin.com/in/sam"],
      ["github_url", "javascript:alert(1)"],
      ["website_url", "https://" + "x".repeat(300)],
    ];
    for (const [column, value] of refused) {
      await expect(rows(a, `insert into nudge.apply_details (${column}) values ($1)`, [value]), `${column} ${String(value).slice(0, 20)}`).rejects.toThrow(
        /check constraint/,
      );
    }
    // And takes what is exactly at a bound.
    await rows(
      a,
      "insert into nudge.apply_details (first_name, last_name, phone, city, country, website_url) values ($1, $1, '123456', $1, 'NL', $2)",
      ["x".repeat(100), "https://" + "x".repeat(292)],
    );
    await rows(a, "update nudge.apply_details set phone = $1", ["1".repeat(30)]);
  });

  it("notes when a row was changed", async () => {
    await rows(a, "insert into nudge.apply_details (first_name, updated_at) values ('Sam', '2026-01-01')");
    await rows(a, "update nudge.apply_details set city = 'Delft'");
    expect(await owner<boolean>("select updated_at > '2026-06-01' from nudge.apply_details")).toBe(true);
  });
});

describe("education and work experience on nudge.apply_details (20261211000001)", () => {
  it("are empty lists until the student saves them, and are the student's own", async () => {
    await rows(a, "insert into nudge.apply_details (first_name) values ('Ada')");
    const [row] = await rows(a, "select education, experience from nudge.apply_details");
    expect(row).toEqual({ education: [], experience: [] });
    await rows(a, "update nudge.apply_details set education = $1::jsonb, experience = $2::jsonb", [
      JSON.stringify([{ school: "Delft University of Technology", degree: "bachelor", field: "Aerospace Engineering", startYear: 2023, endYear: null }]),
      JSON.stringify([{ company: "Philips", title: "Intern", current: false }]),
    ]);
    expect((await rows(a, "select education from nudge.apply_details"))[0].education).toHaveLength(1);
    expect(await rows(b, "select education from nudge.apply_details")).toEqual([]);
  });

  it("hold only lists of entries, of a bounded size", async () => {
    await rows(a, "insert into nudge.apply_details (first_name) values ('Ada')");
    const set = (column: string, value: unknown) => rows(a, `update nudge.apply_details set ${column} = $1::jsonb`, [JSON.stringify(value)]);
    const refused: [string, unknown][] = [
      ["education", { school: "x" }],
      ["education", "text"],
      ["education", [null]],
      ["education", [{ school: "x" }, 42]],
      ["education", [["x"]]],
      ["education", Array.from({ length: 9 }, () => ({ school: "x" }))],
      ["education", [{ school: "x".repeat(17000) }]],
      ["experience", [{ company: "x" }, "y"]],
      ["experience", Array.from({ length: 16 }, () => ({ company: "x" }))],
      ["experience", [{ description: "x".repeat(101000) }]],
    ];
    for (const [column, value] of refused) {
      await expect(set(column, value), `${column} ${JSON.stringify(value).slice(0, 40)}`).rejects.toThrow(/check constraint/);
    }
    await expect(rows(a, "update nudge.apply_details set education = null")).rejects.toThrow(/not-null/);
    await set("education", Array.from({ length: 8 }, () => ({ school: "x" })));
    await set("experience", Array.from({ length: 15 }, () => ({ company: "x" })));
  });

  it("take the most the Settings form accepts, in any script", async () => {
    await rows(a, "insert into nudge.apply_details (first_name) values ('Ada')");
    // 15 entries with every text at its limit, in characters of three bytes each and with
    // quotes and line breaks, which JSON writes as two characters.
    const entry = {
      company: "\u4e2d".repeat(200),
      title: "\u0e01".repeat(200),
      location: "\u0939".repeat(200),
      startYear: 2025,
      startMonth: 12,
      endYear: 2026,
      endMonth: 12,
      current: false,
      description: ("\u4e2d".repeat(8) + '"\n').repeat(200),
    };
    await rows(a, "update nudge.apply_details set experience = $1::jsonb", [JSON.stringify(Array.from({ length: 15 }, () => entry))]);
    const school = { school: "\u4e2d".repeat(200), degree: "bachelor", field: "\u4e2d".repeat(200), startYear: 2023, endYear: 2026 };
    await rows(a, "update nudge.apply_details set education = $1::jsonb", [JSON.stringify(Array.from({ length: 8 }, () => school))]);
    expect((await rows(a, "select jsonb_array_length(experience) as n from nudge.apply_details"))[0].n).toBe(15);
  });
});

describe("the daily limit for Easy Apply", () => {
  const claim = async (userId: string) => (await signedIn(userId, "select * from nudge.claim_linkedin_read('easy_apply')"))[0];

  it("needs the LinkedIn risk accepted first", async () => {
    await expect(claim(a)).rejects.toMatchObject({ code: "55000" });
  });

  it("needs the risk text that names applying: version 1 only allows reading", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(1)");
    await expect(claim(a)).rejects.toMatchObject({ code: "55000" });
    expect((await signedIn(a, "select * from nudge.claim_linkedin_read('profile')"))[0]).toMatchObject({ allowed: true });
    await signedIn(a, "select nudge.accept_linkedin_risk(2)");
    expect(await claim(a)).toEqual({ allowed: true, used: 1, daily_limit: 15 });
    await expect(signedIn(a, "select nudge.accept_linkedin_risk(5)")).rejects.toMatchObject({ code: "22023" });
  });

  it("allows 15 a day per student and keeps the limits of the reads", async () => {
    await signedIn(a, "select nudge.accept_linkedin_risk(2)");
    await signedIn(b, "select nudge.accept_linkedin_risk(2)");
    for (let i = 1; i <= 15; i += 1) expect(await claim(a)).toEqual({ allowed: true, used: i, daily_limit: 15 });
    expect(await claim(a)).toEqual({ allowed: false, used: 15, daily_limit: 15 });
    expect(await claim(b)).toEqual({ allowed: true, used: 1, daily_limit: 15 });
    expect((await signedIn(a, "select * from nudge.claim_linkedin_read('profile')"))[0]).toEqual({ allowed: true, used: 1, daily_limit: 5 });
    // An application is not a read: Settings' list of reads does not show it.
    expect((await signedIn(a, "select kind from nudge.linkedin_reads_today() order by kind")).map((r) => r.kind)).toEqual([
      "connections",
      "job_page",
      "jobs",
      "messages",
      "profile",
      "thread",
    ]);
  });
});
