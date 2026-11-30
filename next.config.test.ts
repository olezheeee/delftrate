// The redirects of next.config.ts, matched with the path matcher of Next.js itself.
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { compileNonPath } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

async function redirectOf(path: string): Promise<string | null> {
  for (const rule of (await nextConfig.redirects?.()) ?? []) {
    const params = getPathMatch(rule.source, { removeUnnamedParams: true, strict: true })(path);
    if (params) return compileNonPath(rule.destination, params);
  }
  return null;
}

describe("the redirects", () => {
  it("send the old Calculus I booklet addresses to the new part slugs", async () => {
    for (const kind of ["knowledge", "exams"]) {
      expect(await redirectOf(`/courses/WI1421LR/booklet/${kind}/part-a`)).toBe(`/courses/WI1421LR/booklet/${kind}/calculus-1a`);
      expect(await redirectOf(`/courses/WI1421LR/booklet/${kind}/part-b`)).toBe(`/courses/WI1421LR/booklet/${kind}/calculus-1b`);
    }
  });

  it("leave every other address alone", async () => {
    expect(await redirectOf("/courses/WI1421LR/booklet/knowledge/calculus-1a")).toBeNull();
    expect(await redirectOf("/courses/WI1421LR/booklet/other/part-a")).toBeNull();
    expect(await redirectOf("/courses/AE1111-II/booklet/knowledge/part-a")).toBeNull();
    expect(await redirectOf("/courses/WI1421LR/booklet/knowledge/part-a/more")).toBeNull();
  });

  it("are not permanent", async () => {
    for (const rule of (await nextConfig.redirects?.()) ?? []) expect(rule.permanent).toBe(false);
  });
});
