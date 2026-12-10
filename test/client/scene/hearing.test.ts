import { describe, expect, it } from "bun:test";

import type { Heard } from "../../../src/client/scene/hearing.ts";
import {
  mixFor,
  nightAt,
  shoreFrom,
  treesBy,
} from "../../../src/client/scene/hearing.ts";
import { HAUNTS, SEATS } from "../../../src/client/scene/layout.ts";
import { TREES } from "../../../src/client/scene/planting.ts";
import { BEDS } from "../../../src/client/sound/mix.ts";
import { PLACES } from "../../../src/world/map.ts";
import type { Point } from "../../../src/world/map.ts";
import type { Weather } from "../../../src/world/weather.ts";

const WEATHERS: readonly Weather[] = ["clear", "breezy", "rain", "hot"];

/** The middle of the meadow, as far from the sea as the island gets. */
const INLAND: Point = { x: 480, y: 330 };
const NOON = 12;
const MIDNIGHT = 0;
const MORNING = 7;
const CLOSE = 6.5;
const WHOLE_ISLAND = 215;

const heard = (over: Partial<Heard> = {}): Heard => ({
  at: INLAND,
  back: CLOSE,
  browsing: false,
  eating: false,
  hour: NOON,
  radio: false,
  weather: "clear",
  writing: false,
  ...over,
});

describe("how far off the shore is", () => {
  it("is nothing much at the jetty and a long way from the meadow", () => {
    expect(shoreFrom(PLACES.jetty)).toBeLessThan(8);
    expect(shoreFrom(INLAND)).toBeGreaterThan(40);
  });
});

describe("how leafy a spot is", () => {
  it("is as leafy as it gets where the trees stand thickest", () => {
    const leafiest = Math.max(...TREES.map((tree) => treesBy(tree)));

    expect(leafiest).toBe(1);
  });

  it("is hardly leafy out on the jetty", () => {
    expect(treesBy(PLACES.jetty)).toBeLessThan(0.2);
  });
});

describe("night", () => {
  it("is all there at midnight and gone by the middle of the day", () => {
    expect(nightAt(MIDNIGHT)).toBe(1);
    expect(nightAt(23)).toBe(1);
    expect(nightAt(NOON)).toBe(0);
  });
});

describe("what the island sounds like", () => {
  it("is never louder than it can be, whatever the hour and the weather", () => {
    const levels = WEATHERS.flatMap((weather) =>
      [0, 3, 6, 9, 12, 15, 18, 21].flatMap((hour) =>
        [CLOSE, 60, WHOLE_ISLAND].flatMap((back) =>
          Object.values(PLACES).flatMap((at) =>
            BEDS.map(
              (bed) =>
                mixFor({
                  at,
                  back,
                  browsing: true,
                  eating: true,
                  hour,
                  radio: true,
                  weather,
                  writing: true,
                })[bed]
            )
          )
        )
      )
    );

    expect(Math.min(...levels)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...levels)).toBeLessThanOrEqual(1);
  });

  it("has the sea loud at the water's edge and faint in the meadow", () => {
    const edge = mixFor(heard({ at: PLACES.jetty })).surf;
    const meadow = mixFor(heard()).surf;

    expect(edge).toBeGreaterThan(0.6);
    expect(meadow).toBeGreaterThan(0);
    expect(meadow).toBeLessThan(edge / 3);
  });

  it("has the sea come up as the camera pulls back from the meadow", () => {
    const close = mixFor(heard()).surf;
    const back = mixFor(heard({ back: WHOLE_ISLAND })).surf;

    expect(back).toBeGreaterThan(close * 3);
  });

  it("has more in the leaves when it blows, and among trees", () => {
    const grove = TREES.find((tree) => treesBy(tree) === 1) ?? INLAND;
    const still = mixFor(heard({ at: grove, weather: "hot" })).leaves;
    const blowing = mixFor(heard({ at: grove, weather: "breezy" })).leaves;
    const open = mixFor(heard({ at: PLACES.jetty, weather: "breezy" })).leaves;

    expect(blowing).toBeGreaterThan(still * 3);
    expect(blowing).toBeGreaterThan(open * 2);
  });

  it("rains only when it rains", () => {
    expect(mixFor(heard({ weather: "rain" })).rain).toBe(1);
    expect(mixFor(heard({ weather: "breezy" })).rain).toBe(0);
  });

  it("has Bigfish heard eating only while it eats, and only from near by", () => {
    expect(mixFor(heard()).munching).toBe(0);
    expect(mixFor(heard({ eating: true })).munching).toBe(1);
    expect(mixFor(heard({ back: 15, eating: true })).munching).toBeLessThan(1);
    expect(mixFor(heard({ back: 15, eating: true })).munching).toBeGreaterThan(
      0
    );
    expect(mixFor(heard({ back: WHOLE_ISLAND, eating: true })).munching).toBe(
      0
    );
  });

  it("has the phone heard only while Bigfish writes on it, and only from near by", () => {
    expect(mixFor(heard()).phone).toBe(0);
    expect(mixFor(heard({ browsing: true, eating: true })).phone).toBe(0);
    expect(mixFor(heard({ writing: true })).phone).toBe(1);
    expect(mixFor(heard({ back: 15, writing: true })).phone).toBeLessThan(1);
    expect(mixFor(heard({ back: 15, writing: true })).phone).toBeGreaterThan(0);
    expect(mixFor(heard({ back: WHOLE_ISLAND, writing: true })).phone).toBe(0);
  });

  it("has the old computer heard only while Bigfish is at it, and only from near by", () => {
    expect(mixFor(heard()).computer).toBe(0);
    expect(mixFor(heard({ eating: true, writing: true })).computer).toBe(0);
    expect(mixFor(heard({ browsing: true })).computer).toBe(1);
    expect(mixFor(heard({ back: 15, browsing: true })).computer).toBeLessThan(
      1
    );
    expect(
      mixFor(heard({ back: 15, browsing: true })).computer
    ).toBeGreaterThan(0);
    expect(mixFor(heard({ back: WHOLE_ISLAND, browsing: true })).computer).toBe(
      0
    );
  });

  it("has the radio only while it is on, and only near the Cafe", () => {
    const beside = SEATS.cafe.at;

    expect(mixFor(heard({ at: beside })).radio).toBe(0);
    expect(mixFor(heard({ at: beside, radio: true })).radio).toBeGreaterThan(
      0.9
    );
    expect(mixFor(heard({ at: PLACES.soak, radio: true })).radio).toBe(0);
    expect(
      mixFor(heard({ at: beside, back: WHOLE_ISLAND, radio: true })).radio
    ).toBe(0);
  });

  it("has crickets at night, which the rain hushes", () => {
    const night = mixFor(heard({ hour: MIDNIGHT })).crickets;

    expect(night).toBeGreaterThan(0.9);
    expect(mixFor(heard()).crickets).toBe(0);
    expect(
      mixFor(heard({ hour: MIDNIGHT, weather: "rain" })).crickets
    ).toBeLessThan(night / 4);
  });

  it("has the frogs by the water they live at, most of all after dark", () => {
    const pool = HAUNTS.soak?.at ?? INLAND;
    const dark = mixFor(heard({ at: pool, hour: MIDNIGHT })).frogs;

    expect(dark).toBeGreaterThan(0.9);
    expect(mixFor(heard({ at: pool })).frogs).toBeLessThan(dark / 2);
    expect(mixFor(heard({ at: PLACES.jetty, hour: MIDNIGHT })).frogs).toBe(0);
  });

  it("has the birds in the morning and not at night", () => {
    const roost = HAUNTS.lookout?.at ?? INLAND;
    const morning = mixFor(heard({ at: roost, hour: MORNING })).birds;

    expect(morning).toBeGreaterThan(0.8);
    expect(mixFor(heard({ at: roost })).birds).toBeLessThan(morning);
    expect(mixFor(heard({ at: roost, hour: MIDNIGHT })).birds).toBe(0);
  });

  it("has the birds by the Cafe as well, and fewer down at the Cove", () => {
    const cafe = HAUNTS.cafe?.at ?? INLAND;
    const cove = HAUNTS.cove?.at ?? INLAND;
    const roosting = mixFor(heard({ at: cafe, hour: MORNING })).birds;

    expect(roosting).toBeGreaterThan(0.8);
    // Nobody roosts at the Cove now: what is heard there is from far off.
    expect(mixFor(heard({ at: cove, hour: MORNING })).birds).toBeLessThan(
      roosting / 2
    );
  });
});
