import { beforeEach, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("next/cache", () => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => ({ id: "u1" }) }));
const getViewAs = vi.fn();
vi.mock("@/lib/auth/view-as", () => ({ getViewAs: () => getViewAs() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { refresh } from "next/cache";
import { submitRating } from "./actions";

const COURSE = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const values = { engagement: 5, understanding: 5, approachability: 5 };
const input = (extra: object = {}) => ({
  courseId: COURSE,
  subject: { difficulty: 5, exam_level: 5, interest: 5 },
  lecturers: [
    { professorId: A, values },
    { professorId: B, values },
  ],
  ...extra,
});
const names = () => rpc.mock.calls.map((call) => call[0]);

beforeEach(() => {
  rpc.mockReset();
  getViewAs.mockReset();
  getViewAs.mockResolvedValue(null);
  vi.mocked(refresh).mockClear();
  rpc.mockResolvedValue({ error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("saves the best lecturer vote once, right after the best lecturer's rating", async () => {
  const result = await submitRating(input({ bestProfessorId: B }));
  expect(result).toEqual({ ok: true, saved: [B, A] });
  expect(names()).toEqual(["submit_rating", "set_best_professor", "submit_rating"]);
  expect(rpc.mock.calls[1][1]).toEqual({ p_course_id: COURSE, p_professor_id: B });
});

it("stops with bestNotSaved when the vote fails, and reloads the page that is out of date", async () => {
  // The exact message of set_best_professor for a course that is no longer taught in parallel.
  rpc
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: { code: "22023", message: "This course does not take a best lecturer vote." } });
  const result = await submitRating(input({ bestProfessorId: B }));
  expect(result).toMatchObject({
    ok: false,
    saved: [B],
    notSaved: [A],
    bestNotSaved: true,
    error: "This course no longer asks for a best lecturer. Reload the page.",
  });
  expect(names()).toEqual(["submit_rating", "set_best_professor"]);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("says only that the lecturer is gone when the vote is refused for a lecturer no longer listed", async () => {
  rpc
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: { code: "23503", message: "insert or update violates foreign key constraint" } });
  const result = await submitRating(input({ bestProfessorId: B }));
  expect(result).toMatchObject({
    ok: false,
    saved: [B],
    notSaved: [A],
    bestNotSaved: true,
    error: "This lecturer is no longer listed for this course.",
  });
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("rates the best lecturer first through the parts on a course with parts, then votes", async () => {
  const PART = "44444444-4444-4444-8444-444444444444";
  const result = await submitRating(
    input({ subject: null, parts: [{ partId: PART, values: { difficulty: 5, exam_level: 5, interest: 5 } }], bestProfessorId: B }),
  );
  expect(result).toEqual({ ok: true, saved: [B, A] });
  expect(names()).toEqual(["submit_part_rating", "set_best_professor", "submit_part_rating"]);
  expect(rpc.mock.calls[0][1]).toMatchObject({ p_professor_id: B, p_part_ids: [PART] });
});

it("makes no vote call without a best lecturer", async () => {
  const result = await submitRating(input());
  expect(result).toEqual({ ok: true, saved: [A, B] });
  expect(names()).toEqual(["submit_rating", "submit_rating"]);
});

it("saves nothing while the owner is viewing as another student", async () => {
  getViewAs.mockResolvedValue({ programme: "AE", year: 1 });
  const result = await submitRating(input());
  expect(result).toEqual({
    ok: false,
    saved: [],
    notSaved: [],
    error: "You are viewing the site as another student. Stop viewing as in the admin panel to rate.",
  });
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  ["a part that has not finished", "You can rate this part once it has finished."],
  ["a lecturer who teaches no finished part", "You can rate this lecturer once a part they teach has finished."],
])("reloads the page instead of counting as signed out when %s is refused", async (_name, message) => {
  rpc.mockResolvedValueOnce({ error: { code: "42501", message } });
  const result = await submitRating(input());
  expect(result).toMatchObject({ ok: false, saved: [] });
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("reloads the page when the best lecturer vote is refused for a part that has not finished", async () => {
  rpc
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: { code: "42501", message: "You can rate this course once it has finished." } });
  const result = await submitRating(input({ bestProfessorId: B }));
  expect(result).toMatchObject({ ok: false, bestNotSaved: true });
  expect(refresh).toHaveBeenCalledTimes(1);
});
