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

import { safeNextPath } from "@/lib/auth/routes";
import { GET } from "./route";

const ORIGIN = "https://delftrate.example";

function get(headers: Record<string, string> = {}, query = "") {
  return GET(new Request(`${ORIGIN}/start-rating${query}`, { headers }));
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
    expectRedirect(await get(), "/login?next=%2Fstart-rating");
    expect(mocks.getStartRatingPath).not.toHaveBeenCalled();
  });

  it("sends a student without a profile to the account page", async () => {
    mocks.getProfile.mockResolvedValue(null);
    expectRedirect(await get(), "/account");
    expect(mocks.getStartRatingPath).not.toHaveBeenCalled();
  });

  it("sends a student to the path found, for their own ratings", async () => {
    expectRedirect(await get(), "/courses/AE1111");
    expect(mocks.getStartRatingPath).toHaveBeenCalledWith(
      "user-1",
      { programme: "AE", year: 2 },
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
  });

  it("sends a student with nothing open to the home page", async () => {
    mocks.getStartRatingPath.mockResolvedValue(null);
    expectRedirect(await get(), "/");
  });

  it("uses the chosen programme and the id of nobody under View as", async () => {
    mocks.getViewAs.mockResolvedValue({ programme: "TN", year: 3 });
    mocks.getProfile.mockResolvedValue(null);
    expectRedirect(await get(), "/courses/AE1111");
    expect(mocks.getStartRatingPath).toHaveBeenCalledWith("nobody", { programme: "TN", year: 3 }, expect.any(String));
  });

  it("ends at the home page when the read fails", async () => {
    mocks.getStartRatingPath.mockRejectedValue(new Error("boom"));
    expectRedirect(await get(), "/");
    expect(console.error).toHaveBeenCalled();
  });

  it("ends at the home page when the session cannot be read", async () => {
    mocks.getCurrentUser.mockRejectedValue(new Error("boom"));
    expectRedirect(await get(), "/");
  });

  it("sends paths, not the origin of the request, which behind another host is the server's own", async () => {
    const response = await GET(new Request("http://localhost:3000/start-rating"));
    expect(response.headers.get("location")).toBe("/courses/AE1111");
  });

  it("ends at the home page when the rate states are late", async () => {
    mocks.getStartRatingPath.mockRejectedValue(new Error("No answer within 8000 ms."));
    expectRedirect(await get(), "/");
  });
});

describe("the calendar the button was pressed on", () => {
  it("is carried on to the course", async () => {
    expectRedirect(await get({}, "?from=2-old"), "/courses/AE1111?from=2-old");
    expectRedirect(await get({}, "?from=1"), "/courses/AE1111?from=1");
  });

  it("is added after the query of a part page address", async () => {
    mocks.getStartRatingPath.mockResolvedValue("/courses/AE1110/part/ii");
    expectRedirect(await get({}, "?from=3-new"), "/courses/AE1110/part/ii?from=3-new");
  });

  it("is kept through the login page", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expectRedirect(await get({}, "?from=2-old"), `/login?next=${encodeURIComponent("/start-rating?from=2-old")}`);
    // The login page sends the student on to that address after signing in.
    expect(safeNextPath("/start-rating?from=2-old")).toBe("/start-rating?from=2-old");
  });

  it("is not carried to the home page or the account page", async () => {
    mocks.getStartRatingPath.mockResolvedValue(null);
    expectRedirect(await get({}, "?from=2-old"), "/");
    mocks.getProfile.mockResolvedValue(null);
    expectRedirect(await get({}, "?from=2-old"), "/account");
  });

  it.each(["https://evil.example", "//evil.example", "/courses/X", "9", "2-old&x=1", "2-mid", ""])(
    "drops a value the calendar does not make (%s)",
    async (value) => {
      expectRedirect(await get({}, `?from=${encodeURIComponent(value)}`), "/courses/AE1111");
      mocks.getCurrentUser.mockResolvedValueOnce(null);
      expectRedirect(await get({}, `?from=${encodeURIComponent(value)}`), "/login?next=%2Fstart-rating");
    },
  );
});
