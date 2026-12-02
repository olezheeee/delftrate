import { describe, expect, it, vi } from "vitest";
import { removeFolder, removeStudentFiles, type FolderBucket } from "./student-files";

// A fake Storage bucket: lists one level at a time like the Storage API (folders have no
// id) and pages with limit and offset.
function fakeBucket(paths: string[], fail: { list?: boolean; remove?: boolean } = {}) {
  const stored = new Set(paths);
  const listCalls: { path: string; offset: number }[] = [];
  const removed: string[][] = [];
  const bucket: FolderBucket = {
    async list(path, { limit, offset }) {
      listCalls.push({ path, offset });
      if (fail.list) return { data: null, error: new Error("list failed") };
      const level = new Map<string, string | null>();
      for (const p of stored) {
        if (!p.startsWith(path + "/")) continue;
        const [first, ...rest] = p.slice(path.length + 1).split("/");
        level.set(first, rest.length ? null : "file-id");
      }
      const entries = [...level].sort().map(([name, id]) => ({ name, id }));
      return { data: entries.slice(offset, offset + limit), error: null };
    },
    async remove(batch) {
      if (fail.remove) return { error: new Error("remove failed") };
      removed.push(batch);
      for (const p of batch) stored.delete(p);
      return { error: null };
    },
  };
  return { bucket, stored, listCalls, removed };
}

const U = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-2222-3333-4444-555555555555";

describe("removeFolder", () => {
  it("removes everything under the folder, nested folders included, and nothing else", async () => {
    const fake = fakeBucket([
      `${U}/cv/a.pdf`,
      `${U}/cv/old/b.pdf`,
      `${U}/linkedin/export.zip`,
      `${U}/top.txt`,
      `${OTHER}/cv/a.pdf`,
      `${U}x/cv/a.pdf`,
    ]);

    expect(await removeFolder(fake.bucket, U)).toBe(4);

    expect([...fake.stored].sort()).toEqual([`${OTHER}/cv/a.pdf`, `${U}x/cv/a.pdf`].sort());
  });

  it("reads every page of a long listing and removes in batches of at most 1000", async () => {
    const many = Array.from({ length: 2345 }, (_, i) => `${U}/generated/${String(i).padStart(5, "0")}.pdf`);
    const fake = fakeBucket(many);

    expect(await removeFolder(fake.bucket, U)).toBe(2345);

    expect(fake.stored.size).toBe(0);
    expect(fake.removed.map((b) => b.length)).toEqual([1000, 1000, 345]);
    expect(fake.listCalls.filter((c) => c.path === `${U}/generated`).length).toBe(24);
  });

  it("does nothing for an empty folder", async () => {
    const fake = fakeBucket([]);
    expect(await removeFolder(fake.bucket, U)).toBe(0);
    expect(fake.removed).toEqual([]);
  });

  it("throws when listing fails, before removing anything", async () => {
    const fake = fakeBucket([`${U}/a.pdf`], { list: true });
    await expect(removeFolder(fake.bucket, U)).rejects.toThrow("list failed");
    expect(fake.stored.size).toBe(1);
  });

  it("throws when removing fails", async () => {
    const fake = fakeBucket([`${U}/a.pdf`], { remove: true });
    await expect(removeFolder(fake.bucket, U)).rejects.toThrow("remove failed");
  });
});

describe("removeStudentFiles", () => {
  it("refuses anything that is not a user id, so it cannot reach another folder", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_x");
    for (const bad of ["", "..", `${U}/..`, `${U}/cv`]) {
      await expect(removeStudentFiles(bad)).rejects.toThrow(/Not a user id/);
    }
    vi.unstubAllEnvs();
  });
});
