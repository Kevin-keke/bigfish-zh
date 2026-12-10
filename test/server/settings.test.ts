import { describe, expect, it } from "bun:test";

import {
  changeSettings,
  NO_SETTINGS,
  readLimit,
  readScale,
} from "../../src/server/settings.ts";
import { BUDGET_MOST, CLOCK_SCALE_MOST } from "../../src/world/admin.ts";

describe("reading a clock scale an admin asked for", () => {
  it("takes a scale within reason", () => {
    expect(readScale(1)).toBe(1);
    expect(readScale(0.1)).toBe(0.1);
    expect(readScale(24)).toBe(24);
    expect(readScale(CLOCK_SCALE_MOST)).toBe(CLOCK_SCALE_MOST);
  });

  it("takes null as leaving the clock as configured", () => {
    expect(readScale(null)).toBeNull();
  });

  it("takes nothing else as a scale at all", () => {
    expect(readScale(0)).toBeUndefined();
    expect(readScale(-3)).toBeUndefined();
    expect(readScale(0.05)).toBeUndefined();
    expect(readScale(CLOCK_SCALE_MOST + 1)).toBeUndefined();
    expect(readScale(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(readScale("24")).toBeUndefined();
    expect(readScale(undefined)).toBeUndefined();
  });
});

describe("reading a daily limit an admin asked for", () => {
  it("takes a limit in dollars", () => {
    expect(readLimit(0.5)).toBe(0.5);
    expect(readLimit(2)).toBe(2);
    expect(readLimit(BUDGET_MOST)).toBe(BUDGET_MOST);
  });

  it("takes null as no limit of its own", () => {
    expect(readLimit(null)).toBeNull();
  });

  it("takes nothing else as a limit at all", () => {
    expect(readLimit(0)).toBeUndefined();
    expect(readLimit(-1)).toBeUndefined();
    expect(readLimit(BUDGET_MOST + 1)).toBeUndefined();
    expect(readLimit(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(readLimit("2")).toBeUndefined();
    expect(readLimit(undefined)).toBeUndefined();
  });
});

describe("changing how the island runs", () => {
  it("leaves alone whatever was not asked about", () => {
    expect(changeSettings(NO_SETTINGS, {})).toEqual({
      ok: true,
      settings: NO_SETTINGS,
    });

    const kept = { budget: 3, clockScale: 12 };

    expect(changeSettings(kept, {})).toEqual({ ok: true, settings: kept });
  });

  it("keeps a change to one of them, and the other as it was", () => {
    const kept = { budget: 3, clockScale: 12 };

    expect(changeSettings(kept, { clockScale: 60 })).toEqual({
      ok: true,
      settings: { budget: 3, clockScale: 60 },
    });

    expect(changeSettings(kept, { budget: 1 })).toEqual({
      ok: true,
      settings: { budget: 1, clockScale: 12 },
    });
  });

  it("puts either back to what is configured on being asked for null", () => {
    expect(
      changeSettings(
        { budget: 3, clockScale: 12 },
        { budget: null, clockScale: null }
      )
    ).toEqual({ ok: true, settings: NO_SETTINGS });
  });

  it("changes nothing at all where a field asked for is no good", () => {
    expect(changeSettings(NO_SETTINGS, { clockScale: 9999 })).toEqual({
      ok: false,
      why: "scale",
    });

    expect(changeSettings(NO_SETTINGS, { budget: -1 })).toEqual({
      ok: false,
      why: "budget",
    });

    expect(
      changeSettings(NO_SETTINGS, { budget: 2, clockScale: "fast" })
    ).toEqual({ ok: false, why: "scale" });
  });

  it("says a bad budget is the budget's fault, not the clock's", () => {
    expect(changeSettings(NO_SETTINGS, { budget: "2", clockScale: 2 })).toEqual(
      {
        ok: false,
        why: "budget",
      }
    );
  });
});
