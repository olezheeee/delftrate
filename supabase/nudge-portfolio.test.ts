// Tests of the Nudge portfolio (20261207000005): the settings row a student owns, and the
// function that is the only way a signed-out visitor reads a published page.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase, createUser } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;
type Page = {
  displayName: string;
  headline: string;
  about: string;
  publishedAt: string;
  degree: { programmeName: string | null; year: number | null } | null;
  skills: string[];
  languages: string[];
  facts: { kind: string; body: string }[];
};

let db: PGlite;
let a: string;
let b: string;

async function rows(userId: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await as(db, userId, (tx) => tx.query<Row>(sql, params))).rows;
}

async function owner<T = unknown>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<Row>(sql, params);
  return Object.values(rows[0])[0] as T;
}

// A student who finished registering: confirmed address and a DelftRate profile.
async function student(programme: "AE" | "CSE", year: number): Promise<string> {
  const id = await createUser(db, { programme, year });
  await db.query("update auth.users set email_confirmed_at = now() where id = $1", [id]);
  return id;
}

// The public page, as a signed-out visitor unless another reader is given.
async function page(slug: string | null, reader: string | null = null): Promise<Page | null> {
  const [row] = await rows(reader, "select public.nudge_published_portfolio($1) as page", [slug]);
  return row.page as Page | null;
}

const fact = async (userId: string, kind: string, body: string, confirmed = true) =>
  (await rows(userId, `insert into nudge.profile_facts (kind, body, confirmed_at) values ($1, $2, ${confirmed ? "now()" : "null"}) returning id`, [kind, body]))[0].id as string;

const save = (userId: string, slug: string, more = "") =>
  rows(userId, `insert into nudge.portfolios (slug, display_name ${more ? ", " + more.split("=")[0] : ""}) values ($1, 'Ann' ${more ? ", " + more.split("=")[1] : ""}) returning *`, [slug]);

beforeEach(async () => {
  db = await createTestDatabase();
  a = await student("AE", 2);
  b = await student("CSE", 3);
});

afterEach(async () => {
  await db.close();
});

describe("a student's own row", () => {
  it("is created, read, changed and deleted by its owner only", async () => {
    await save(a, "ann-de-vries");
    expect(await rows(a, "select user_id, slug, published_at from nudge.portfolios")).toEqual([
      { user_id: a, slug: "ann-de-vries", published_at: null },
    ]);
    expect(await rows(b, "select 1 from nudge.portfolios")).toHaveLength(0);
    expect(await rows(b, "update nudge.portfolios set about = 'x' returning 1")).toHaveLength(0);
    expect(await rows(b, "delete from nudge.portfolios returning 1")).toHaveLength(0);
    expect(await rows(a, "update nudge.portfolios set about = 'Hello' returning 1")).toHaveLength(1);
    expect(await rows(a, "delete from nudge.portfolios returning 1")).toHaveLength(1);
  });

  it("cannot be written for, or moved to, someone else", async () => {
    await expect(
      rows(b, "insert into nudge.portfolios (user_id, slug, display_name) values ($1, 'ann', 'Ann')", [a]),
    ).rejects.toThrow(/row-level security/);
    await save(a, "ann");
    await expect(rows(a, "update nudge.portfolios set user_id = $1", [b])).rejects.toThrow(/row-level security/);
  });

  it("is closed to a signed-out visitor", async () => {
    await save(a, "ann");
    await expect(rows(null, "select 1 from nudge.portfolios")).rejects.toThrow(/permission denied/);
    await expect(rows(null, "update nudge.portfolios set about = 'x'")).rejects.toThrow(/permission denied/);
  });

  it("is one per student and one per address, told apart by the constraint's name", async () => {
    await save(a, "ann");
    await expect(save(a, "ann-two")).rejects.toThrow(/portfolios_pkey/);
    await expect(save(b, "ann")).rejects.toThrow(/portfolios_slug_key/);
    await save(b, "bea");
    await expect(rows(b, "update nudge.portfolios set slug = 'ann'")).rejects.toThrow(/portfolios_slug_key/);
  });

  it("goes with the account", async () => {
    await save(a, "ann");
    await db.query("delete from auth.users where id = $1", [a]);
    expect(await owner("select count(*)::int from nudge.portfolios")).toBe(0);
  });
});

describe("the address", () => {
  it.each(["ann", "a-b", "ann-de-vries-2", "123", "a".repeat(40)])("takes %s", async (slug) => {
    await save(a, slug);
  });

  it.each([
    "ab", "a".repeat(41), "Ann", "ann_de", "ann--de", "-ann", "ann-", "ann de", "ann.de", ".", "..", "...",
    "a/b", "a\\b", "ann\n", "\nann", "ånn", "", "admin", "api", "login", "nudge", "delftrate", "www", "new", "edit",
    "tudelft", "tu-delft", "staff", "official", "careers", "security",
  ])("refuses %j", async (slug) => {
    await expect(save(a, slug)).rejects.toThrow(/check constraint/);
  });
});

describe("limits", () => {
  it("count the text as stored", async () => {
    await expect(rows(a, "insert into nudge.portfolios (slug, display_name) values ('ann', $1)", ["A" + " ".repeat(80)])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.portfolios (slug, display_name) values ('ann', ' ')")).rejects.toThrow(/check constraint/);
    await expect(save(a, "ann", "headline=$$" + "x".repeat(161) + "$$")).rejects.toThrow(/check constraint/);
    await expect(save(a, "ann", "about=$$" + "x".repeat(2001) + "$$")).rejects.toThrow(/check constraint/);
    await rows(a, "insert into nudge.portfolios (slug, display_name, headline, about) values ('ann', $1, $2, $3)", ["A".repeat(80), "x".repeat(160), "x".repeat(2000)]);
  });

  it("keep the page's texts plain: nothing invisible, and a name of one line", async () => {
    const name = (value: string) => rows(a, "insert into nudge.portfolios (slug, display_name) values ('ann', $1)", [value]);
    for (const bad of ["\u200B\u200B", "\u202Eevil", "Ann\u0007", "Ann\nde Vries", "\uFEFFAnn", "Ann\u2066"]) {
      await expect(name(bad)).rejects.toThrow(/check constraint/);
    }
    await expect(save(a, "ann", "headline=E'two\\nlines'")).rejects.toThrow(/check constraint/);
    await expect(save(a, "ann", "about=E'bell\\x07'")).rejects.toThrow(/check constraint/);
    await expect(save(a, "ann", "about=U&'turned \\202E round'")).rejects.toThrow(/check constraint/);
    // Names in any script, and an About of several paragraphs, are fine.
    await rows(a, "insert into nudge.portfolios (slug, display_name, headline, about) values ('ann', $1, $2, $3)", [
      "Zoë van 't Hof 李", "MSc student · Delft", "First paragraph.\n\n\tSecond one.\r\n",
    ]);
  });

  it("hold for the list of facts", async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
    await expect(rows(a, "insert into nudge.portfolios (slug, display_name, fact_ids) values ('ann', 'Ann', $1)", [ids(31)])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "insert into nudge.portfolios (slug, display_name, fact_ids) values ('ann', 'Ann', array[null]::uuid[])")).rejects.toThrow(/check constraint/);
    await rows(a, "insert into nudge.portfolios (slug, display_name, fact_ids) values ('ann', 'Ann', $1)", [ids(30)]);
  });
});

describe("the time of publishing", () => {
  it("is the database's, whatever time is sent", async () => {
    for (const sent of ["2000-01-01T00:00:00Z", "2999-01-01T00:00:00Z"]) {
      const [row] = await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', $1) returning published_at = now() as now", [sent]);
      expect(row.now).toBe(true);
      await rows(a, "delete from nudge.portfolios");
    }
    await save(a, "ann");
    const [published] = await rows(a, "update nudge.portfolios set published_at = '2000-01-01T00:00:00Z' returning published_at = now() as now");
    expect(published.now).toBe(true);
  });

  it("stays when a published page is saved, and goes when it is taken down", async () => {
    await save(a, "ann");
    await db.query("alter table nudge.portfolios disable trigger portfolio_published_now");
    await db.query("update nudge.portfolios set published_at = '2026-12-01T12:00:00Z'");
    await db.query("alter table nudge.portfolios enable trigger portfolio_published_now");
    const at = "to_char(published_at at time zone 'UTC', 'YYYY-MM-DD') as day";
    expect(await rows(a, `update nudge.portfolios set about = 'New text' returning ${at}`)).toEqual([{ day: "2026-12-01" }]);
    // Publishing again, as the site does with a new time, changes nothing: it is published already.
    expect(await rows(a, `update nudge.portfolios set published_at = '2026-12-02T00:00:00Z' returning ${at}`)).toEqual([{ day: "2026-12-01" }]);
    // Nor does sending its own time back less exactly, or saving with insert ... on conflict.
    expect(await rows(a, `update nudge.portfolios set published_at = '2026-12-01T12:00:00.123Z' returning ${at}`)).toEqual([{ day: "2026-12-01" }]);
    expect(
      await rows(a, `insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', '2020-01-01T00:00:00Z')
        on conflict (user_id) do update set about = 'y', published_at = excluded.published_at returning ${at}`),
    ).toEqual([{ day: "2026-12-01" }]);
    expect(await rows(a, "update nudge.portfolios set published_at = null returning published_at")).toEqual([{ published_at: null }]);
    // Published again after that, it is published now.
    expect(await rows(a, "update nudge.portfolios set published_at = '2026-12-02T00:00:00Z' returning published_at = now() as now")).toEqual([{ now: true }]);
  });
});

describe("what the Nudge site sends", () => {
  it("a save goes through only while the address and the published state are as it last read them", async () => {
    await save(a, "ann");
    // Read as a draft at "ann"; meanwhile another tab publishes it.
    await rows(a, "update nudge.portfolios set published_at = now()");
    expect(
      await rows(a, "update nudge.portfolios set about = 'x' where user_id = $1 and slug = 'ann' and published_at is null returning slug", [a]),
    ).toHaveLength(0);
    // Read as live at "ann"; meanwhile another tab moves it.
    await rows(a, "update nudge.portfolios set slug = 'ann-new'");
    expect(
      await rows(a, "update nudge.portfolios set about = 'x' where user_id = $1 and slug = 'ann' and published_at is not null returning slug", [a]),
    ).toHaveLength(0);
    expect(
      await rows(a, "update nudge.portfolios set about = 'x' where user_id = $1 and slug = 'ann-new' and published_at is not null returning slug, fact_ids, published_at is not null as live", [a]),
    ).toEqual([{ slug: "ann-new", fact_ids: [], live: true }]);
  });
});

describe("the public page", () => {
  it("is there for everyone once published, and not before", async () => {
    await save(a, "ann");
    expect(await page("ann")).toBeNull();
    expect(await page("ann", b)).toBeNull();
    await rows(a, "update nudge.portfolios set published_at = now(), headline = 'Aerospace student', about = 'Hello', show_degree = true");
    const expected = {
      displayName: "Ann",
      headline: "Aerospace student",
      about: "Hello",
      degree: { programmeName: expect.any(String), year: 2 },
      skills: [],
      languages: [],
      facts: [],
    };
    expect(await page("ann")).toMatchObject(expected);
    expect(await page("ann", b)).toMatchObject(expected);
    expect(typeof (await page("ann"))!.publishedAt).toBe("string");
    expect(Object.keys((await page("ann"))!).sort()).toEqual(
      ["about", "degree", "displayName", "facts", "headline", "languages", "publishedAt", "skills"],
    );
  });

  it("is null for an address nobody has, and for no address", async () => {
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', now())");
    for (const slug of ["bea", "ANN", "ann ", "%", "", null]) expect(await page(slug)).toBeNull();
  });

  it("shows the chosen facts that are confirmed, in the chosen order, and no others", async () => {
    const first = await fact(a, "project", "Built a wind tunnel");
    const second = await fact(a, "skill", "Python");
    const waiting = await fact(a, "experience", "Not confirmed yet", false);
    await fact(a, "other", "Confirmed but not chosen");
    const beas = await fact(b, "achievement", "Bea's prize");
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at, fact_ids) values ('ann', 'Ann', now(), $1)", [
      [second, waiting, beas, first, second],
    ]);
    expect((await page("ann"))!.facts).toEqual([
      { kind: "skill", body: "Python" },
      { kind: "project", body: "Built a wind tunnel" },
    ]);
    // Confirming the waiting fact shows it; editing (unconfirming) or deleting one hides it at once.
    await rows(a, "update nudge.profile_facts set confirmed_at = now() where id = $1", [waiting]);
    expect((await page("ann"))!.facts.map((f) => f.body)).toEqual(["Python", "Not confirmed yet", "Built a wind tunnel"]);
    await rows(a, "update nudge.profile_facts set confirmed_at = null where id = $1", [second]);
    await rows(a, "delete from nudge.profile_facts where id = $1", [first]);
    expect((await page("ann"))!.facts.map((f) => f.body)).toEqual(["Not confirmed yet"]);
  });

  it("shows the degree, skills and languages only while their switches are on", async () => {
    await rows(a, "insert into nudge.profiles (id, skills, languages, target_roles, availability, countries) values ($1, $2, $3, $4, 'From June', $5)", [
      a, ["Python"], ["Dutch"], ["Secret role"], ["NL"],
    ]);
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', now())");
    // The degree is off until the student turns it on.
    expect(await page("ann")).toMatchObject({ skills: ["Python"], languages: ["Dutch"], degree: null });
    await rows(a, "update nudge.portfolios set show_degree = true");
    expect(await page("ann")).toMatchObject({ skills: ["Python"], languages: ["Dutch"], degree: { year: 2 } });
    await rows(a, "update nudge.portfolios set show_degree = false, show_skills = false, show_languages = false");
    expect(await page("ann")).toMatchObject({ skills: [], languages: [], degree: null });
  });

  it("carries no id and nothing the student did not choose", async () => {
    const chosen = await fact(a, "skill", "Python");
    const doc = (await rows(a, "insert into nudge.documents (storage_path, file_name) values ($1, 'cv.pdf') returning id", [`${a}/cv.pdf`]))[0].id as string;
    await rows(a, "update nudge.profile_facts set document_id = $1, source = 'cv'", [doc]);
    await rows(a, "insert into nudge.profiles (id, skills, target_roles, availability, countries) values ($1, $2, $3, 'From June', $4)", [
      a, ["Python"], ["Secret role"], ["NL"],
    ]);
    await db.query("update auth.users set email = 'ann@student.tudelft.nl' where id = $1", [a]);
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at, fact_ids) values ('ann', 'Ann', now(), $1)", [[chosen]]);
    const text = JSON.stringify(await page("ann"));
    for (const hidden of [a, chosen, doc, "AE", "Secret role", "From June", "NL", "tudelft", "cv.pdf"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("goes down with a blocked account, and comes back when the block ends", async () => {
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', now())");
    await db.query("update auth.users set banned_until = now() + interval '1 day' where id = $1", [a]);
    expect(await page("ann")).toBeNull();
    await db.query("update auth.users set banned_until = now() - interval '1 day' where id = $1", [a]);
    expect(await page("ann")).not.toBeNull();
  });

  it("stays down once a lead has taken it down, whatever the student does", async () => {
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', now())");
    await db.query("update nudge.portfolios set taken_down_at = now() where user_id = $1", [a]);
    expect(await page("ann")).toBeNull();
    // The student sees that it was taken down, and can still edit, unpublish and publish.
    expect(await rows(a, "select taken_down_at is not null as down from nudge.portfolios")).toEqual([{ down: true }]);
    await rows(a, "update nudge.portfolios set published_at = null");
    await rows(a, "update nudge.portfolios set published_at = now(), slug = 'ann-again', about = 'Back'");
    expect(await page("ann-again")).toBeNull();
    // They cannot lift it, set it, or start again with a new row.
    await expect(rows(a, "update nudge.portfolios set taken_down_at = null")).rejects.toThrow(/permission denied/);
    expect(await rows(a, "delete from nudge.portfolios returning 1")).toHaveLength(0);
    await expect(rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann-three', 'Ann', now())")).rejects.toThrow(/portfolios_pkey/);
    await expect(rows(b, "insert into nudge.portfolios (slug, display_name, taken_down_at) values ('bea', 'Bea', null)")).rejects.toThrow(/permission denied/);
    // The server can, and a lead lifting it puts the page back.
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.query("update nudge.portfolios set taken_down_at = null");
    });
    expect(await page("ann-again")).not.toBeNull();
  });

  it("is not there for an account that has not finished registering", async () => {
    const half = await owner<string>("insert into auth.users (email_confirmed_at) values (now()) returning id");
    await rows(half, "insert into nudge.portfolios (slug, display_name, published_at) values ('half', 'Half', now())");
    expect(await page("half")).toBeNull();
    await rows(a, "insert into nudge.portfolios (slug, display_name, published_at) values ('ann', 'Ann', now())");
    await db.query("update auth.users set email_confirmed_at = null where id = $1", [a]);
    expect(await page("ann")).toBeNull();
  });

  it("cannot be replaced or dropped by a student", async () => {
    await expect(rows(a, "create or replace function public.nudge_published_portfolio(p_slug text) returns jsonb language sql as $$ select '{}'::jsonb $$")).rejects.toThrow(/must be owner|permission denied/);
    await expect(rows(a, "drop function public.nudge_published_portfolio(text)")).rejects.toThrow(/must be owner|permission denied/);
  });
});
