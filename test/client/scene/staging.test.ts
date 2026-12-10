import { describe, expect, it } from "bun:test";

import {
  TIDE_REACH,
  heightAt,
  inlandOf,
} from "../../../src/client/scene/ground.ts";
import { isOnJetty } from "../../../src/client/scene/island.ts";
import {
  HAUNTS,
  LANDMARK_STANDS,
  OUTLOOK,
  ROCK_POOLS_AT,
  SEATS,
  SHED,
  CAFE,
  SPOTS,
  TIDE_RUN,
  WANDERS,
  hauntAt,
  hauntWatchedFrom,
} from "../../../src/client/scene/layout.ts";
import type { Building } from "../../../src/client/scene/layout.ts";
import { stage } from "../../../src/client/scene/staging.ts";
import type { Activity } from "../../../src/world/activities.ts";
import type { Creature } from "../../../src/world/creature.ts";
import {
  LANDMARKS,
  LANDMARK_IDS,
  isTidal,
  walkDuration,
} from "../../../src/world/landmarks.ts";
import type { Point } from "../../../src/world/map.ts";
import { PLACES, PLACE_IDS, WALK_SPEED } from "../../../src/world/map.ts";

const MINUTES = 60_000;

const creatureDoing = (activity: Activity): Creature => ({
  activity,
  at: activity.startedAt,
  bornAt: 0,
  moodBump: 0,
  needs: { belly: 1, comfort: 1, social: 1, curiosity: 1, rest: 1 },
});

const drinking = creatureDoing({
  endsAt: 3 * MINUTES,
  kind: "drink",
  placeId: "soak",
  startedAt: 0,
});

/** How long the walk from a place over to a spot takes, in milliseconds. */
const walkOver = (from: Point, to: Point): number =>
  (Math.hypot(to.x - from.x, to.y - from.y) / WALK_SPEED) * 1000;

/** Whether a point is inside a building's walls. */
const isIn = (building: Building, point: Point): boolean => {
  const dx = point.x - building.at.x;
  const dy = point.y - building.at.y;
  const forward = dx * building.front.x + dy * building.front.y;
  const across = -dx * building.front.y + dy * building.front.x;

  return (
    Math.abs(forward) < building.depth / 2 &&
    Math.abs(across) < building.width / 2
  );
};

describe("staging Bigfish in the scene", () => {
  it("walks along the track, facing the way it goes", () => {
    const walking = creatureDoing({
      endsAt: 60_000,
      kind: "walking",
      placeId: "soak",
      route: ["soak", "cafe"],
      startedAt: 0,
    });

    const staged = stage(walking, 30_000);

    expect(staged.stance).toBe("walking");
    expect(staged.at.x).toBeGreaterThan(PLACES.soak.x);
    expect(staged.at.x).toBeLessThan(PLACES.cafe.x);
    expect(Math.cos(staged.heading)).toBeGreaterThan(0.8);
  });

  it("stands at the place, looking at what the place is for", () => {
    const idling = creatureDoing({
      endsAt: null,
      kind: "idle",
      placeId: "soak",
      startedAt: 0,
    });

    const staged = stage(idling, 5000);

    expect(staged.at).toStrictEqual(PLACES.soak);
    expect(staged.stance).toBe("standing");
    expect(Math.sin(staged.heading)).toBeGreaterThan(0.9);
    expect(OUTLOOK.soak.y).toBeGreaterThan(PLACES.soak.y);
  });

  it("walks over to the water at a walking pace, then drinks facing it", () => {
    const spot = SPOTS.drink?.at ?? PLACES.soak;
    const travel = walkOver(PLACES.soak, spot);

    const setting = stage(drinking, travel / 2);
    const settled = stage(drinking, travel + 1);

    expect(setting.stance).toBe("walking");
    expect(setting.at.y).toBeGreaterThan(PLACES.soak.y);
    expect(setting.at.y).toBeLessThan(spot.y);
    expect(settled).toMatchObject({ at: spot, stance: "standing" });
    expect(Math.sin(settled.heading)).toBeGreaterThan(0.8);
  });

  it("walks back to the place before the drink is over", () => {
    const spot = SPOTS.drink?.at ?? PLACES.soak;
    const travel = walkOver(PLACES.soak, spot);

    const leaving = stage(drinking, 3 * MINUTES - travel / 2);

    expect(leaving.stance).toBe("walking");
    expect(leaving.at.y).toBeLessThan(spot.y);
    expect(Math.sin(leaving.heading)).toBeLessThan(-0.8);
  });

  it("goes over to the animals and sits facing them", () => {
    const watching = creatureDoing({
      endsAt: 5 * MINUTES,
      kind: "watching",
      placeId: "soak",
      startedAt: 0,
    });

    const haunt = HAUNTS.soak ?? { at: PLACES.soak, from: PLACES.soak };
    const sat = stage(watching, 2 * MINUTES);

    const towards = Math.atan2(
      haunt.at.y - haunt.from.y,
      haunt.at.x - haunt.from.x
    );

    expect(stage(watching, 1000).stance).toBe("walking");
    expect(sat).toMatchObject({ at: haunt.from, stance: "standing" });
    expect(Math.cos(sat.heading - towards)).toBeCloseTo(1);
    expect(stage(watching, 5 * MINUTES - 1000).stance).toBe("walking");
  });

  it("stays put to watch where there is nothing to go over to", () => {
    const watching = creatureDoing({
      endsAt: 5 * MINUTES,
      kind: "watching",
      placeId: "jetty",
      startedAt: 0,
    });

    expect(stage(watching, 2 * MINUTES).at).toStrictEqual(PLACES.jetty);
  });

  it("goes over to the Cafe's table to wait, and sits facing it", () => {
    const waiting = creatureDoing({
      endsAt: 5 * MINUTES,
      kind: "waiting",
      placeId: "cafe",
      startedAt: 0,
    });

    const seat = SEATS.cafe;
    const sat = stage(waiting, 2 * MINUTES);

    const towards = Math.atan2(
      seat.facing.y - seat.at.y,
      seat.facing.x - seat.at.x
    );

    expect(stage(waiting, 1000).stance).toBe("walking");
    expect(sat).toMatchObject({ at: seat.at, stance: "standing" });
    expect(Math.cos(sat.heading - towards)).toBeCloseTo(1);
    expect(stage(waiting, 5 * MINUTES - 1000).stance).toBe("walking");
  });

  it("sits down to think where it would sit to wait, at a place or out at a landmark", () => {
    const thinking = creatureDoing({
      endsAt: 10 * MINUTES,
      kind: "thinking",
      placeId: "cafe",
      startedAt: 0,
    });

    const away = creatureDoing({
      endsAt: 10 * MINUTES,
      kind: "thinking",
      landmark: "bench",
      placeId: "jetty",
      startedAt: 0,
    });

    expect(stage(thinking, 5 * MINUTES).at).toStrictEqual(SEATS.cafe.at);
    expect(stage(away, 5 * MINUTES)).toMatchObject({
      at: LANDMARK_STANDS.bench.at,
      stance: "sat",
    });
  });

  it("waits at the seat of whichever place it is at", () => {
    const sat = PLACE_IDS.map((placeId) => {
      const waiting = creatureDoing({
        endsAt: 10 * MINUTES,
        kind: "waiting",
        placeId,
        startedAt: 0,
      });

      return stage(waiting, 5 * MINUTES).at;
    });

    expect(sat).toStrictEqual(PLACE_IDS.map((id) => SEATS[id].at));
  });

  it("comes in under cover when it rains, and sits down there", () => {
    const idle = creatureDoing({
      endsAt: null,
      kind: "idle",
      placeId: "lookout",
      startedAt: 0,
    });

    const dry = stage(idle, 5 * MINUTES);
    const wet = stage(idle, 5 * MINUTES, true);

    expect(dry).toMatchObject({ at: PLACES.lookout, stance: "standing" });
    expect(stage(idle, 1000, true).stance).toBe("walking");
    expect(wet).toMatchObject({ at: SEATS.lookout.at, stance: "sat" });
  });

  it("sits under every cover there is, and stays out where there is none", () => {
    const sat = PLACE_IDS.filter((placeId) => {
      const idle = creatureDoing({
        endsAt: null,
        kind: "idle",
        placeId,
        startedAt: 0,
      });

      const staged = stage(idle, 5 * MINUTES, true);

      return staged.stance === "sat" && staged.at === SEATS[placeId].at;
    });

    const out = PLACE_IDS.filter((placeId) => {
      const idle = creatureDoing({
        endsAt: null,
        kind: "idle",
        placeId,
        startedAt: 0,
      });

      return stage(idle, 5 * MINUTES, true).at === PLACES[placeId];
    });

    expect(sat).toStrictEqual(PLACE_IDS.filter((id) => SEATS[id].covered));
    expect(out).toStrictEqual(PLACE_IDS.filter((id) => !SEATS[id].covered));
  });

  it("looks at the view and hears the radio from under cover in the rain", () => {
    const gazing = creatureDoing({
      endsAt: 10 * MINUTES,
      kind: "gaze",
      placeId: "lookout",
      startedAt: 0,
    });

    const listening = creatureDoing({
      endsAt: 10 * MINUTES,
      kind: "listen",
      placeId: "cafe",
      startedAt: 0,
    });

    expect(stage(gazing, 5 * MINUTES).at).toStrictEqual<Point | undefined>(
      SPOTS.gaze?.at
    );
    expect(stage(gazing, 5 * MINUTES, true)).toMatchObject({
      at: SEATS.lookout.at,
      stance: "sat",
    });
    expect(stage(gazing, 10 * MINUTES - 1000, true).stance).toBe("walking");
    expect(stage(listening, 5 * MINUTES, true)).toMatchObject({
      at: SEATS.cafe.at,
      stance: "sat",
    });
  });

  it("leaves the rest of what Bigfish does where it is done, rain or no rain", () => {
    const moved = (
      [
        ["drink", "soak"],
        ["eat", "patch"],
        ["paddle", "cove"],
        ["greet", "jetty"],
        ["tinker", "shed"],
        ["inspecting", "lookout"],
        ["watching", "soak"],
        ["waiting", "cafe"],
        ["sleeping", "hollow"],
      ] as const
    ).filter(([kind, placeId]) => {
      const doing = creatureDoing({
        endsAt: 30 * MINUTES,
        kind,
        placeId,
        startedAt: 0,
      });

      const dry = stage(doing, 15 * MINUTES);
      const wet = stage(doing, 15 * MINUTES, true);

      return dry.at !== wet.at || dry.stance !== wet.stance;
    });

    expect(moved).toStrictEqual([]);
  });

  it("curls up on the bed to sleep", () => {
    const sleeping = creatureDoing({
      endsAt: 8 * 60 * MINUTES,
      kind: "sleeping",
      placeId: "hollow",
      startedAt: 0,
    });

    const staged = stage(sleeping, 60 * MINUTES);

    expect(staged.stance).toBe("curled");
    expect(staged.at).toStrictEqual<Point | undefined>(SPOTS.sleeping?.at);
  });

  it("never spends more than a third of a short task getting there", () => {
    const brief = creatureDoing({
      endsAt: 9000,
      kind: "paddle",
      placeId: "cove",
      startedAt: 0,
    });

    expect(stage(brief, 3001).at).toStrictEqual<Point | undefined>(
      SPOTS.paddle?.at
    );
    expect(stage(brief, 5999).stance).toBe("standing");
  });
});

describe("staging Bigfish off the track", () => {
  it("walks out to a landmark over open ground, and ends up at it", () => {
    const endsAt = walkDuration({ landmark: "orchard", route: ["patch"] });

    const out = creatureDoing({
      endsAt,
      kind: "walking",
      landmark: "orchard",
      placeId: "patch",
      route: ["patch"],
      startedAt: 0,
    });

    const halfway = stage(out, endsAt / 2);

    expect(stage(out, 0).at).toStrictEqual(PLACES.patch);
    expect(stage(out, endsAt).at).toStrictEqual(LANDMARKS.orchard);
    expect(halfway.stance).toBe("walking");
    expect(halfway.at.y).toBeGreaterThan(PLACES.patch.y);
    expect(halfway.at.y).toBeLessThan(LANDMARKS.orchard.y);
  });

  it("walks back from a landmark the way it came, then along the track", () => {
    const endsAt = walkDuration({
      leaving: "orchard",
      route: ["patch", "hollow"],
    });

    const back = creatureDoing({
      endsAt,
      kind: "walking",
      leaving: "orchard",
      placeId: "patch",
      route: ["patch", "hollow"],
      startedAt: 0,
    });

    const spur = walkDuration({ landmark: "orchard", route: ["patch"] });
    const atThePlace = stage(back, spur).at;

    expect(stage(back, 0).at).toStrictEqual(LANDMARKS.orchard);
    expect(atThePlace.x).toBeCloseTo(PLACES.patch.x, 0);
    expect(atThePlace.y).toBeCloseTo(PLACES.patch.y, 0);
    expect(stage(back, endsAt).at).toStrictEqual(PLACES.hollow);
  });

  it("stands at a landmark looking at it, and sits there to wait", () => {
    const at = (kind: Activity["kind"]) =>
      stage(
        creatureDoing({
          endsAt: null,
          kind,
          landmark: "cairn",
          placeId: "lookout",
          startedAt: 0,
        }),
        MINUTES
      );

    const stand = LANDMARK_STANDS.cairn;

    expect(at("idle").at).toStrictEqual(LANDMARKS.cairn);
    expect(at("idle").stance).toBe("standing");
    expect(at("idle").heading).toBeCloseTo(
      Math.atan2(stand.facing.y - stand.at.y, stand.facing.x - stand.at.x)
    );
    expect(at("waiting").stance).toBe("sat");
    // The Lookout has a shelter, but it is not out at the cairn.
    expect(
      stage(
        creatureDoing({
          endsAt: null,
          kind: "waiting",
          landmark: "cairn",
          placeId: "lookout",
          startedAt: 0,
        }),
        MINUTES,
        true
      ).at
    ).toStrictEqual(LANDMARKS.cairn);
  });

  it("stands a step or two back from each landmark, on dry ground", () => {
    for (const id of LANDMARK_IDS.filter((landmark) => !isTidal(landmark))) {
      const { at, facing } = LANDMARK_STANDS[id];
      const away = Math.hypot(facing.x - at.x, facing.y - at.y);

      expect(inlandOf(at)).toBeGreaterThan(6);
      expect(away).toBeGreaterThan(4);
    }
  });

  it("stands at the rock pools on sand the sea has left, whenever Bigfish can be there", () => {
    const { at, facing } = LANDMARK_STANDS.pools;
    const sea = (LANDMARKS.pools.uncoveredBelow ?? 0) * TIDE_REACH;

    // Under the sea at its middle height, and clear of it by low water.
    expect(heightAt(at)).toBeLessThan(0);
    expect(heightAt(at)).toBeGreaterThan(sea + 0.03);
    expect(Math.hypot(facing.x - at.x, facing.y - at.y)).toBeGreaterThan(4);
    expect(facing).toStrictEqual(ROCK_POOLS_AT);
  });

  it("goes a little way off and comes back on a wander round a place", () => {
    const wandering = creatureDoing({
      endsAt: 5 * MINUTES,
      kind: "wandering",
      placeId: "shed",
      startedAt: 0,
    });

    const { x, y } = PLACES.shed;

    expect(stage(wandering, 0).at).toStrictEqual({ x, y });
    expect(stage(wandering, 0).stance).toBe("walking");
    expect(stage(wandering, 2.5 * MINUTES).at).toStrictEqual(WANDERS.shed.at);
    expect(stage(wandering, 5 * MINUTES).at).toStrictEqual({ x, y });
  });

  it("keeps every wander round a place on dry ground, clear of the walls", () => {
    for (const place of PLACE_IDS) {
      const { at } = WANDERS[place];

      expect(inlandOf(at)).toBeGreaterThan(6);
      expect(isIn(SHED, at)).toBeFalsy();
      expect(isIn(CAFE, at)).toBeFalsy();
    }
  });
});

/** The tide from its lowest to its highest. */
const TIDES = [-1, -0.5, 0, 0.5, 1];

const doingAtCove = (kind: "paddle" | "watching"): Creature =>
  creatureDoing({
    endsAt: 30 * MINUTES,
    kind,
    placeId: "cove",
    startedAt: 0,
  });

describe("staging Bigfish at the water's edge", () => {
  it("paddles as deep in the water wherever the tide has it", () => {
    const depths = TIDES.map((tide) => {
      const { at } = stage(doingAtCove("paddle"), 15 * MINUTES, false, tide);

      return tide * TIDE_REACH - heightAt(at);
    });

    // Up to the belly at the most, and never out of its depth.
    expect(Math.min(...depths)).toBeGreaterThan(0.3);
    expect(Math.max(...depths)).toBeLessThan(0.55);
  });

  it("watches the fish from the water's edge wherever the tide has it", () => {
    const over = TIDES.map((tide) => {
      const { at } = stage(doingAtCove("watching"), 15 * MINUTES, false, tide);

      return heightAt(at) - tide * TIDE_REACH;
    });

    // Within a hand of the water, either side of it.
    expect(Math.min(...over)).toBeGreaterThan(-0.1);
    expect(Math.max(...over)).toBeLessThan(0.15);
  });

  it("is further up the sand the higher the tide", () => {
    const low = stage(doingAtCove("paddle"), 15 * MINUTES, false, -1).at;
    const high = stage(doingAtCove("paddle"), 15 * MINUTES, false, 1).at;

    expect(high.y).toBeCloseTo(low.y - TIDE_RUN * 2);
    expect(high.x).toBeCloseTo(low.x);
  });

  it("leaves what is done away from the water where it is", () => {
    const drinkingLow = stage(drinking, 15 * MINUTES, false, -1);
    const drinkingHigh = stage(drinking, 15 * MINUTES, false, 1);

    expect(drinkingHigh.at).toStrictEqual(drinkingLow.at);
  });

  it("knows the Cove's haunt by where the tide has it", () => {
    const high = hauntAt("cove", 1);
    const from = high?.from ?? PLACES.cove;

    expect(hauntWatchedFrom(from, 1)?.place).toBe("cove");
    expect(hauntWatchedFrom(from, -1)).toBeNull();
    expect(hauntAt("soak", 1)).toBe(HAUNTS.soak);
    expect(hauntAt("cove", 0)).toBe(HAUNTS.cove);
  });
});

describe("the spots Bigfish steps over to", () => {
  it("are on dry ground, except the two that are out over the water", () => {
    const wet = Object.entries(SPOTS)
      .filter(([, spot]) => heightAt(spot.at) < 0.3)
      .map(([kind]) => kind);

    expect(wet).toStrictEqual(["greet", "paddle"]);
  });

  it("put Bigfish on the jetty to meet the ferry, and in the shallows to paddle", () => {
    const greet = SPOTS.greet?.at ?? PLACES.jetty;
    const paddle = SPOTS.paddle?.at ?? PLACES.cove;

    expect(isOnJetty(greet)).toBeTruthy();
    expect(inlandOf(paddle)).toBeLessThan(0);
    expect(heightAt(paddle)).toBeGreaterThan(-0.7);
  });

  it("are all outside the walls of the Cafe", () => {
    const inside = Object.entries(SPOTS)
      .filter(([, spot]) => isIn(CAFE, spot.at))
      .map(([kind]) => kind);

    expect(inside).toStrictEqual([]);
  });

  it("put Bigfish just inside the open front of the Shed to make things", () => {
    const making = SPOTS.making?.at ?? PLACES.shed;

    expect(isIn(SHED, making)).toBeTruthy();
    expect(isIn(SHED, PLACES.shed)).toBeFalsy();
  });
});
