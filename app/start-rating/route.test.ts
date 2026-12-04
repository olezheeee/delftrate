import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getProfile: vi.fn(),
  getViewAs: vi.fn(),
  getStartRatingPath: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentUser: mocks.getCurrentUser, getProfile: mocks.getProfile }));
vi.mock("@/lib/auth/view-as", () => ({ getViewAs: mocks.getViewAs }));
vi.mock("@/lib/start-rating-data", () => ({ getStartRatingPath: mocks.getStartRatingPath }));
vi.mock("@/lib/rating-states-data", () => ({ NO_RATER_ID: "nobody" }));

import { GET } from "./route";

const ORIGIN = "https://delftrate.example";

function get(headers: Record<string, string> = {}) {
  return GET(new Request(`${ORIGIN}/start-rating`, { headers }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1", email: "a@student.tudelft.nl" });
  mocks.getProfile.mockResolvedValue({ programme_id: "AE", year: 2, is_admin: false });
  mocks.getViewAs.mockResolvedValue(null);
  mocks.getStartRatingPath.mockResolvedValue("/courses/AE1111");
});

function expectRedirect(response: Response, location: string) {
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(location);
  expect(response.headers.get("cache-control")).toBe("no-store");
}

describe("a fetch by the Next.js router", () => {
  it.each<Record<string, string>>([{ rsc: "1" }, { "next-router-prefetch": "1" }])(
    "gets an empty answer and no redirect (%o)",
    async (headers) => {
      const response = await get(headers);
      expect(response.status).toBe(204);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("vary")).toBe("rsc, next-router-prefetch");
      expect(mocks.getCurrentUser).not.toHaveBeenCalled();
      expect(mocks.getStartRatingPath).not.toHaveBeenCalled();
    },
  );
});

describe("a browser visit", () => {
  it("sends a signed-out visitor to the login page", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expectRedirect(await get(), `${ORIGIN}/login?next=%2Fstart-rating`);
    expect(mocks.getStartRatingPath).not.toHaveBeenCalled();
  });

  it("sends a student without a profile to the account page", async () => {
    mocks.getProfile.mockResolvedValue(null);
    expectRedirect(await get(), `${ORIGIN}/account`);
    expect(mocks.getStartRatingPath).not.toHaveBeenCalled();
  });

  it("sends a student to the path found, for their own ratings", async () => {
    expectRedirect(await get(), `${ORIGIN}/courses/AE1111`);
    expect(mocks.getStartRatingPath).toHaveBeenCalledWith(
      "user-1",
      { programme: "AE", year: 2 },
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
  });

  it("sends a student with nothing open to the home page", async () => {
    mocks.getStartRatingPath.mockResolvedValue(null);
    expectRedirect(await get(), `${ORIGIN}/`);
  });

  it("uses the chosen programme and the id of nobody under View as", async () => {
    mocks.getViewAs.mockResolvedValue({ programme: "TN", year: 3 });
    mocks.getProfile.mockResolvedValue(null);
    expectRedirect(await get(), `${ORIGIN}/courses/AE1111`);
    expect(mocks.getStartRatingPath).toHaveBeenCalledWith("nobody", { programme: "TN", year: 3 }, expect.any(String));
  });

  it("ends at the home page when the read fails", async () => {
    mocks.getStartRatingPath.mockRejectedValue(new Error("boom"));
    expectRedirect(await get(), `${ORIGIN}/`);
    expect(console.error).toHaveBeenCalled();
  });

  it("ends at the home page when the session cannot be read", async () => {
    mocks.getCurrentUser.mockRejectedValue(new Error("boom"));
    expectRedirect(await get(), `${ORIGIN}/`);
  });
});
