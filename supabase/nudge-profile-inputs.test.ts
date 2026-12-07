// Tests of the Nudge profile inputs and application details (20261207000002 and ...3): the
// access rules of the three new tables, the limits a student cannot get past through the API,
// and the function that saves the dream companies.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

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

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// As the Nudge server: service_role, which skips row level security.
async function server(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    return (await tx.query<Row>(sql, params)).rows;
  });
}

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

const OWNED = [
  ["profile_facts", "kind, body", "'skill', 'Python'", "body = 'Rust'"],
  ["writing_samples", "title, body", "'Letter', 'Dear reader'", "body = 'Changed'"],
  ["aspirational_companies", "position, company_name", "1, 'Acme'", "company_name = 'Other'"],
] as const;

describe.each(OWNED)("%s", (table, cols, vals, change) => {
  const t = `nudge.${table}`;

  it("lets a student insert, read, update and delete their own rows", async () => {
    await rows(a, `insert into ${t} (${cols}) values (${vals})`);
    expect(await rows(a, `select user_id from ${t}`)).toEqual([{ user_id: a }]);
    expect(await rows(a, `update ${t} set ${change} returning 1`)).toHaveLength(1);
    expect(await rows(a, `delete from ${t} returning 1`)).toHaveLength(1);
    expect(await rows(a, `select 1 from ${t}`)).toHaveLength(0);
  });

  it("hides the rows from another student, who cannot change or delete them", async () => {
    await rows(a, `insert into ${t} (${cols}) values (${vals})`);
    expect(await rows(b, `select 1 from ${t}`)).toHaveLength(0);
    expect(await rows(b, `update ${t} set ${change} returning 1`)).toHaveLength(0);
    expect(await rows(b, `delete from ${t} returning 1`)).toHaveLength(0);
    expect(await owner(`select count(*)::int from ${t}`)).toBe(1);
  });

  it("refuses a row written for someone else, and a row moved to someone else", async () => {
    await expect(
      rows(b, `insert into ${t} (user_id, ${cols}) values ($1, ${vals})`, [a]),
    ).rejects.toThrow(/row-level security/);
    await rows(a, `insert into ${t} (${cols}) values (${vals})`);
    await expect(rows(a, `update ${t} set user_id = $1`, [b])).rejects.toThrow(/row-level security/);
  });

  it("gives a signed-out visitor nothing", async () => {
    await expect(rows(null, `select 1 from ${t}`)).rejects.toThrow(/permission denied/);
    await expect(rows(null, `insert into ${t} (${cols}) values (${vals})`)).rejects.toThrow(/permission denied/);
  });

  it("lets the server write for a student", async () => {
    await server(`insert into ${t} (user_id, ${cols}) values ($1, ${vals})`, [a]);
    expect(await rows(a, `select 1 from ${t}`)).toHaveLength(1);
  });
});

describe("profile lists", () => {
  const set = (userId: string, column: string, value: unknown) =>
    rows(userId, `insert into nudge.profiles (id, ${column}) values ($1, $2)
      on conflict (id) do update set ${column} = excluded.${column}`, [userId, value]);

  it("take what the site sends", async () => {
    await set(a, "skills", ["Python", "C++", "Finite element analysis"]);
    await set(a, "languages", ["Dutch", "English"]);
    await set(a, "target_roles", ["Structures intern"]);
    await set(a, "countries", ["NL", "DE"]);
    await set(a, "countries", []);
    expect(await rows(a, "select skills, countries from nudge.profiles")).toEqual([
      { skills: ["Python", "C++", "Finite element analysis"], countries: [] },
    ]);
  });

  it.each(["skills", "languages", "target_roles"])("%s refuse a missing, blank or overlong entry", async (column) => {
    await expect(set(a, column, ["ok", null])).rejects.toThrow(/check constraint/);
    await expect(set(a, column, [""])).rejects.toThrow(/check constraint/);
    await expect(set(a, column, [" \n\t"])).rejects.toThrow(/check constraint/);
    await expect(set(a, column, ["x".repeat(81)])).rejects.toThrow(/check constraint/);
    await expect(set(a, column, ["x" + " ".repeat(80)])).rejects.toThrow(/check constraint/);
    await set(a, column, ["x".repeat(80)]);
  });

  it("refuse too many entries", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `entry ${i}`);
    await expect(set(a, "skills", many(61))).rejects.toThrow(/check constraint/);
    await expect(set(a, "languages", many(21))).rejects.toThrow(/check constraint/);
    await expect(set(a, "target_roles", many(21))).rejects.toThrow(/check constraint/);
    await set(a, "skills", many(60));
  });

  it("refuse a list of lists", async () => {
    await expect(
      rows(a, "insert into nudge.profiles (id, skills) values ($1, '{{a,b},{c,d}}')", [a]),
    ).rejects.toThrow(/check constraint/);
  });

  it("countries are two capital letters each, nothing else", async () => {
    for (const bad of [["nl"], ["NLD"], ["N"], [""], ["NL", null], ["NL,DE"], ["NL", "DE,BE,FR"], ["N1"], ["NL "]]) {
      await expect(set(a, "countries", bad)).rejects.toThrow(/check constraint/);
    }
    // One entry cannot carry many codes past the limit of 60.
    await expect(set(a, "countries", [Array(5000).fill("AA").join(",")])).rejects.toThrow(/check constraint/);
    const codes = Array.from({ length: 61 }, (_, i) => String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)));
    await expect(set(a, "countries", codes)).rejects.toThrow(/check constraint/);
    await set(a, "countries", codes.slice(0, 60));
  });

  it("availability has a length limit", async () => {
    await expect(set(a, "availability", "x".repeat(501))).rejects.toThrow(/check constraint/);
    await set(a, "availability", "x".repeat(500));
  });

  it("hold for the server too, which can write them", async () => {
    await server("insert into nudge.profiles (id, skills, countries) values ($1, $2, $3)", [a, ["Python"], ["NL"]]);
    await expect(server("update nudge.profiles set skills = $1", [[null]])).rejects.toThrow(/check constraint/);
  });

  it("excluded company names follow the same rules", async () => {
    const save = (names: unknown) =>
      rows(a, `insert into nudge.rules (excluded_company_names) values ($1)
        on conflict (user_id) do update set excluded_company_names = excluded.excluded_company_names`, [names]);
    await save(["Acme", "Globex B.V."]);
    await expect(save([null])).rejects.toThrow(/check constraint/);
    await expect(save([" "])).rejects.toThrow(/check constraint/);
    await expect(save(["x".repeat(201)])).rejects.toThrow(/check constraint/);
    await expect(save(Array.from({ length: 201 }, (_, i) => `c${i}`))).rejects.toThrow(/check constraint/);
    await save(Array.from({ length: 200 }, (_, i) => `c${i}`));
  });

  it("an entry is one line of plain text, with nothing invisible in it", async () => {
    for (const bad of ["a\nb", "a\tb", "\u0007bell", "zero\u200Bwidth", "\u202Eevil", "\u2066isolate", "\uFEFFbom", "line\u2028sep"]) {
      await expect(set(a, "skills", [bad])).rejects.toThrow(/check constraint/);
    }
    // Letters of every script, emoji and their joiners are fine.
    await set(a, "skills", ["Français", "日本語", "فارسی‌نویسی", "👩‍🚀 crew"]);
  });

  it("excluded companies are at most 200 in all, ids and names together", async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
    const names = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
    const save = (i: number, n: number) =>
      rows(a, `insert into nudge.rules (excluded_company_ids, excluded_company_names) values ($1, $2)
        on conflict (user_id) do update set excluded_company_ids = excluded.excluded_company_ids,
          excluded_company_names = excluded.excluded_company_names`, [ids(i), names(n)]);
    await save(200, 0);
    await save(120, 80);
    await expect(save(201, 0)).rejects.toThrow(/check constraint/);
    await expect(save(120, 81)).rejects.toThrow(/check constraint/);
    await expect(rows(a, "update nudge.rules set excluded_company_ids = array[null]::uuid[]")).rejects.toThrow(/check constraint/);
  });

  it("the helper is not for signed-out visitors", async () => {
    await expect(rows(null, "select nudge_private.text_list_ok(array['a'], 5)")).rejects.toThrow(/permission denied/);
  });
});

describe("text limits", () => {
  it("count the text as stored, so spaces around it do not get past them", async () => {
    const pad = (n: number) => "a" + " ".repeat(n);
    await expect(rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', $1)", [pad(2000)])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.writing_samples (title, body) values ($1, 'x')", [pad(200)])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.writing_samples (title, body) values ('t', $1)", [pad(20000)])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.aspirational_companies (position, company_name) values (1, $1)", [pad(200)])).rejects.toThrow(/check constraint/);
    await rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', $1)", ["a".repeat(2000)]);
    await rows(a, "insert into nudge.writing_samples (title, body) values ($1, $2)", ["a".repeat(200), "a".repeat(20000)]);
    await rows(a, "insert into nudge.aspirational_companies (position, company_name) values (1, $1)", ["a".repeat(200)]);
  });

  it("refuse a text of white space only", async () => {
    for (const blank of ["", "   ", "\n\t"]) {
      await expect(rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', $1)", [blank])).rejects.toThrow(/check constraint/);
      await expect(rows(a, "insert into nudge.writing_samples (title, body) values ($1, 'x')", [blank])).rejects.toThrow(/check constraint/);
      await expect(rows(a, "insert into nudge.writing_samples (title, body) values ('t', $1)", [blank])).rejects.toThrow(/check constraint/);
      await expect(rows(a, "insert into nudge.aspirational_companies (position, company_name) values (1, $1)", [blank])).rejects.toThrow(/check constraint/);
    }
  });

  it("a fact has a known kind and source", async () => {
    await expect(rows(a, "insert into nudge.profile_facts (kind, body) values ('hobby', 'x')")).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.profile_facts (kind, body, source) values ('skill', 'x', 'web')")).rejects.toThrow(/check constraint/);
  });
});

describe("the answer library", () => {
  const add = (question: unknown, answer: unknown, tags: unknown = []) =>
    rows(a, "insert into nudge.answers (question, answer, tags) values ($1, $2, $3)", [question, answer, tags]);

  it("takes what the site sends, and refuses more", async () => {
    await add("q".repeat(500), "a".repeat(10000), Array.from({ length: 10 }, (_, i) => "t".repeat(39) + i));
    await expect(add("q".repeat(501), "a")).rejects.toThrow(/check constraint/);
    await expect(add("q", "a".repeat(10001))).rejects.toThrow(/check constraint/);
    await expect(add(" ", "a")).rejects.toThrow(/check constraint/);
    await expect(add("q", "\n")).rejects.toThrow(/check constraint/);
    await expect(add("q", "a", Array.from({ length: 11 }, (_, i) => `t${i}`))).rejects.toThrow(/check constraint/);
    await expect(add("q", "a", ["t".repeat(41)])).rejects.toThrow(/check constraint/);
    await expect(add("q", "a", [null])).rejects.toThrow(/check constraint/);
    // An answer may have more than one line.
    await add("Why us?", "Because.\n\nAnd more.");
  });

  it("stops at 500 answers", async () => {
    await rows(a, "insert into nudge.answers (question, answer) select 'q' || i, 'a' from generate_series(1, 500) i");
    await expect(add("q", "a")).rejects.toMatchObject({ code: "54000" });
  });
});

describe("a fact that changes", () => {
  const confirmed = async () => (await rows(a, "select confirmed_at is not null as yes from nudge.profile_facts"))[0].yes;

  it("is no longer confirmed, whoever changed it", async () => {
    await rows(a, "insert into nudge.profile_facts (kind, body, confirmed_at) values ('skill', 'Python', now())");
    await rows(a, "update nudge.profile_facts set body = 'Rust'");
    expect(await confirmed()).toBe(false);
    await rows(a, "update nudge.profile_facts set confirmed_at = now()");
    await rows(a, "update nudge.profile_facts set kind = 'project'");
    expect(await confirmed()).toBe(false);
    await rows(a, "update nudge.profile_facts set confirmed_at = now()");
    await server("update nudge.profile_facts set body = 'Rewritten by the worker'");
    expect(await confirmed()).toBe(false);
  });

  it("stays confirmed when nothing of it changes, or when the student confirms the new text in the same step", async () => {
    await rows(a, "insert into nudge.profile_facts (kind, body, confirmed_at) values ('skill', 'Python', now() - interval '1 day')");
    await rows(a, "update nudge.profile_facts set body = 'Python', source = 'cv'");
    expect(await confirmed()).toBe(true);
    await rows(a, "update nudge.profile_facts set body = 'Rust', confirmed_at = now()");
    expect(await confirmed()).toBe(true);
  });
});

describe("how many rows a student keeps", () => {
  it("stops at 500 facts, also when they come in one statement", async () => {
    await expect(
      rows(a, "insert into nudge.profile_facts (kind, body) select 'skill', 'fact ' || i from generate_series(1, 501) i"),
    ).rejects.toMatchObject({ code: "54000" });
    expect(await owner("select count(*)::int from nudge.profile_facts")).toBe(0);
    await rows(a, "insert into nudge.profile_facts (kind, body) select 'skill', 'fact ' || i from generate_series(1, 500) i");
    await expect(rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', 'one more')")).rejects.toMatchObject({ code: "54000" });
    // The limit is per student, and holds for the server.
    await rows(b, "insert into nudge.profile_facts (kind, body) values ('skill', 'mine')");
    await expect(server("insert into nudge.profile_facts (user_id, kind, body) values ($1, 'skill', 'x')", [a])).rejects.toMatchObject({ code: "54000" });
    // Removing one makes room again.
    await rows(a, "delete from nudge.profile_facts where body = 'fact 1'");
    await rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', 'one more')");
  });

  it("stops at 50 writing samples", async () => {
    await rows(a, "insert into nudge.writing_samples (title, body) select 't' || i, 'b' from generate_series(1, 50) i");
    await expect(rows(a, "insert into nudge.writing_samples (title, body) values ('t', 'b')")).rejects.toMatchObject({ code: "54000" });
  });

  it("tells a student nothing about another student's rows", async () => {
    await db.query("insert into nudge.writing_samples (user_id, title, body) select $1, 't' || i, 'b' from generate_series(1, 50) i", [a]);
    // Bea writes a row for Ann, who is at the limit: the answer is the same as when she is not.
    await expect(
      rows(b, "insert into nudge.writing_samples (user_id, title, body) values ($1, 't', 'b')", [a]),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot be switched off or called by a student", async () => {
    await expect(rows(a, "alter table nudge.profile_facts disable trigger cap_rows_per_student")).rejects.toThrow(/must be owner|permission denied/);
    await expect(rows(a, "select nudge_private.cap_rows_per_student()")).rejects.toThrow(/permission denied|trigger functions can only be called as triggers/);
  });
});

describe("facts and the CV they were read from", () => {
  it("link only to the student's own document", async () => {
    const [doc] = await rows(a, "insert into nudge.documents (storage_path, file_name) values ($1, 'cv.pdf') returning id", [`${a}/cv.pdf`]);
    await expect(
      rows(b, "insert into nudge.profile_facts (kind, body, source, document_id) values ('skill', 'x', 'cv', $1)", [doc.id]),
    ).rejects.toThrow(/foreign key/);
    await rows(a, "insert into nudge.profile_facts (kind, body, source, document_id) values ('skill', 'x', 'cv', $1)", [doc.id]);
  });

  it("keep the fact and its owner when the document is deleted", async () => {
    const [doc] = await rows(a, "insert into nudge.documents (storage_path, file_name) values ($1, 'cv.pdf') returning id", [`${a}/cv.pdf`]);
    await rows(a, "insert into nudge.profile_facts (kind, body, source, document_id) values ('skill', 'x', 'cv', $1)", [doc.id]);
    await rows(a, "delete from nudge.documents");
    expect(await rows(a, "select user_id, document_id from nudge.profile_facts")).toEqual([{ user_id: a, document_id: null }]);
  });
});

describe("set_aspirational_companies", () => {
  const save = (userId: string | null, list: unknown) =>
    rows(userId, "select nudge.set_aspirational_companies($1::jsonb)", [JSON.stringify(list)]);
  const list = (userId: string) =>
    rows(userId, "select position, company_id, company_name from nudge.aspirational_companies order by position");

  it("replaces the student's list, in order, and leaves other students' lists alone", async () => {
    const company = await owner<string>("insert into nudge.companies (name) values ('ASML') returning id");
    await save(b, [{ company_id: null, company_name: "Bea's pick" }]);
    await save(a, [{ company_id: company, company_name: "ASML" }, { company_id: null, company_name: "Acme" }]);
    expect(await list(a)).toEqual([
      { position: 1, company_id: company, company_name: "ASML" },
      { position: 2, company_id: null, company_name: "Acme" },
    ]);
    await save(a, [{ company_id: "", company_name: "Acme" }]);
    expect(await list(a)).toEqual([{ position: 1, company_id: null, company_name: "Acme" }]);
    await save(a, []);
    expect(await list(a)).toEqual([]);
    expect(await list(b)).toEqual([{ position: 1, company_id: null, company_name: "Bea's pick" }]);
  });

  it("takes five and refuses six", async () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ company_id: null, company_name: `C${i}` }));
    await save(a, five);
    await expect(save(a, [...five, { company_id: null, company_name: "C5" }])).rejects.toMatchObject({ code: "22023" });
    expect(await list(a)).toHaveLength(5);
    await expect(rows(a, "insert into nudge.aspirational_companies (position, company_name) values (6, 'C6')")).rejects.toThrow(/check constraint/);
  });

  it("keeps the old list when the new one is refused", async () => {
    const company = await owner<string>("insert into nudge.companies (name) values ('Shell') returning id");
    await save(a, [{ company_id: null, company_name: "Acme" }]);
    const refused: unknown[] = [
      [{ company_id: null, company_name: 12 }],
      [{ company_id: null, company_name: { a: 1 } }],
      [{ company_id: 7, company_name: "Seven" }],
      [["Acme"]],
      "not a list",
      null,
      [{ company_id: null, company_name: "Same" }, { company_id: null, company_name: " same " }],
      [{ company_id: company, company_name: "Shell" }, { company_id: company, company_name: "Royal Dutch Shell" }],
      [{ company_id: null, company_name: "  " }],
      [{ company_id: null }],
      ["Acme"],
      [{ company_id: "00000000-0000-0000-0000-000000000000", company_name: "Nowhere" }],
      [{ company_id: "not-a-uuid", company_name: "X" }],
    ];
    for (const bad of refused) await expect(save(a, bad)).rejects.toThrow();
    expect(await list(a)).toEqual([{ position: 1, company_id: null, company_name: "Acme" }]);
  });

  it("is for signed-in students only", async () => {
    await expect(save(null, [])).rejects.toThrow(/permission denied/);
  });

  it("clears the link, not the place, when the company leaves the shared list", async () => {
    const company = await owner<string>("insert into nudge.companies (name) values ('ASML') returning id");
    await save(a, [{ company_id: company, company_name: "ASML" }]);
    await db.query("delete from nudge.companies");
    expect(await list(a)).toEqual([{ position: 1, company_id: null, company_name: "ASML" }]);
  });
});

describe("application details", () => {
  const add = (cols: string, vals: string, params: unknown[] = []) =>
    rows(a, `insert into nudge.applications (${cols}) values (${vals}) returning id`, params);

  it("takes a country, a link and notes", async () => {
    await add("title, company_name, country, url, notes, channel", "'Intern', 'Acme', 'NL', 'https://acme.example/jobs/1', 'Ask Bea', 'manual'");
    await add("title", "'Only a title'");
  });

  it("refuses what the site would refuse", async () => {
    await expect(add("country", "'nl'")).rejects.toThrow(/check constraint/);
    await expect(add("country", "'NLD'")).rejects.toThrow(/check constraint/);
    await expect(add("url", "'javascript:alert(1)'")).rejects.toThrow(/check constraint/);
    await expect(add("url", "'acme.example'")).rejects.toThrow(/check constraint/);
    await expect(add("url", "$1", ["https://a.example/" + "x".repeat(2000)])).rejects.toThrow(/check constraint/);
    await expect(add("notes", "$1", ["x".repeat(5001)])).rejects.toThrow(/check constraint/);
    await expect(add("title", "$1", ["x".repeat(301)])).rejects.toThrow(/check constraint/);
    await expect(add("company_name", "$1", ["x".repeat(201)])).rejects.toThrow(/check constraint/);
    await expect(add("channel", "$1", ["x".repeat(51)])).rejects.toThrow(/check constraint/);
    await add("title, notes", "$1, $2", ["x".repeat(300), "x".repeat(5000)]);
  });

  it("bounds a line in the timeline", async () => {
    const [app] = await add("title", "'Intern'");
    const line = (kind: string, details: unknown) =>
      rows(a, "insert into nudge.application_events (application_id, kind, details) values ($1, $2, $3::jsonb)", [app.id, kind, details === null ? null : JSON.stringify(details)]);
    await line("status_changed", { from: null, to: "saved" });
    await line("interview_round", { round: 1 });
    await line("note", null);
    // The longest note the site writes, at its worst as JSON.
    await line("note", { text: "\u0001".repeat(2000) });
    await expect(line("", null)).rejects.toThrow(/check constraint/);
    await expect(line("x".repeat(51), null)).rejects.toThrow(/check constraint/);
    await expect(line("note", { text: "x".repeat(15000) })).rejects.toThrow(/check constraint/);
  });
});
