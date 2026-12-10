import type { Point } from "../../world/map.ts";
import { PLACES, PLACE_IDS, TRACK_LINES } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { coveShare, heightAt, inlandOf, nearestOnTracks } from "./ground.ts";
import {
  METRES_PER_UNIT,
  BED,
  PATCH,
  POOL,
  SHORE,
  alongJetty,
  reachIn,
  toGround,
} from "./island.ts";
import { add, createForm } from "./kit.ts";
import type { Vec } from "./kit.ts";
import { SHED, CAFE, offStands, outsideHaunts } from "./layout.ts";
import { TAU } from "./maths.ts";
import { lushAt, wetAt } from "./meadow.ts";
import { growAgave, growPine } from "./plants.ts";
import { boulder, ledge, mossed } from "./props.ts";
import type { Site } from "./site.ts";

/**
 * The stone of the island: the slabs along the water's edge, the shelves
 * that show under the shallows, the boulders, the pavers on the tracks, and
 * the rocky islets out to sea.
 */

const between = (low: number, high: number, chance: number): number =>
  low + (high - low) * chance;

/** A spot a little way inland of a point on the shore. */
interface Edge {
  at: Point;
  /** The way inland from there, as a direction on the map. */
  inland: Point;
}

/** Points along the shore, each about `gap` map units after the last. */
const alongShore = (gap: number): Edge[] => {
  const edges: Edge[] = [];
  let since = 0;

  for (const [index, at] of SHORE.entries()) {
    const before = SHORE.at(index - 1) ?? at;
    const after = SHORE[(index + 1) % SHORE.length] ?? at;
    since += Math.hypot(at.x - before.x, at.y - before.y);

    if (since >= gap) {
      since = 0;
      const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;

      const across = {
        x: -(after.y - before.y) / length,
        y: (after.x - before.x) / length,
      };

      const facesIn =
        inlandOf({ x: at.x + across.x * 6, y: at.y + across.y * 6 }) > 0;

      edges.push({
        at,
        inland: facesIn ? across : { x: -across.x, y: -across.y },
      });
    }
  }

  return edges;
};

const stepIn = (edge: Edge, inland: number, sideways: number): Point => ({
  x: edge.at.x + edge.inland.x * inland - edge.inland.y * sideways,
  y: edge.at.y + edge.inland.y * inland + edge.inland.x * sideways,
});

/** Whether a point is where the jetty comes ashore. */
const isByJetty = (point: Point): boolean => {
  const { along, across } = alongJetty(point);

  return along > -14 && along < 110 && Math.abs(across) < 16;
};

/**
 * A slab of stone at the water's edge or under it: where its middle is on
 * the map, how high its foot is in metres, and what the kit is asked for.
 */
interface Slab {
  at: Point;
  foot: number;
  /** Its radius, how thick it is over its foot, and how far it is sunk. */
  size: Vec;
  seed: number;
}

/** A ledge can reach this many times further than its size, at its longest. */
const LONGEST = 1.62;

/** How far apart the slabs at the water's edge are, in map units. */
const LEDGE_GAP = 13;

const ledgesAlong = (): Slab[] => {
  const slabs: Slab[] = [];

  for (const [index, edge] of alongShore(LEDGE_GAP).entries()) {
    const sandy = coveShare(edge.at) > 0.3;

    if (!sandy && !isByJetty(edge.at)) {
      const roll = (turn: number): number => hashUnit(index + 11, turn);

      // A slab at the top of the lip, a step above the water.
      const upper = stepIn(
        edge,
        between(3, 8, roll(1)),
        between(-3, 3, roll(2))
      );

      slabs.push(
        {
          at: upper,
          foot: heightAt(upper),
          seed: index * 3 + 1,
          size: [between(1.1, 2.1, roll(3)), between(0.08, 0.26, roll(4)), 1.2],
        },
        // A wider one at the waterline, which the sea laps at.
        {
          at: stepIn(edge, between(-4, 1, roll(5)), between(-4, 4, roll(6))),
          foot: 0,
          seed: index * 3 + 2,
          size: [between(1.4, 2.6, roll(7)), between(0.1, 0.3, roll(8)), 1.6],
        }
      );
    }
  }

  return slabs;
};

/** How many shelves are tried for, under the shallows. */
const SHELVES = 150;

const shelvesUnder = (): Slab[] => {
  const edges = alongShore(7);
  const slabs: Slab[] = [];

  for (let index = 0; index < SHELVES; index += 1) {
    const roll = (turn: number): number => hashUnit(index + 501, turn);
    const edge = edges[Math.floor(roll(1) * edges.length)];

    if (edge) {
      const at = stepIn(edge, -between(7, 46, roll(2) ** 1.5), 0);

      if (coveShare(at) < 0.5 && !isByJetty(at)) {
        const bed = heightAt(at);
        // A shelf is a low slab on the seabed, never a pillar.
        const top = bed + between(0.14, 0.42, roll(3));

        if (top < -0.1 && bed > -1.7) {
          slabs.push({
            at,
            foot: top,
            seed: index + 2000,
            size: [between(1.3, 3, roll(4)), 0, top - bed + 0.5],
          });
        }
      }
    }
  }

  return slabs;
};

/** The slabs along the water's edge, and the shelves under the shallows. */
const SLABS: readonly Slab[] = [...ledgesAlong(), ...shelvesUnder()];

/**
 * How high the stone at the water's edge comes at a point on the map, in
 * metres against the top of the water, or as low as can be where there is
 * none. A slab is taken to reach as far all round as it does at its longest.
 */
export const stoneOver = (point: Point): number => {
  let highest = Number.NEGATIVE_INFINITY;

  for (const { at, foot, size } of SLABS) {
    const [radius, thick] = size;
    const reach = (radius * LONGEST) / METRES_PER_UNIT;

    if (Math.hypot(point.x - at.x, point.y - at.y) < reach) {
      highest = Math.max(highest, foot + thick);
    }
  }

  return highest;
};

const laySlabs = (site: Site): void => {
  for (const { at, foot, seed, size } of SLABS) {
    const spot = toGround(at);
    ledge(site.solid, [spot.x, foot, spot.z], size, seed);
  }
};

/** How far a boulder and its stones keep from where Bigfish and others sit. */
const OFF_STANDS = 13;
const OFF_HAUNTS = 9;

const isClear = (point: Point): boolean =>
  inlandOf(point) > 9 &&
  nearestOnTracks(point).distance > 12 &&
  offStands(point) > OFF_STANDS &&
  outsideHaunts(point) > OFF_HAUNTS &&
  coveShare(point) < 0.2 &&
  reachIn(POOL, point) > 1.5 &&
  reachIn(PATCH, point) > 1.3 &&
  reachIn(BED, point) > 1.6 &&
  Math.hypot(point.x - SHED.at.x, point.y - SHED.at.y) > 34 &&
  Math.hypot(point.x - CAFE.at.x, point.y - CAFE.at.y) > 40;

/**
 * A boulder with a few smaller stones lying by it. Moss takes to the tops
 * of them wherever things grow.
 */
const stones = (site: Site, at: Point, size: number, seed: number): void => {
  const moss = Math.min(1, lushAt(at) * 0.9 + wetAt(at) * 0.7);
  const others = Math.floor(hashUnit(seed, 61) * 3.4);

  for (let index = 0; index <= others; index += 1) {
    const round = hashUnit(seed, 62 + index) * TAU;

    const out =
      index === 0
        ? 0
        : (size * (1.3 + hashUnit(seed, 66 + index))) / METRES_PER_UNIT;

    const spot = toGround({
      x: at.x + Math.cos(round) * out,
      y: at.y + Math.sin(round) * out,
    });

    const stone = createForm();
    boulder(
      stone,
      [spot.x, site.ground.heightAt(spot.x, spot.z), spot.z],
      index === 0 ? size : size * between(0.3, 0.6, hashUnit(seed, 70 + index)),
      seed + index * 13
    );
    add(site.solid, mossed(stone, moss, seed + index));
  }
};

/** How far apart the spots tried for a boulder or a tuft are, in map units. */
const SCATTER = 26;

const scatter = (site: Site): void => {
  for (let row = 0; row * SCATTER < 680; row += 1) {
    for (let column = 0; column * SCATTER < 1000; column += 1) {
      const seed = row * 97 + column;
      const roll = (turn: number): number => hashUnit(seed + 9001, turn);

      const at = {
        x: (column + roll(1)) * SCATTER,
        y: (row + roll(2)) * SCATTER,
      };

      if (isClear(at)) {
        const spot = toGround(at);
        const y = site.ground.heightAt(spot.x, spot.z);

        if (roll(3) < 0.26) {
          stones(site, at, between(0.24, 0.8, roll(4) ** 2), seed);
        } else if (roll(3) < 0.44) {
          growAgave(
            site.growing,
            [spot.x, y, spot.z],
            between(0.4, 0.8, roll(5)),
            seed
          );
        }
      }
    }
  }
};

/** How far apart the pavers on a track are, in map units. */
const PAVER_GAP = 7;

/** A track steeper than this is left as bare worn ground. */
const PAVED_SLOPE = 0.1;

const pave = (site: Site): void => {
  for (const [line, track] of TRACK_LINES.entries()) {
    let since = PAVER_GAP / 2;

    for (const [index, at] of track.points.entries()) {
      const before = track.points[index - 1];

      if (before) {
        const run = Math.hypot(at.x - before.x, at.y - before.y) || 1;
        since += run;

        const slope =
          Math.abs(heightAt(at) - heightAt(before)) / (run * METRES_PER_UNIT);

        if (since >= PAVER_GAP && slope < PAVED_SLOPE && coveShare(at) < 0.4) {
          since = 0;
          const seed = line * 1000 + index;
          const aside = (hashUnit(seed, 1) - 0.5) * 5;

          const spot = toGround({
            x: at.x - ((at.y - before.y) / run) * aside,
            y: at.y + ((at.x - before.x) / run) * aside,
          });

          ledge(
            site.solid,
            [spot.x, site.ground.heightAt(spot.x, spot.z), spot.z],
            [
              between(0.42, 0.72, hashUnit(seed, 2)),
              between(0.025, 0.05, hashUnit(seed, 3)),
              0.3,
            ],
            seed
          );
        }
      }
    }
  }
};

/** How many slabs are laid at each place, and how far out they go. */
const TERRACE_SLABS = 16;
const TERRACE_REACH = 19;

const layTerraces = (site: Site): void => {
  for (const [place, id] of PLACE_IDS.entries()) {
    for (let index = 0; index < TERRACE_SLABS; index += 1) {
      const seed = place * 100 + index + 4000;
      const round = ((index + hashUnit(seed, 1)) / TERRACE_SLABS) * 4 * Math.PI;
      const out = Math.sqrt((index + 0.5) / TERRACE_SLABS) * TERRACE_REACH;

      const at = {
        x: PLACES[id].x + Math.cos(round) * out,
        y: PLACES[id].y + Math.sin(round) * out,
      };

      if (coveShare(at) < 0.4 && inlandOf(at) > 6) {
        const spot = toGround(at);
        ledge(
          site.solid,
          [spot.x, site.ground.heightAt(spot.x, spot.z), spot.z],
          [
            between(0.6, 1.05, hashUnit(seed, 2)),
            between(0.025, 0.055, hashUnit(seed, 3)),
            0.3,
          ],
          seed
        );
      }
    }
  }
};

interface Islet extends Point {
  /** How far it reaches, in metres. */
  size: number;
  seed: number;
}

/** The rocky islets out to sea, on the map and past its edges. */
export const ISLETS: readonly Islet[] = [
  { seed: 1, size: 9, x: 1148, y: 742 },
  { seed: 2, size: 6, x: 1250, y: 640 },
  { seed: 3, size: 13, x: 1420, y: 930 },
  { seed: 4, size: 8, x: 1290, y: 330 },
  { seed: 5, size: 11, x: 1010, y: 1010 },
  { seed: 6, size: 12, x: 560, y: 1080 },
  { seed: 7, size: 7, x: 120, y: 900 },
  { seed: 8, size: 14, x: -280, y: 520 },
  { seed: 9, size: 8, x: -130, y: 60 },
  { seed: 10, size: 12, x: 330, y: -230 },
  { seed: 11, size: 9, x: 930, y: -180 },
  { seed: 12, size: 16, x: 1700, y: 420 },
];

/** Where the low shelf beside an islet is, and how big, for its size. */
const SHELF = { across: -0.9, down: 0.5, size: 0.4 } as const;

/**
 * How far a point on the map is from the nearest islet's rock, in map
 * units. It is less than nothing for a point that is on one.
 */
export const offIslets = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const islet of ISLETS) {
    const size = islet.size / METRES_PER_UNIT;
    least = Math.min(
      least,
      Math.hypot(point.x - islet.x, point.y - islet.y) - size * LONGEST,
      Math.hypot(
        point.x - (islet.x + SHELF.across * size),
        point.y - (islet.y + SHELF.down * size)
      ) -
        SHELF.size * size * LONGEST
    );
  }

  return least;
};

const raiseIslet = (site: Site, islet: Islet): void => {
  const { x, z } = toGround(islet);
  const roll = (turn: number): number => hashUnit(islet.seed + 70, turn);
  const { size, seed } = islet;
  ledge(site.solid, [x, 0, z], [size, 0.7, 0.6], seed * 31);

  const [midX, midZ] = [
    x + (roll(1) - 0.5) * size * 0.5,
    z + (roll(2) - 0.5) * size * 0.4,
  ];

  ledge(site.solid, [midX, 0.7, midZ], [size * 0.62, 0.8, 0.2], seed * 31 + 1);
  ledge(
    site.solid,
    [midX + (roll(3) - 0.5) * size * 0.3, 1.5, midZ + (roll(4) - 0.5) * 2],
    [size * 0.34, 0.7, 0.2],
    seed * 31 + 2
  );
  ledge(
    site.solid,
    [x + size * SHELF.across, 0, z + size * SHELF.down],
    [size * SHELF.size, 0.3, 0.6],
    seed * 31 + 3
  );

  if (size > 7) {
    growPine(site.growing, [midX + size * 0.2, 1.5, midZ - 0.6], {
      height: between(3.4, 5, roll(5)),
      lean: between(0.2, 0.4, roll(6)),
      seed: seed * 31 + 4,
      towards: roll(7) * Math.PI * 2,
    });
    growAgave(
      site.growing,
      [midX - size * 0.3, 1.5, midZ + 0.5],
      0.9,
      seed * 31 + 5
    );
  }
};

/** Lays the island's stone, and raises the islets around it. */
export const layStone = (site: Site): void => {
  laySlabs(site);
  scatter(site);
  pave(site);
  layTerraces(site);

  for (const islet of ISLETS) {
    raiseIslet(site, islet);
  }
};
