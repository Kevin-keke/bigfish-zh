import { describe, expect, it } from "bun:test";

import { HOUR, dayStartOf } from "../../src/world/clock.ts";
import {
  LAMPS_ON_FROM,
  SETTLE_FROM,
  STIR_FROM,
  SUNRISE,
  SUNSET,
  areLampsComingOn,
  areSettled,
  isDark,
} from "../../src/world/daylight.ts";

/** Midnight by Bigfish's clock on some day: six hours before Bigfish's day begins. */
const MIDNIGHT = dayStartOf(20_000) - 6 * HOUR;

/** A moment at an hour of that day, a little way into it. */
const at = (hour: number): number => MIDNIGHT + (hour + 0.01) * HOUR;

describe("the hours the island's light turns on", () => {
  it("has it dark from when the sun goes down until it comes up", () => {
    expect([at(SUNSET - 0.1), at(SUNSET), at(23)].map(isDark)).toStrictEqual([
      false,
      true,
      true,
    ]);
    expect(
      [at(3), at(SUNRISE - 0.1), at(SUNRISE), at(12)].map(isDark)
    ).toStrictEqual([true, true, false, false]);
  });

  it("has the lamps coming on while the sun is still up", () => {
    expect(
      [
        at(LAMPS_ON_FROM - 0.1),
        at(LAMPS_ON_FROM),
        at(SUNSET - 0.1),
        at(SUNSET),
        at(2),
      ].map(areLampsComingOn)
    ).toStrictEqual([false, true, true, false, false]);
  });

  it("has the animals that sleep gone to ground from one hour to another", () => {
    expect(
      [at(SETTLE_FROM - 0.1), at(SETTLE_FROM), at(1)].map(areSettled)
    ).toStrictEqual([false, true, true]);
    expect(
      [at(STIR_FROM - 0.1), at(STIR_FROM), at(12)].map(areSettled)
    ).toStrictEqual([true, false, false]);
  });
});
