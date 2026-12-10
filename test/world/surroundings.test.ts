import { describe, expect, it } from "bun:test";

import { HOUR, MINUTE, dayStartOf } from "../../src/world/clock.ts";
import {
  LANDMARKS,
  LANDMARK_IDS,
  isUncovered,
} from "../../src/world/landmarks.ts";
import { PLACE_IDS } from "../../src/world/map.ts";
import { MOON_MONTH_MS, moonAt } from "../../src/world/moon.ts";
import {
  isByTheSea,
  listed,
  lookAbout,
  lookAround,
  skySeen,
  tideSeenFrom,
} from "../../src/world/surroundings.ts";
import type { Tide } from "../../src/world/tide.ts";
import { TIDE_PERIOD_MS, tideAt } from "../../src/world/tide.ts";
import type { Weather } from "../../src/world/weather.ts";
import { WEATHER_SLOT_MS, weatherAt } from "../../src/world/weather.ts";

const SEED = 7;

/** Six in the morning on some day, when Bigfish wakes. */
const WAKING = dayStartOf(20_000);
const MID_MORNING = WAKING + 3 * HOUR;
const LATE = WAKING + 15 * HOUR;

/** Every two hours from a morning on, for a year or so. */
const SLOTS = Array.from(
  { length: 4000 },
  (_, slot) => WAKING + slot * WEATHER_SLOT_MS
);

/** A moment when the weather is one thing and was another just before. */
const turning = (from: Weather, to: Weather): number => {
  const found = SLOTS.find(
    (at) =>
      weatherAt(at - WEATHER_SLOT_MS, SEED) === from &&
      weatherAt(at, SEED) === to
  );

  if (found === undefined) {
    throw new Error(`The weather never turns from ${from} to ${to}.`);
  }

  return found;
};

/** Ten at night on some night with no rain, and the moon as it is asked for. */
const nightOf = (phase: string): number => {
  const found = Array.from(
    { length: 400 },
    (_, day) => dayStartOf(20_000 + day) + 15 * HOUR
  ).find((at) => moonAt(at).phase === phase && weatherAt(at, SEED) !== "rain");

  if (found === undefined) {
    throw new Error(`There is never a clear night with the moon ${phase}.`);
  }

  return found;
};

/** A moment by day when the tide is as asked, or the moment itself is. */
const tideWhen = (
  wanted: (tide: Tide) => boolean,
  at: (moment: number) => boolean = () => false
): number => {
  const found = Array.from(
    { length: 4000 },
    (_, step) => MID_MORNING + step * 10 * MINUTE
  ).find((moment) => wanted(tideAt(moment, SEED)) || at(moment));

  if (found === undefined) {
    throw new Error("The tide is never as asked.");
  }

  return found;
};

/** A look that begins with one thing, and one that begins with several. */
const ONE_THING = /^There is (?:an?|the) /u;
const SEVERAL_THINGS = /^There are (?!an? |the )(?:\S+ )?\S+s\b/u;

const LOOKS_EACH = 40;

/** Looks round every place and out at every landmark, at a good many moments. */
const everyLook = (): string[] => {
  const moments = Array.from(
    { length: LOOKS_EACH },
    (_, index) => MID_MORNING + index * 7 * MINUTE
  );

  return moments.flatMap((at) => [
    ...PLACE_IDS.map((placeId) => lookAround({ placeId }, at, SEED)),
    ...LANDMARK_IDS.map((landmark) =>
      lookAround({ landmark, placeId: LANDMARKS[landmark].near }, at, SEED)
    ),
  ]);
};

describe("having a look round", () => {
  it("has something to tell at every place", () => {
    for (const place of PLACE_IDS) {
      expect(lookAround({ placeId: place }, MID_MORNING, SEED)).toMatch(
        /^There (?:is|are) .+ and .+\.$/u
      );
    }
  });

  it("says there is one thing, and there are several", () => {
    const wrong = everyLook().filter(
      (seen) => !(ONE_THING.test(seen) || SEVERAL_THINGS.test(seen))
    );

    expect(
      everyLook().some((seen) => seen.startsWith("There are "))
    ).toBeTruthy();
    expect(wrong).toStrictEqual([]);
  });

  it("tells the same look the same way every time", () => {
    const first = lookAround({ placeId: "cove" }, MID_MORNING, SEED);

    expect(lookAround({ placeId: "cove" }, MID_MORNING, SEED)).toBe(first);
  });

  it("tells everything that stands at a place at every look, so nothing seems to have gone", () => {
    const looks = new Set(
      SLOTS.slice(0, 40).map(
        (at) => lookAround({ placeId: "hollow" }, at, SEED).split(". ")[0]
      )
    );

    expect(looks.size).toBe(1);
    expect([...looks][0]).toContain("the round bed under its tarp;");
    expect([...looks][0]).toContain("a crate by the bed");
    expect([...looks][0]).toContain(
      "; and a run of old stone wall beside the track to the Leafy Patch"
    );
  });

  it("does not take in the same things on every wander", () => {
    const wanders = new Set(
      SLOTS.slice(0, 40).map(
        (at) => lookAbout("hollow", at, SEED).split(". ")[0]
      )
    );

    expect(wanders.size).toBeGreaterThan(5);
  });

  it("says how the light is at that hour", () => {
    expect(skySeen(MID_MORNING, SEED)[0]).toBe("The morning light is clear.");
    expect(skySeen(LATE, SEED)[0]).toContain("It is dark");
  });

  it("tells the evening as the picture has it, and not by the clock's night", () => {
    // Half past five, seven, a quarter to eight and half past eight.
    const evening = [11.5, 13, 13.75, 14.5].map(
      (hours) => skySeen(WAKING + hours * HOUR, SEED)[0] ?? ""
    );

    expect(evening[0]).toBe("The sun is low, and the shadows are long.");
    expect(evening[1]).toBe(
      "The sun is low, the shadows are long and the lamps are coming on."
    );
    expect(evening[2]).toBe(evening[1]);
    expect(evening[3]).toContain("It is dark, and the lamps are lit.");
  });

  it("has it dark still until the sun is up", () => {
    const early = [-0.75, -0.25].map(
      (hours) => skySeen(WAKING + hours * HOUR, SEED)[0] ?? ""
    );

    expect(early[0]).toContain("It is dark, and the lamps are lit.");
    expect(early[1]).toBe("The sun is only just up, and the light is thin.");
  });

  it("says what the weather is doing, and what it has left", () => {
    const wet = turning("rain", "clear");
    const raining = turning("clear", "rain");

    expect(skySeen(wet, SEED)).toContain(
      "Everything is still wet from the rain."
    );
    expect(skySeen(raining, SEED)).toContain(
      "Rain is coming down on all of it."
    );
    expect(skySeen(raining, SEED).join(" ")).not.toContain("still wet");
  });

  it("has the rabbits gone to ground after dark, and the frogs still up", () => {
    expect(lookAround({ placeId: "patch" }, MID_MORNING, SEED)).toContain(
      "The rabbits are out in the grass."
    );
    // At seven in the evening the picture still has them out.
    expect(
      lookAround({ placeId: "patch" }, WAKING + 13 * HOUR, SEED)
    ).toContain("The rabbits are out in the grass.");
    expect(lookAround({ placeId: "patch" }, LATE, SEED)).toContain(
      "The rabbits have gone to ground for the night."
    );
    expect(lookAround({ placeId: "soak" }, LATE, SEED)).toContain(
      "The frogs are sitting about in the damp."
    );
  });

  it("has no animals to tell of where none live", () => {
    expect(lookAround({ placeId: "jetty" }, MID_MORNING, SEED)).not.toMatch(
      /rabbits|frogs|birds|[Ff]ish/u
    );
  });

  it("has something to tell out at every landmark, and no animals in it", () => {
    for (const landmark of LANDMARK_IDS) {
      const seen = lookAround(
        { landmark, placeId: LANDMARKS[landmark].near },
        MID_MORNING,
        SEED
      );

      expect(seen).toMatch(
        /^There (?:is|are) .+\. The morning light is clear\./u
      );
      expect(seen).not.toMatch(/\b(?:frogs|rabbits|birds|fish)\b/iu);
    }
  });

  it("tells a look from a landmark differently from one at its place", () => {
    const from = lookAround(
      { landmark: "orchard", placeId: "patch" },
      MID_MORNING,
      SEED
    );

    expect(from).not.toBe(lookAround({ placeId: "patch" }, MID_MORNING, SEED));
    expect(from).not.toContain("a way off");
  });

  it("takes in some of a place on a wander round it, and how the day is", () => {
    for (const place of PLACE_IDS) {
      expect(lookAbout(place, MID_MORNING, SEED)).toMatch(
        /^The wander took in [^.]+ and [^.]+\. .*The morning light is clear\./u
      );
    }

    expect(lookAbout("soak", LATE, SEED)).not.toMatch(/frogs/iu);
  });

  it("says on a wander that what it did not take in has gone nowhere", () => {
    const told = SLOTS.slice(0, 40).map((at) => lookAbout("cove", at, SEED));
    const without = told.filter((wander) => !wander.includes("a small crate"));

    expect(without.length).toBeGreaterThan(5);
    expect(without.length).toBeLessThan(35);

    for (const wander of told) {
      expect(wander).toMatch(
        /^The wander took in [^.]+\. The rest of what stands here is where it always is\. /u
      );
    }
  });

  it("says how the moon is on a clear night", () => {
    expect(skySeen(nightOf("full"), SEED)[0]).toBe(
      "It is dark, and the lamps are lit. The stars are out. The moon is full, and the night is bright."
    );
    expect(skySeen(nightOf("new"), SEED)[0]).toContain(
      "There is no moon, and the night is very dark."
    );
    expect(skySeen(nightOf("waxing crescent"), SEED)[0]).toContain(
      "a thin crescent, and growing"
    );
    expect(skySeen(nightOf("last quarter"), SEED)[0]).toContain(
      "Half of the moon is lit, and it is shrinking."
    );
  });

  it("has a different moon to tell of a week later", () => {
    const full = nightOf("full");

    expect(moonAt(full + MOON_MONTH_MS / 4).phase).toBe("last quarter");
    expect(moonAt(full + MOON_MONTH_MS / 2).phase).toBe("new");
  });

  it("says nothing of the moon by day, or on a night of rain", () => {
    const wetNight = SLOTS.find(
      (at) =>
        weatherAt(at, SEED) === "rain" &&
        skySeen(at, SEED)[0] === "It is dark, and the lamps are lit."
    );

    expect(skySeen(MID_MORNING, SEED).join(" ")).not.toMatch(/moon/iu);
    expect(wetNight).toBeDefined();
  });

  it("says how the tide is wherever the sea is near", () => {
    const low = tideWhen((tide) => tide.state === "low" && !tide.spring);
    const rising = tideWhen((tide) => tide.state === "rising");

    expect(lookAround({ placeId: "cove" }, low, SEED)).toContain(
      "The tide is out, and the shore is wet a long way down."
    );
    expect(lookAround({ placeId: "jetty" }, rising, SEED)).toContain(
      "The tide is coming in."
    );
    expect(
      lookAround({ landmark: "boat", placeId: "cove" }, rising, SEED)
    ).toContain("The tide is coming in.");
    expect(lookAbout("cove", rising, SEED)).toContain("The tide is coming in.");
  });

  it("says when the tide has left the rock pools showing", () => {
    const out = tideWhen(
      () => false,
      (at) => isUncovered("pools", at, SEED)
    );

    const under = tideWhen(
      (tide) => tide.state === "low",
      (at) => !isUncovered("pools", at, SEED)
    );

    const showing = "低矮的岩石露了出来，就在水边。";

    expect(lookAround({ placeId: "cove" }, out, SEED)).toContain(showing);
    expect(lookAbout("cove", out, SEED)).toContain(showing);
    expect(lookAround({ placeId: "cove" }, under, SEED)).not.toContain("rocks");
    // Nor from the jetty, which is too far off, nor out at the pools themselves.
    expect(lookAround({ placeId: "jetty" }, out, SEED)).not.toContain(showing);
    expect(
      lookAround({ landmark: "pools", placeId: "cove" }, out, SEED)
    ).not.toContain(showing);
  });

  it("says when the tide is one of the big ones", () => {
    const far = tideWhen((tide) => tide.state === "low" && tide.spring);
    const up = tideWhen((tide) => tide.state === "high" && tide.spring);

    expect(lookAround({ placeId: "cove" }, far, SEED)).toContain(
      "The tide is a long way out, further than most days."
    );
    expect(lookAround({ placeId: "cove" }, up, SEED)).toContain(
      "The tide is very high, higher up the shore than most days."
    );
  });

  it("says nothing of the tide away from the sea", () => {
    const inland = PLACE_IDS.filter((placeId) => !isByTheSea({ placeId }));

    expect(inland.toSorted()).toStrictEqual([
      "cafe",
      "hollow",
      "lookout",
      "patch",
      "shed",
      "soak",
    ]);

    for (const placeId of inland) {
      expect(lookAround({ placeId }, MID_MORNING, SEED)).not.toMatch(/tide/iu);
    }

    expect(tideSeenFrom({ placeId: "soak" }, MID_MORNING, SEED)).toBeNull();
    expect(isByTheSea({ landmark: "bench", placeId: "jetty" })).toBeTruthy();
    expect(isByTheSea({ landmark: "cairn", placeId: "lookout" })).toBeFalsy();
  });

  it("tells the tide as it turns, in order, over one tide", () => {
    const high = tideWhen((tide) => tide.state === "high");

    const told = Array.from({ length: 12 }, (_, part) =>
      lookAround(
        { placeId: "jetty" },
        high + (part * TIDE_PERIOD_MS) / 12,
        SEED
      )
    ).join(" ");

    expect(told).toMatch(
      /high.+going out.+tide is (?:out|a long way out).+coming in/u
    );
  });

  it("sets things apart with semicolons where one has a comma of its own", () => {
    expect(
      listed(["a parasol, with a towel under it", "a log", "a buoy"])
    ).toBe("a parasol, with a towel under it; a log; and a buoy");
    expect(listed(["a shelter: a roof on posts", "a flag"])).toBe(
      "a shelter: a roof on posts; and a flag"
    );
  });

  it("puts a few things in a list as anyone would say them", () => {
    expect(listed(["a log"])).toBe("a log");
    expect(listed(["a log", "a boat"])).toBe("a log and a boat");
    expect(listed(["a log", "a boat", "a buoy"])).toBe(
      "a log, a boat and a buoy"
    );
  });
});

/** Mid-morning on the fifteenth of a month, on a day with no rain. */
const inMonth = (month: number): number => {
  const found = Array.from({ length: 12 }, (_, year) =>
    Date.UTC(2026 + year, month, 15, 17)
  ).find((at) => weatherAt(at, SEED) !== "rain");

  if (found === undefined) {
    throw new Error("It rains on the fifteenth every year.");
  }

  return found;
};

const JANUARY = 0;
const APRIL = 3;
const JULY = 6;
const OCTOBER = 9;

describe("what a look round says of the time of year", () => {
  it("says how the orange trees are, out at the orchard", () => {
    const orchard = { landmark: "orchard", placeId: "patch" } as const;

    expect(lookAround(orchard, inMonth(APRIL), SEED)).toContain(
      "The orange trees are in blossom, white among the leaves."
    );
    expect(lookAround(orchard, inMonth(JULY), SEED)).toContain(
      "The fruit on the orange trees is small and green."
    );
    expect(lookAround(orchard, inMonth(OCTOBER), SEED)).toContain(
      "The fruit on the orange trees is turning from green to orange."
    );
    expect(lookAround(orchard, inMonth(JANUARY), SEED)).toContain(
      "The orange trees are heavy with ripe fruit, and some of it has dropped in the grass."
    );
  });

  it("says what is on the bushes and in the bed, at the Leafy Patch", () => {
    const patch = { placeId: "patch" } as const;

    expect(lookAround(patch, inMonth(APRIL), SEED)).toContain(
      "The berry bushes are in flower."
    );
    expect(lookAround(patch, inMonth(JULY), SEED)).toContain(
      "The berry bushes are heavy with ripe berries. Small green gourds are growing in the bed."
    );
    expect(lookAround(patch, inMonth(OCTOBER), SEED)).toContain(
      "There are no berries on the bushes. The gourds in the bed have grown fat and ripe."
    );
    expect(lookAround(patch, inMonth(JANUARY), SEED)).not.toMatch(/gourds/u);
    expect(lookAbout("patch", inMonth(JULY), SEED)).toContain(
      "The berry bushes are heavy with ripe berries."
    );
  });

  it("says how the bees are, out at the hives", () => {
    const hives = { landmark: "hives", placeId: "soak" } as const;

    expect(lookAround(hives, inMonth(JULY), SEED)).toContain(
      "Bees are coming and going at the hives."
    );
    expect(lookAround(hives, inMonth(OCTOBER), SEED)).toContain(
      "Only a few bees are about the hives."
    );
    expect(lookAround(hives, inMonth(JANUARY), SEED)).toContain(
      "No bees are flying, and the hives are quiet."
    );
  });

  it("has the bees keep in after dark, whatever the time of year", () => {
    const hives = { landmark: "hives", placeId: "soak" } as const;
    const night = nightOf("full");

    expect(lookAround(hives, night, SEED)).toContain(
      "No bees are flying, and the hives are quiet."
    );
    expect(lookAround(hives, night, SEED)).not.toMatch(/coming and going/u);
  });

  it("says nothing of the year anywhere else", () => {
    const told = /orange trees are|fruit on the|berr|gourds|bees/iu;

    for (const placeId of PLACE_IDS.filter((place) => place !== "patch")) {
      expect(lookAround({ placeId }, inMonth(JULY), SEED)).not.toMatch(told);
    }

    expect(
      lookAround({ landmark: "cairn", placeId: "lookout" }, inMonth(JULY), SEED)
    ).not.toMatch(told);
  });
});
