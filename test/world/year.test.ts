import { describe, expect, it } from "bun:test";

import { MONTHS, monthAt, yearAt, yearOf } from "../../src/world/year.ts";

const JANUARY = 0;
const MARCH = 2;
const JULY = 6;
const AUGUST = 7;
const OCTOBER = 9;
const DECEMBER = 11;

/** Every month of the year, from January. */
const ALL = Array.from({ length: MONTHS }, (_, month) => yearOf(month));

describe("the island's calendar", () => {
  it("keeps the month by the clock the island keeps", () => {
    // Eight in the evening, by UTC, is the middle of the day on the island.
    expect(monthAt(Date.UTC(2026, JULY, 15, 20))).toBe(JULY);
    expect(monthAt(Date.UTC(2026, DECEMBER, 31, 20))).toBe(DECEMBER);
    // The first hours of a new year, by UTC, are still the old one there.
    expect(monthAt(Date.UTC(2027, JANUARY, 1, 3))).toBe(DECEMBER);
  });

  it("gives the small hours of the first of a month to the month before", () => {
    // One in the morning on the first of August, on the island.
    expect(monthAt(Date.UTC(2026, AUGUST, 1, 8))).toBe(JULY);
    // Half past six, when Bigfish is up and the day has begun.
    expect(monthAt(Date.UTC(2026, AUGUST, 1, 13, 30))).toBe(AUGUST);
  });

  it("comes round again after December", () => {
    expect(yearOf(MONTHS)).toStrictEqual(yearOf(JANUARY));
    expect(yearOf(-1)).toStrictEqual(yearOf(DECEMBER));
    expect(yearAt(Date.UTC(2026, MARCH, 20, 20))).toStrictEqual(yearOf(MARCH));
  });
});

describe("the slow year", () => {
  it("blossoms the orange trees in spring and ripens them over the winter", () => {
    expect(ALL.map((year) => year.oranges)).toStrictEqual([
      "ripe",
      "ripe",
      "blossom",
      "blossom",
      "green",
      "green",
      "green",
      "green",
      "green",
      "turning",
      "turning",
      "ripe",
    ]);
  });

  it("flowers the berry bushes in spring and fruits them through the summer", () => {
    expect(ALL.map((year) => year.berries).join(" ")).toBe(
      "over over over flower flower ripe ripe ripe over over over over"
    );
  });

  it("grows the gourds through the summer and ripens them in autumn", () => {
    expect(ALL.map((year) => year.gourds).join(" ")).toBe(
      "none none none none none growing growing growing ripe ripe ripe none"
    );
  });

  it("keeps the bees in through the cold", () => {
    expect(ALL.map((year) => year.bees).join(" ")).toBe(
      "quiet quiet busy busy busy busy busy busy busy few few quiet"
    );
  });

  it("has something change in most months, and never everything at once", () => {
    const changes = ALL.map((year, month) => {
      const next = yearOf(month + 1);

      return [
        year.oranges !== next.oranges,
        year.berries !== next.berries,
        year.gourds !== next.gourds,
        year.bees !== next.bees,
      ].filter(Boolean).length;
    });

    expect(changes.filter((count) => count > 0).length).toBeGreaterThan(
      MONTHS / 2
    );
    expect(Math.max(...changes)).toBeLessThan(4);
    expect(yearOf(OCTOBER)).not.toStrictEqual(yearOf(JULY));
  });
});
