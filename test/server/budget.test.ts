import { describe, expect, it } from "bun:test";

import {
  readBudget,
  restUntil,
  spendingDayStart,
} from "../../src/server/budget.ts";

const HOUR = 60 * 60 * 1000;
const MIDNIGHT = Date.UTC(2026, 11, 3);
const NOON = MIDNIGHT + 12 * HOUR;
const UNSCALED = { realAt: 0, scale: 1, worldAt: 0 };

describe("the daily budget", () => {
  it("starts its day at midnight UTC", () => {
    expect(spendingDayStart(NOON)).toBe(MIDNIGHT);
    expect(spendingDayStart(MIDNIGHT)).toBe(MIDNIGHT);
  });

  it("reads a limit in dollars, and takes anything else as no limit", () => {
    expect(readBudget("5")).toBe(5);
    expect(readBudget("0.5")).toBe(0.5);
    expect(readBudget("0")).toBeNull();
    expect(readBudget("lots")).toBeNull();
    expect(readBudget(undefined)).toBeNull();
  });

  it("leaves Bigfish be while there is money left", () => {
    expect(restUntil(5, 4.99, NOON, UNSCALED)).toBeNull();
    expect(restUntil(null, 100, NOON, UNSCALED)).toBeNull();
  });

  it("rests Bigfish until the next day once it is spent", () => {
    expect(restUntil(5, 5, NOON, UNSCALED)).toBe(MIDNIGHT + 24 * HOUR);
  });

  it("gives the wait in world time when the clock is sped up", () => {
    const fast = { realAt: NOON, scale: 20, worldAt: 1000 };

    expect(restUntil(5, 6, NOON, fast)).toBe(1000 + 12 * HOUR * 20);
  });
});
