// The redirects of next.config.ts, matched with the path matcher of Next.js itself.
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { compileNonPath } from "next/dist/shared/lib/router/utils/prepare-destination";
import { describe, expect, it } from "vitest";
import { practiceFor } from "./lib/practice";
import nextConfig from "./next.config";

async function redirectOf(path: string): Promise<string | null> {
  for (const rule of (await nextConfig.redirects?.()) ?? []) {
    const params = getPathMatch(rule.source, { removeUnnamedParams: true, strict: true })(path);
    if (params) return compileNonPath(rule.destination, params);
  }
  return null;
}

describe("the redirects", () => {
  it("send the old Calculus 1A booklet addresses to the new part slug", async () => {
    for (const kind of ["knowledge", "exams"])
      expect(await redirectOf(`/courses/WI1421LR/booklet/${kind}/part-a`)).toBe(`/courses/WI1421LR/booklet/${kind}/calculus-1a`);
  });

  it("send the booklets that a practice page replaced to that page", async () => {
    for (const kind of ["knowledge", "exams"]) {
      for (const part of ["part-b", "calculus-1b"])
        expect(await redirectOf(`/courses/WI1421LR/booklet/${kind}/${part}`)).toBe(practiceFor("WI1421LR", "calculus-1b")!.href);
      for (const code of ["AE1108-I", "AE1110-II", "AE1130-II"])
        expect(await redirectOf(`/courses/${code}/booklet/${kind}`)).toBe(practiceFor(code, null)!.href);
    }
  });

  it("leave every other address alone", async () => {
    expect(await redirectOf("/courses/WI1421LR/booklet/knowledge/calculus-1a")).toBeNull();
    expect(await redirectOf("/courses/WI1421LR/booklet/other/part-a")).toBeNull();
    expect(await redirectOf("/courses/AE1111-II/booklet/knowledge/part-a")).toBeNull();
    expect(await redirectOf("/courses/AE1111-II/booklet/knowledge")).toBeNull();
    expect(await redirectOf("/courses/AE1108-I/booklet/other")).toBeNull();
    expect(await redirectOf("/courses/AE1108-I")).toBeNull();
    expect(await redirectOf("/courses/WI1421LR/booklet/knowledge/part-a/more")).toBeNull();
  });

  it("are not permanent", async () => {
    for (const rule of (await nextConfig.redirects?.()) ?? []) expect(rule.permanent).toBe(false);
  });
});
