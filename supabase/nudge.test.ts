// Tests of the Nudge schema: every migration is loaded into PGlite and the access rules are
// tried as a signed-out visitor and as two students.
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { basename } from "node:path";
import { as, createTestDatabase, migrationFiles } from "./testing/database";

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

beforeEach(async () => {
  db = await createTestDatabase();
  a = await newUser();
  b = await newUser();
});

afterEach(async () => {
  await db.close();
});

const OWNED = [
  ["contacts", "full_name", "'Ann'", "full_name = 'Bea'"],
  ["applications", "title", "'Intern'", "title = 'Other'"],
  ["answers", "question, answer", "'Why?', 'Because'", "answer = 'Changed'"],
  ["rules", "auto_apply", "false", "paused = true"],
  ["linked_accounts", "provider", "'google'", "status = 'ok'"],
  ["calendar_events", "title, starts_at", "'Call', now()", "title = 'Moved'"],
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

  it("refuses a row written for someone else", async () => {
    await expect(
      rows(b, `insert into ${t} (user_id, ${cols}) values ($1, ${vals})`, [a]),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("profiles", () => {
  it("are created and changed by their owner, never deleted, and private", async () => {
    await rows(a, "insert into nudge.profiles (id) values ($1)", [a]);
    await expect(rows(a, "insert into nudge.profiles (id) values ($1)", [b])).rejects.toThrow(/row-level security/);
    expect(await rows(a, "update nudge.profiles set updated_at = now() returning 1")).toHaveLength(1);
    expect(await rows(b, "select 1 from nudge.profiles")).toHaveLength(0);
    await expect(rows(a, "delete from nudge.profiles")).rejects.toThrow(/permission denied/);
  });
});

describe("a signed-out visitor", () => {
  it("reads nothing in schema nudge", async () => {
    for (const t of ["companies", "jobs", "contacts", "activity_log", "profiles"]) {
      await expect(rows(null, `select 1 from nudge.${t}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("shared tables", () => {
  it("are read by a student and written only by the server", async () => {
    const company = await owner<string>("insert into nudge.companies (name) values ('Acme') returning id");
    const source = await owner<string>("insert into nudge.job_sources (slug, name) values ('s', 'S') returning id");
    await db.query("insert into nudge.jobs (company_id, source_id, title) values ($1, $2, 'Dev')", [company, source]);
    await db.query("insert into nudge.curated_items (kind, title) values ('event', 'Fair')");
    for (const t of ["companies", "job_sources", "jobs", "curated_items"]) {
      expect((await rows(a, `select 1 from nudge.${t}`)).length).toBeGreaterThan(0);
    }
    await expect(rows(a, "insert into nudge.companies (name) values ('X')")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "update nudge.jobs set title = 'X'")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.curated_items")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "insert into nudge.job_sources (slug, name) values ('t', 'T')")).rejects.toThrow(/permission denied/);
  });
});

describe("composite foreign keys", () => {
  it("refuse an event pointing at another student's application", async () => {
    const [app] = await rows(a, "insert into nudge.applications (title) values ('Mine') returning id");
    await expect(
      rows(b, "insert into nudge.application_events (application_id, kind) values ($1, 'note')", [app.id]),
    ).rejects.toThrow(/foreign key/);
    await expect(
      rows(b, "insert into nudge.calendar_events (title, starts_at, application_id) values ('x', now(), $1)", [app.id]),
    ).rejects.toThrow(/foreign key/);
    // The owner can.
    await rows(a, "insert into nudge.application_events (application_id, kind) values ($1, 'note')", [app.id]);
  });

  it("refuse a calendar event pointing at another student's contact", async () => {
    const [contact] = await rows(a, "insert into nudge.contacts (full_name) values ('Ann') returning id");
    await expect(
      rows(b, "insert into nudge.calendar_events (title, starts_at, contact_id) values ('x', now(), $1)", [contact.id]),
    ).rejects.toThrow(/foreign key/);
  });

  it("clear the link, not the owner, when the application is deleted", async () => {
    const [app] = await rows(a, "insert into nudge.applications (title) values ('Mine') returning id");
    await rows(a, "insert into nudge.calendar_events (title, starts_at, application_id) values ('x', now(), $1)", [app.id]);
    await rows(a, "delete from nudge.applications");
    expect(await rows(a, "select user_id, application_id from nudge.calendar_events")).toEqual([
      { user_id: a, application_id: null },
    ]);
  });

  it("allow an application for a job once per student", async () => {
    const job = await owner<string>("insert into nudge.jobs (title) values ('Dev') returning id");
    await rows(a, "insert into nudge.applications (job_id) values ($1)", [job]);
    await expect(rows(a, "insert into nudge.applications (job_id) values ($1)", [job])).rejects.toThrow(/duplicate/);
    await rows(b, "insert into nudge.applications (job_id) values ($1)", [job]);
  });
});

describe("activity_log", () => {
  it("only lets a student add lines as themselves", async () => {
    await rows(a, "insert into nudge.activity_log (action) values ('opened')");
    expect(await rows(a, "select actor from nudge.activity_log")).toEqual([{ actor: "student" }]);
    expect(await rows(b, "select 1 from nudge.activity_log")).toHaveLength(0);
    await expect(rows(a, "update nudge.activity_log set action = 'x'")).rejects.toThrow(/permission denied/);
    await expect(rows(a, "delete from nudge.activity_log")).rejects.toThrow(/permission denied/);
    await expect(
      rows(a, "insert into nudge.activity_log (action, actor) values ('x', 'system')"),
    ).rejects.toThrow(/row-level security/);
  });

  it("stamps a student's line with the time it was written, whatever time was sent", async () => {
    for (const at of ["2000-01-01T00:00:00Z", "2999-01-01T00:00:00Z"]) {
      const [row] = await rows(
        a,
        "insert into nudge.activity_log (action, at) values ('x', $1) returning at = now() as now",
        [at],
      );
      expect(row.now).toBe(true);
    }
    expect(
      await owner("select count(*)::int from nudge.activity_log where at < now() - interval '1 hour' or at > now() + interval '1 hour'"),
    ).toBe(0);
  });

  it("cannot be switched off by a student", async () => {
    await expect(rows(a, "alter table nudge.activity_log disable trigger activity_log_at_now")).rejects.toThrow(
      /must be owner|permission denied/,
    );
    await expect(rows(a, "drop trigger activity_log_at_now on nudge.activity_log")).rejects.toThrow(
      /must be owner|permission denied/,
    );
  });

  it("lets the server write an earlier time", async () => {
    await db.transaction(async (tx) => {
      await tx.exec("set local role service_role");
      await tx.query("insert into nudge.activity_log (user_id, action, actor, at) values ($1, 'import', 'system', '2000-01-01T00:00:00Z')", [a]);
    });
    expect(await owner("select extract(year from at)::int from nudge.activity_log")).toBe(2000);
  });
});

describe("documents", () => {
  it("must live in the student's own folder", async () => {
    await rows(a, "insert into nudge.documents (storage_path, file_name) values ($1, 'cv.pdf')", [`${a}/cv.pdf`]);
    await expect(
      rows(a, "insert into nudge.documents (storage_path, file_name) values ($1, 'cv.pdf')", [`${b}/cv2.pdf`]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      rows(a, "insert into nudge.documents (storage_path, file_name) values ('cv3.pdf', 'cv.pdf')"),
    ).rejects.toThrow(/check constraint/);
  });
});

// Everything outside the Nudge schemas that a migration could change: privileges on schemas,
// tables, sequences and functions, default privileges, policies, triggers and roles. The
// storage policies of 20261202000003 are expected and named "nudge: ...".
const OUTSIDE_NUDGE = `
  select 'schema ' || nspname || ' ' || coalesce(nspacl::text, '') as line
    from pg_namespace where nspname not in ('nudge', 'nudge_private')
  union all
  select 'relation ' || n.nspname || '.' || c.relname || ' ' || coalesce(c.relacl::text, '')
    || ' rls=' || c.relrowsecurity
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname not in ('nudge', 'nudge_private', 'pg_catalog', 'information_schema', 'pg_toast')
  union all
  select 'function ' || p.oid::regprocedure::text || ' ' || coalesce(p.proacl::text, '')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('nudge', 'nudge_private', 'pg_catalog', 'information_schema')
  union all
  select 'default ' || defaclrole::regrole::text || ' ' || defaclnamespace || ' ' || defaclobjtype::text
    || ' ' || defaclacl::text from pg_default_acl
  union all
  select 'policy ' || schemaname || '.' || tablename || ' ' || policyname || ' '
    || coalesce(qual, '') || ' ' || coalesce(with_check, '')
    from pg_policies
    where schemaname not in ('nudge', 'nudge_private')
      and not (schemaname = 'storage' and policyname like 'nudge: %')
  union all
  select 'trigger ' || tgrelid::regclass::text || ' ' || tgname || ' ' || tgenabled::text
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where not tgisinternal and n.nspname not in ('nudge', 'nudge_private')
  union all
  select 'role ' || rolname || ' ' || rolsuper || rolinherit || rolcreaterole || rolbypassrls
    || ' ' || coalesce((select string_agg(m.roleid::regrole::text, ',' order by m.roleid::regrole::text)
      from pg_auth_members m where m.member = r.oid), '')
    from pg_roles r
  order by 1`;

describe("DelftRate", () => {
  it("keeps its tables closed to anon", async () => {
    await expect(rows(null, "select 1 from public.profiles")).rejects.toThrow(/permission denied/);
    // The programme list is public; which programmes there are is not this test's business.
    expect((await rows(null, "select id from public.programmes")).length).toBeGreaterThan(0);
  });

  // Built with every migration and with every migration except the Nudge ones, so it keeps
  // working when ordinary migrations come after the Nudge files.
  it("is untouched by the Nudge migrations: no grant, default, policy, trigger or role changes beyond the planned ones", async () => {
    const isNudge = (f: string) => /_nudge_/.test(f);
    expect(migrationFiles().some((f) => isNudge(basename(f)))).toBe(true);
    const without = await createTestDatabase({ only: (f) => !isNudge(f) });
    try {
      const snapshot = async (d: PGlite) => (await d.query<{ line: string }>(OUTSIDE_NUDGE)).rows.map((r) => r.line);
      // The planned exceptions. 20261202000005 adds the read-only check that the account
      // page asks before it removes a student's Nudge files (see account-deletion.test.ts for
      // its rights); delete_own_account itself keeps its rights. 20261207000005 adds the
      // function behind a published portfolio page, open to signed-out visitors on purpose
      // (see nudge-portfolio.test.ts for what it returns).
      const planned = [
        "function own_account_deletion_refusal() {postgres=X/postgres,service_role=X/postgres,authenticated=X/postgres}",
        "function private.account_deletion_refusal(uuid) {postgres=X/postgres}",
        "function nudge_published_portfolio(text) {postgres=X/postgres,service_role=X/postgres,anon=X/postgres,authenticated=X/postgres}",
      ];
      const withNudge = await snapshot(db);
      expect(withNudge).toEqual(expect.arrayContaining(planned));
      expect(withNudge.filter((line) => !planned.includes(line))).toEqual(await snapshot(without));
    } finally {
      await without.close();
    }
  });
});
