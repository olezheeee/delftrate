import { describe, expect, it } from "vitest";
import { findPartBySlug, partBackLink, partForProfessor, partPagePath, partSlug, partsHaveOwnPages } from "./part-pages";

describe("partSlug", () => {
  it("writes names in lower case with hyphens", () => {
    expect(partSlug("General")).toBe("general");
    expect(partSlug("Flight mechanics")).toBe("flight-mechanics");
    expect(partSlug("Part A")).toBe("part-a");
    expect(partSlug("Physics exam Q3")).toBe("physics-exam-q3");
  });
  it("removes accents", () => {
    expect(partSlug("Électricité à Paris")).toBe("electricite-a-paris");
  });
  it("cuts a long name to 30 characters without a trailing hyphen", () => {
    const slug = partSlug("Introduction to aerospace structures and materials");
    expect(slug.length).toBeLessThanOrEqual(30);
    expect(slug.endsWith("-")).toBe(false);
    expect(partSlug("a".repeat(29) + " bbb")).toBe("a".repeat(29));
  });
  it("gives an empty string when nothing is left", () => {
    expect(partSlug("!!!")).toBe("");
  });
});

describe("partsHaveOwnPages", () => {
  it("is true for several parts in one quarter", () => {
    expect(partsHaveOwnPages([{ quarter: 1 }, { quarter: 1 }, { quarter: 1 }])).toBe(true);
  });
  it("is false for parts in different quarters, for one part and for none", () => {
    expect(partsHaveOwnPages([{ quarter: 1 }, { quarter: 2 }])).toBe(false);
    expect(partsHaveOwnPages([{ quarter: 3 }, { quarter: 4 }])).toBe(false);
    expect(partsHaveOwnPages([{ quarter: 1 }])).toBe(false);
    expect(partsHaveOwnPages([])).toBe(false);
  });
});

describe("findPartBySlug", () => {
  const parts = [{ name: "General" }, { name: "Aerodynamics" }, { name: "Flight mechanics" }];
  it("finds a part", () => {
    expect(findPartBySlug(parts, "flight-mechanics")).toBe(parts[2]);
  });
  it("returns null for an unknown slug and for an empty one", () => {
    expect(findPartBySlug(parts, "nope")).toBeNull();
    expect(findPartBySlug(parts, "")).toBeNull();
  });
  it("returns null when two parts share the slug", () => {
    expect(findPartBySlug([{ name: "A b" }, { name: "A-b" }], "a-b")).toBeNull();
  });
});

describe("partPagePath", () => {
  it("builds the address of a part", () => {
    expect(partPagePath("AE1110-I", "Flight mechanics")).toBe("/courses/AE1110-I/part/flight-mechanics");
  });
  it("encodes the course code", () => {
    expect(partPagePath("A B", "General")).toBe("/courses/A%20B/part/general");
  });
});

describe("partForProfessor", () => {
  const parts = [
    { lecturers: [{ id: "p1" }] },
    { lecturers: [{ id: "p2" }, { id: "p3" }] },
    { lecturers: [{ id: "p3" }] },
  ];
  it("gives the first part the lecturer teaches", () => {
    expect(partForProfessor(parts, "p1")).toBe(parts[0]);
    expect(partForProfessor(parts, "p3")).toBe(parts[1]);
  });
  it("gives null for an unknown id and for anything that is not a string", () => {
    expect(partForProfessor(parts, "zzz")).toBeNull();
    expect(partForProfessor(parts, undefined)).toBeNull();
    expect(partForProfessor(parts, ["p1"])).toBeNull();
  });
});

describe("partBackLink", () => {
  const intro = [
    { name: "General", quarter: 1 },
    { name: "Aerodynamics", quarter: 1 },
    { name: "Flight mechanics", quarter: 1 },
  ];
  it("leads a booklet of a separate part back to the part's page", () => {
    expect(partBackLink("AE1110-I", intro, "flight-mechanics")).toEqual({
      href: "/courses/AE1110-I/part/flight-mechanics",
      label: "AE1110-I · Flight mechanics",
    });
  });
  it("leads back to the course for parts in different quarters, an unknown slug or no parts", () => {
    const calculus = [
      { name: "Part A", quarter: 1 },
      { name: "Part B", quarter: 2 },
    ];
    expect(partBackLink("WI1421LR", calculus, "part-a")).toBeUndefined();
    expect(partBackLink("AE1110-I", intro, "nope")).toBeUndefined();
    expect(partBackLink("AE1110-I", [], "general")).toBeUndefined();
  });
});
