// The read of the student's best lecturer vote on the page of a course whose parts have pages of their own, with a
// fake database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Answer = { data: unknown; error: { message: string } | null };
let answer: Answer = { data: null, error: null };
const filters: { table: string; column: string; value: unknown }[] = [];

function query(table: string) {
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      filters.push({ table, column, value });
      return chain;
    },
    maybeSingle: async () => answer,
  };
  return chain;
}
vi.mock("./supabase/server", () => ({ createClient: async () => ({ from: query }) }));

const { getOwnBest } = await import("./course-sheet-data");

describe("getOwnBest", () => {
  beforeEach(() => {
    filters.length = 0;
    answer = { data: null, error: null };
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads only the signed-in student's vote for this course", async () => {
    answer = { data: { professor_id: "pr1" }, error: null };
    expect(await getOwnBest("c1", "user-1")).toBe("pr1");
    expect(filters).toEqual([
      { table: "best_professor_votes", column: "course_id", value: "c1" },
      { table: "best_professor_votes", column: "user_id", value: "user-1" },
    ]);
  });

  it("is null when the student has not voted", async () => {
    expect(await getOwnBest("c1", "user-1")).toBeNull();
  });

  it("logs a failed read and is null, so the page shows no mark instead of failing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    answer = { data: null, error: { message: "boom" } };
    expect(await getOwnBest("c1", "user-1")).toBeNull();
    expect(log).toHaveBeenCalled();
  });
});
