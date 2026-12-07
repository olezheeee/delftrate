// Tests of the fixes from the release review of 7 December (20261207000007).
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { as, createTestDatabase } from "./testing/database";

vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Row = Record<string, unknown>;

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

async function worker(sql: string, params: unknown[] = []): Promise<Row[]> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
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

// Characters that take no room or look like a space, always written as escapes.
const TAG_LETTERS = String.fromCodePoint(0xe0041, 0xe0042);
const UNSEEN = [TAG_LETTERS, String.fromCodePoint(0xe0100), String.fromCodePoint(0x1d173), String.fromCodePoint(0x1bca0), "\uFFF9", "\u180F", "\u200D", "\u200C", "\u00A0", "\u3164", "\u00AD", "\u200E", "\u2800", "\u00A0\u200D \u3000"];

describe("a saved login's site", () => {
  const SEALED = "A".repeat(300);
  const save = (site: string) =>
    rows(a, "insert into nudge.vault_credentials (site, username_hint, sealed, key_id) values ($1, 'o***', $2, '0123456789abcdef')", [site, SEALED]);

  it.each(["0x7f.0.0.1", "0xa9.0xfe.0xa9.0xfe", "0x7f.1", "10.0.0.0x5", "example.0x10", "example.123", "a.b-", "example.1a"])(
    "cannot be %s",
    async (site) => {
      await expect(save(site)).rejects.toThrow(/check constraint/);
    },
  );

  it.each(["careers.asml.com", "jobs.example.co.uk", "0x7f.example.com", "123.example.nl", "example.xn--p1ai"])("can be %s", async (site) => {
    await save(site);
  });
});

describe("texts a public page shows", () => {
  it("a fact is plain text with something to see", async () => {
    const add = (body: string) => rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', $1)", [body]);
    for (const bad of UNSEEN) {
      await expect(add(bad)).rejects.toThrow(/check constraint/);
    }
    // A direction override or a bell is taken out, so what is stored and shown is plain.
    expect((await rows(a, "insert into nudge.profile_facts (kind, body) values ('skill', $1) returning body", ["\u202Egnp.exe\u0007"]))[0].body).toBe("gnp.exe");
    await add("Built a wind tunnel.\n\n\tMeasured drag on three models.");
    // What a CV file leaves in a text is taken out, not refused; a line separator becomes a line break.
    const [cleaned] = await worker(
      "insert into nudge.profile_facts (user_id, kind, body, source) values ($1, 'experience', $2, 'cv') returning body",
      [a, "\uFEFFIntern\u200B at ASML\f\u2028Second line\u2060"],
    );
    expect(cleaned.body).toBe("Intern at ASML\nSecond line");
    // Cleaning alone does not unconfirm a fact.
    await rows(a, "update nudge.profile_facts set confirmed_at = now() where source = 'cv'");
    const [same] = await rows(a, "update nudge.profile_facts set body = $1 where source = 'cv' returning confirmed_at is not null as confirmed", ["Intern at ASML\nSecond line\u200B"]);
    expect(same.confirmed).toBe(true);
    await add("Zoë · 日本語 · 👩\u200D🚀 · فارسی\u200Cنویسی");
    await expect(rows(a, "update nudge.profile_facts set body = $1", ["\u202E\u200B"])).rejects.toThrow(/check constraint/);
  });

  it("a name has something to see", async () => {
    for (const bad of UNSEEN) {
      await expect(rows(a, "insert into nudge.portfolios (slug, display_name) values ('ann', $1)", [bad])).rejects.toThrow(/check constraint/);
    }
    // Such characters inside a name are fine.
    await rows(a, "insert into nudge.portfolios (slug, display_name) values ('ann', $1)", ["Ann\u00A0de\u00A0Vries"]);
  });

  it("a skill, language, role or tag has something to see", async () => {
    await rows(a, "insert into nudge.profiles (id) values ($1)", [a]);
    for (const bad of UNSEEN) {
      for (const column of ["skills", "languages", "target_roles"]) {
        await expect(rows(a, `update nudge.profiles set ${column} = $1`, [["ok", bad]])).rejects.toThrow(/check constraint/);
      }
      await expect(rows(a, "insert into nudge.answers (question, answer, tags) values ('q', 'a', $1)", [[bad]])).rejects.toThrow(/check constraint/);
    }
    await rows(a, "update nudge.profiles set skills = $1, countries = $2", [["C++", "Finite\u00A0elements", "👩\u200D🚀"], ["NL"]]);
    // The earlier rules still hold.
    await expect(rows(a, "update nudge.profiles set skills = $1", [["a\nb"]])).rejects.toThrow(/check constraint/);
    await expect(rows(a, "update nudge.profiles set countries = $1", [["nl"]])).rejects.toThrow(/check constraint/);
  });

  it("hold for the server too, which can write all of them", async () => {
    await worker("insert into nudge.profiles (id, skills) values ($1, $2)", [a, ["Python"]]);
    await worker("insert into nudge.profile_facts (user_id, kind, body) values ($1, 'skill', 'Python')", [a]);
    await worker("insert into nudge.portfolios (user_id, slug, display_name) values ($1, 'ann', 'Ann')", [a]);
    await expect(worker("update nudge.profiles set skills = $1", [["\u00A0"]])).rejects.toThrow(/check constraint/);
    await expect(worker("update nudge.profile_facts set body = $1", ["\u200D"])).rejects.toThrow(/check constraint/);
    await expect(worker("update nudge.profiles set skills = $1", [[TAG_LETTERS]])).rejects.toThrow(/check constraint/);
    await expect(worker("update nudge.portfolios set display_name = $1", ["\u3164"])).rejects.toThrow(/check constraint/);
  });

  it("the helper is not for signed-out visitors", async () => {
    await expect(rows(null, "select nudge_private.has_visible_text('a')")).rejects.toThrow(/permission denied/);
  });
});

describe("the row limit", () => {
  it("lets a student at the limit save an existing row with an upsert, and still refuses a new one", async () => {
    await rows(a, "insert into nudge.writing_samples (title, body) select 't' || i, 'b' from generate_series(1, 50) i");
    const [first] = await rows(a, "select id from nudge.writing_samples where title = 't1'");
    expect(
      await rows(a, "insert into nudge.writing_samples (id, title, body) values ($1, 't1', 'edited') on conflict (id) do update set body = excluded.body returning body", [first.id]),
    ).toEqual([{ body: "edited" }]);
    await expect(
      rows(a, "insert into nudge.writing_samples (id, title, body) values (gen_random_uuid(), 'new', 'b') on conflict (id) do update set body = excluded.body"),
    ).rejects.toMatchObject({ code: "54000" });
    await expect(rows(a, "insert into nudge.writing_samples (title, body) values ('new', 'b')")).rejects.toMatchObject({ code: "54000" });
    expect(await owner("select count(*)::int from nudge.writing_samples")).toBe(50);
  });

  it("gives nothing away about another student's rows, and does not let their row be taken over", async () => {
    await db.query("insert into nudge.writing_samples (user_id, title, body) values ($1, 'anns', 'b')", [a]);
    const anns = await owner<string>("select id from nudge.writing_samples limit 1");
    await rows(b, "insert into nudge.writing_samples (title, body) select 't' || i, 'b' from generate_series(1, 50) i");
    // Bea is at the limit: an id that exists for Ann and one that exists for nobody get the same answer.
    for (const id of [anns, "00000000-0000-0000-0000-000000000000"]) {
      await expect(
        rows(b, "insert into nudge.writing_samples (id, title, body) values ($1, 'mine', 'b') on conflict (id) do update set body = 'taken'", [id]),
      ).rejects.toMatchObject({ code: "54000" });
    }
    // Below the limit the upsert on Ann's row is refused by its policy.
    await rows(b, "delete from nudge.writing_samples where title = 't1'");
    await expect(
      rows(b, "insert into nudge.writing_samples (id, title, body) values ($1, 'mine', 'b') on conflict (id) do update set body = 'taken'", [anns]),
    ).rejects.toThrow(/row-level security/);
    expect(await owner("select count(*)::int from nudge.writing_samples where body = 'taken'")).toBe(0);
  });

  it("does not let the server move another student's row to a student at the limit", async () => {
    await db.query("insert into nudge.writing_samples (user_id, title, body) values ($1, 'anns', 'b')", [a]);
    const anns = await owner<string>("select id from nudge.writing_samples limit 1");
    await db.query("insert into nudge.writing_samples (user_id, title, body) select $1, 't' || i, 'b' from generate_series(1, 50) i", [b]);
    await expect(
      worker("insert into nudge.writing_samples (id, user_id, title, body) values ($1, $2, 'x', 'b') on conflict (id) do update set user_id = excluded.user_id", [anns, b]),
    ).rejects.toMatchObject({ code: "54000" });
  });

  it("lets the server upsert an existing row at the limit too", async () => {
    await db.query("insert into nudge.profile_facts (user_id, kind, body) select $1, 'skill', 'fact ' || i from generate_series(1, 500) i", [a]);
    const id = await owner<string>("select id from nudge.profile_facts limit 1");
    await worker("insert into nudge.profile_facts (id, user_id, kind, body) values ($1, $2, 'skill', 'x') on conflict (id) do update set source = 'cv'", [id, a]);
    await expect(worker("insert into nudge.profile_facts (user_id, kind, body) values ($1, 'skill', 'x')", [a])).rejects.toMatchObject({ code: "54000" });
  });
});

describe("employer feeds", () => {
  const add = (kind: string, board: string) => worker("insert into nudge.employer_feeds (kind, board) values ($1, $2)", [kind, board]);

  it("tell career pages apart by their exact address", async () => {
    await add("career_page", "https://acme.example/Jobs");
    await add("career_page", "https://acme.example/jobs");
    await expect(add("career_page", "https://acme.example/jobs")).rejects.toThrow(/duplicate/);
    // The scheme and the host are in lower case, so the same page cannot be written two ways.
    for (const bad of ["https://ACME.example/jobs", "HTTPS://acme.example/jobs", "acme.example/jobs", "ftp://acme.example", "https://", "https://acme .example/"]) {
      await expect(add("career_page", bad)).rejects.toThrow(/check constraint/);
    }
    await add("career_page", "https://acme.example");
    await add("career_page", "http://jobs.acme.example:8080/Open?Team=AE#Top");
    // A long address in another script fits.
    await add("career_page", "https://пример.example/" + "я".repeat(1970));
  });

  it("still keep one hiring-system board whatever its capitals, and keep its name short", async () => {
    await add("greenhouse", "Acme");
    await expect(add("greenhouse", "acme")).rejects.toThrow(/duplicate/);
    await add("lever", "acme");
    await expect(add("ashby", "x".repeat(201))).rejects.toThrow(/check constraint/);
    await add("ashby", "x".repeat(200));
  });
});

describe("a takedown", () => {
  it("says in the database what it does not survive", async () => {
    expect(
      await owner("select col_description('nudge.portfolios'::regclass, (select attnum from pg_attribute where attrelid = 'nudge.portfolios'::regclass and attname = 'taken_down_at'))"),
    ).toMatch(/registers again starts without it/);
  });
});
