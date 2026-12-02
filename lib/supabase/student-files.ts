import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseSecretEnv } from "./env";

// The private Storage bucket of the sister app Nudge (20261202000003_nudge_file_storage.sql).
// Every object of a student sits under `<user id>/`.
export const STUDENT_FILES_BUCKET = "student-files";

// What removeFolder needs of a Storage bucket (supabase.storage.from(bucket)), so it can be
// tested with a fake.
export type FolderBucket = {
  list(
    path: string,
    options: { limit: number; offset: number; sortBy: { column: string; order: string } },
  ): PromiseLike<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
  remove(paths: string[]): PromiseLike<{ error: unknown }>;
};

const PAGE = 100;
// The Storage API removes at most 1000 objects per call.
const REMOVE_BATCH = 1000;

// Every object under `folder`, nested folders included. The Storage API lists one level at
// a time; an entry without an id is a folder.
async function listAll(bucket: FolderBucket, folder: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await bucket.list(folder, {
      limit: PAGE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error || !data) throw error ?? new Error("Storage list returned nothing");
    for (const entry of data) {
      const path = `${folder}/${entry.name}`;
      if (entry.id === null) files.push(...(await listAll(bucket, path)));
      else files.push(path);
    }
    if (data.length < PAGE) return files;
  }
}

// Removes every object under `folder`. Lists everything first and removes after, so the
// pages of the listing do not shift while it is read. Throws when anything fails.
export async function removeFolder(bucket: FolderBucket, folder: string): Promise<number> {
  const files = await listAll(bucket, folder);
  for (let i = 0; i < files.length; i += REMOVE_BATCH) {
    const { error } = await bucket.remove(files.slice(i, i + REMOVE_BATCH));
    if (error) throw error;
  }
  return files.length;
}

// Removes all of a student's Nudge files, with the project's secret key: Storage checks
// no policy for it, and the student's own session may already be gone. The client never
// leaves this function and only ever touches `<userId>/` in this one bucket. Throws when
// anything could not be listed or removed.
export async function removeStudentFiles(userId: string): Promise<number> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Not a user id");
  const { url, secretKey } = supabaseSecretEnv();
  const storage = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).storage;
  return removeFolder(storage.from(STUDENT_FILES_BUCKET), userId);
}
