import { describe, expect, it } from "bun:test";

import { Box3 } from "three";

import { BED_AT } from "../../../src/client/scene/bed.ts";
import {
  createGround,
  inlandOf,
  nearestOnTracks,
} from "../../../src/client/scene/ground.ts";
import {
  METRES_PER_UNIT,
  isOnJetty,
  toGround,
} from "../../../src/client/scene/island.ts";
import {
  CAFE,
  CAFE_TABLE_AT,
  COVERS,
  HEARTH_AT,
  SEATS,
  SHED,
  SHELTER,
  SPOTS,
  TARP,
  clearOf,
  fromBuilding,
} from "../../../src/client/scene/layout.ts";
import { lushAt } from "../../../src/client/scene/meadow.ts";
import { createBigfish } from "../../../src/client/scene/pikku.ts";
import { TREES } from "../../../src/client/scene/planting.ts";
import { isUnderRoof } from "../../../src/client/scene/rain.ts";
import { BENCH_BACK } from "../../../src/client/scene/shelter.ts";
import { BENCHES, BENCH_DEPTH } from "../../../src/client/scene/things.ts";
import { PLACES, PLACE_IDS } from "../../../src/world/map.ts";
import type { Point } from "../../../src/world/map.ts";

const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** How far Bigfish reaches behind and ahead of where it sits, in metres. */
const satDown = () => {
  const pikku = createBigfish();
  const frame = 1 / 60;

  // Long enough for Bigfish to have settled down onto its rump.
  for (let step = 0; step < 600; step += 1) {
    pikku.update(
      { kind: "waiting", slope: 0, stance: "sat" },
      step * frame,
      frame
    );
  }

  pikku.group.updateMatrixWorld(true);
  const room = new Box3().setFromObject(pikku.group, true);

  return { ahead: room.max.x, behind: -room.min.x };
};

describe("where Bigfish sits down at each place", () => {
  it("is on dry ground, or out on the jetty, and off every track", () => {
    const wet = PLACE_IDS.filter(
      (id) => inlandOf(SEATS[id].at) < 2 && !isOnJetty(SEATS[id].at)
    );

    const inTheRoad = PLACE_IDS.filter(
      (id) => nearestOnTracks(SEATS[id].at).distance < 12
    );

    expect(wet).toStrictEqual([]);
    expect(isOnJetty(SEATS.jetty.at)).toBeTruthy();
    expect(inTheRoad).toStrictEqual([]);
  });

  it("is a short walk from the place, and not on top of what is done there", () => {
    const far = PLACE_IDS.filter((id) => apart(SEATS[id].at, PLACES[id]) > 65);

    const crowded = PLACE_IDS.filter((id) =>
      Object.entries(SPOTS).some(
        ([kind, spot]) =>
          kind !== "nap" &&
          kind !== "sleeping" &&
          apart(SEATS[id].at, spot.at) < 6
      )
    );

    expect(far).toStrictEqual([]);
    expect(crowded).toStrictEqual([]);
  });

  it("is at the Cafe's table, out the front, facing it", () => {
    const seat = SEATS.cafe;

    const out =
      (seat.at.x - CAFE.at.x) * CAFE.front.x +
      (seat.at.y - CAFE.at.y) * CAFE.front.y;

    expect(apart(seat.at, CAFE_TABLE_AT)).toBeGreaterThan(3.5);
    expect(apart(seat.at, CAFE_TABLE_AT)).toBeLessThan(6);
    expect(seat.facing).toStrictEqual(CAFE_TABLE_AT);
    expect(out).toBeGreaterThan(CAFE.depth / 2 + 4);
    expect(clearOf(CAFE, seat.at)).toBeLessThan(10);
  });

  it("is in front of the bed in the Hollow, and beside the fire at the Leafy Patch", () => {
    expect(clearOf(TARP, SEATS.hollow.at)).toBe(0);
    expect(SEATS.hollow.at.y).toBeGreaterThan(BED_AT.y + 6);
    expect(apart(SEATS.patch.at, HEARTH_AT)).toBeLessThan(14);
    expect(apart(SEATS.patch.at, HEARTH_AT)).toBeGreaterThan(8);
    expect(SEATS.patch.facing).toStrictEqual(HEARTH_AT);
  });

  it("has something overhead at five places, and the open sky at three", () => {
    const covered = PLACE_IDS.filter((id) => SEATS[id].covered).toSorted();
    const dry = PLACE_IDS.filter((id) => isUnderRoof(SEATS[id].at)).toSorted();

    expect(covered).toStrictEqual([
      "cafe",
      "cove",
      "hollow",
      "lookout",
      "shed",
    ]);
    expect(dry).toStrictEqual(covered);
    expect(clearOf(SHED, SEATS.shed.at)).toBe(0);
    expect(clearOf(SHELTER, SEATS.lookout.at)).toBe(0);
  });
});

describe("what the world calls shelter", () => {
  it("is every place with a seat that has something over it, and no other", () => {
    expect(PLACE_IDS.filter((id) => PLACES[id].sheltered)).toStrictEqual(
      PLACE_IDS.filter((id) => SEATS[id].covered)
    );
  });
});

describe("the shelter at the Lookout", () => {
  const ground = createGround();

  const corners = [-1, 1].flatMap((end) =>
    [-1, 1].map((side) =>
      fromBuilding(
        SHELTER,
        (end * SHELTER.depth) / 2,
        (side * SHELTER.width) / 2
      )
    )
  );

  it("has a floor that no ground comes up through, which Bigfish stands on", () => {
    const seat = toGround(SEATS.lookout.at);
    const floor = ground.standingAt(seat.x, seat.z);

    const under = corners.map((corner) => {
      const { x, z } = toGround(corner);

      return { ground: ground.heightAt(x, z), stood: ground.standingAt(x, z) };
    });

    const highest = Math.max(...under.map((corner) => corner.ground));
    const lowest = Math.min(...under.map((corner) => corner.ground));

    expect(under.map((corner) => corner.stood)).toStrictEqual(
      under.map(() => floor)
    );
    expect(floor).toBeGreaterThanOrEqual(highest);
    expect(floor - lowest).toBeLessThan(1.2);
    expect(floor).toBeGreaterThan(5);
  });

  it("lets Bigfish step up onto its floor, and not jump", () => {
    const outside = toGround(fromBuilding(SHELTER, 0, SHELTER.width / 2 + 6));
    const edge = toGround(fromBuilding(SHELTER, 0, SHELTER.width / 2 + 1));

    expect(ground.standingAt(outside.x, outside.z)).toBe(
      ground.heightAt(outside.x, outside.z)
    );
    expect(ground.standingAt(edge.x, edge.z)).toBeGreaterThanOrEqual(
      ground.heightAt(edge.x, edge.z)
    );
  });

  it("is a cover, clear of the tracks, with nothing growing through it", () => {
    const nearest = Math.min(
      ...corners.map((corner) => nearestOnTracks(corner).distance)
    );

    const crowded = TREES.filter((tree) => clearOf(SHELTER, tree) < 10);

    expect(COVERS).toContain(SHELTER);
    expect(nearest).toBeGreaterThan(8);
    expect(crowded).toStrictEqual([]);
    expect(lushAt(SHELTER.at)).toBe(0);
  });

  it("seats Bigfish in front of its bench and not in it, all under the roof", () => {
    const { ahead, behind } = satDown();
    const seat = SEATS.lookout.at;

    // How far in front of the shelter's middle Bigfish sits, in metres.
    const forward =
      ((seat.x - SHELTER.at.x) * SHELTER.front.x +
        (seat.y - SHELTER.at.y) * SHELTER.front.y) *
      METRES_PER_UNIT;

    // The front of the bench is behind the middle, and so less than nothing.
    const benchFront = -(BENCH_BACK - BENCH_DEPTH / 2);
    const nose = fromBuilding(SHELTER, (forward + ahead) / METRES_PER_UNIT, 0);

    // The big fat fish's body sits differently from a capybara's: it reaches
    // little past the middle behind it. It must still stay clear of the bench.
    expect(behind).toBeGreaterThan(-0.5);
    expect(forward - behind).toBeGreaterThan(benchFront + 0.05);
    expect(isUnderRoof(nose)).toBeTruthy();
  });

  it("has the Lookout's bench under it, so there is none set out there", () => {
    const outside = BENCHES.filter(
      (bench) => apart(bench.at, PLACES.lookout) < 80
    );

    expect(outside).toStrictEqual([]);
    expect(BENCHES).toHaveLength(2);
  });
});
