import { describe, expect, it } from "vitest";
import { withCalendarFrom } from "./calendar";
import { calendarBackHref, calendarFrom, parseCalendarFrom } from "./calendar-return";

describe("calendarFrom", () => {
  it("names the year and the curriculum the calendar shows", () => {
    expect(calendarFrom(2, "old")).toBe("2-old");
    expect(calendarFrom(2, "new")).toBe("2-new");
  });

  it("names only the year for a programme without an old curriculum", () => {
    expect(calendarFrom(3, null)).toBe("3");
  });

  it("is null when no year is chosen, or for a year the calendar does not offer", () => {
    expect(calendarFrom(null, "old")).toBeNull();
    expect(calendarFrom(7, null)).toBeNull();
  });
});

describe("parseCalendarFrom", () => {
  it("reads back what calendarFrom wrote", () => {
    expect(parseCalendarFrom(calendarFrom(2, "old"))).toEqual({ year: 2, curriculum: "old" });
    expect(parseCalendarFrom(calendarFrom(1, "new"))).toEqual({ year: 1, curriculum: "new" });
    expect(parseCalendarFrom(calendarFrom(3, null))).toEqual({ year: 3, curriculum: null });
  });

  it("drops anything the calendar does not offer", () => {
    for (const value of [undefined, null, "", "4", "0", "2-mid", "2-old-x", "22", "https://evil.example", "/x", ["2-old"]]) {
      expect(parseCalendarFrom(value)).toBeNull();
    }
  });
});

describe("calendarBackHref", () => {
  it("is the course's own programme and year when nothing is known, as before", () => {
    expect(calendarBackHref("CSE", 1, null)).toBe("/?programme=CSE&year=1");
  });

  // From the old year-2 calendar of CSE, "CSE2115 Software Engineering Methods" opens CSE13B, a year-1 course.
  it("leads back to the calendar the course was opened from", () => {
    expect(calendarBackHref("CSE", 1, { year: 2, curriculum: "old" })).toBe("/?programme=CSE&year=2&curriculum=old");
    expect(calendarBackHref("CSE", 2, { year: 2, curriculum: "new" })).toBe("/?programme=CSE&year=2&curriculum=new");
    expect(calendarBackHref("AE", 1, { year: 1, curriculum: null })).toBe("/?programme=AE&year=1");
  });

  it("goes the whole round: tile link, course page, back to the calendar", () => {
    const href = withCalendarFrom("/courses/CSE13B", calendarFrom(2, "old"));
    const from = new URL(href, "http://localhost").searchParams.get("from");
    expect(calendarBackHref("CSE", 1, parseCalendarFrom(from))).toBe("/?programme=CSE&year=2&curriculum=old");
  });
});

describe("withCalendarFrom", () => {
  it("leaves the address alone without a place", () => {
    expect(withCalendarFrom("/courses/AE1110", null)).toBe("/courses/AE1110");
    expect(withCalendarFrom("/courses/AE1110", undefined)).toBe("/courses/AE1110");
  });

  it("adds to a query the address already has", () => {
    expect(withCalendarFrom("/courses/AE1110?professor=x", "1")).toBe("/courses/AE1110?professor=x&from=1");
  });
});
