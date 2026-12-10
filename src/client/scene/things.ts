import { Matrix4 } from "three";

import type { PlaceId, Point } from "../../world/map.ts";
import { PLACES } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { hung } from "./growth.ts";
import { METRES_PER_UNIT, PATCH, onJetty, toGround } from "./island.ts";
import {
  add,
  beam,
  box,
  createForm,
  facingIn,
  facingOut,
  loft,
  quad,
  triangle,
} from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { PARASOL, SHED, CAFE, fromBuilding } from "./layout.ts";
import type { Set } from "./layout.ts";
import { TAU } from "./maths.ts";
import { lushAt, wetAt } from "./meadow.ts";
import { ORCHARD_THINGS } from "./orchard.ts";
import type { Rgb } from "./palette.ts";
import {
  BOAT_BLUE,
  CANVAS,
  PAPER,
  PLASTER,
  POPPY,
  STONE,
  STONE_FACE,
  STONE_PALE,
  STRAW,
  TERRACOTTA,
  TERRACOTTA_DARK,
  TIMBER,
  TIMBER_DARK,
  TIMBER_PALE,
  blend,
  shade,
  vary,
} from "./palette.ts";
import { boulder, mossed } from "./props.ts";
import { offLine } from "./sight.ts";
import { onGround } from "./site.ts";
import type { Site } from "./site.ts";

/**
 * The things people have left about the island: benches, signposts, old
 * walls, a boat or two, washing on a line. None of it does anything. It is
 * there so that the island looks lived on, and none of it stands on a
 * track or between the camera and Bigfish.
 */

const between = (low: number, high: number, chance: number): number =>
  low + (high - low) * chance;

/** Sets a form built about its own foot down at a spot, turned. */
const setAt = (into: Form, part: Form, [x, y, z]: Vec, turn: number): void => {
  add(into, part, new Matrix4().makeRotationY(turn).setPosition(x, y, z));
};

/** How far a bench is from its front to its back, in metres. */
export const BENCH_DEPTH = 0.44;

/** A bench of planks, facing +z. */
export const benchForm = (): Form => {
  const form = createForm();

  for (const side of [-1, 1]) {
    box(form, [side * 0.62, 0, 0], [0.1, 0.4, BENCH_DEPTH], TIMBER_DARK);
    box(form, [side * 0.62, 0.4, -0.25], [0.08, 0.52, 0.06], TIMBER_DARK);
  }

  for (const [index, z] of [-0.15, 0, 0.15].entries()) {
    box(form, [0, 0.4, z], [1.6, 0.05, 0.13], {
      side: shade(TIMBER, 0.9),
      top: vary(TIMBER, hashUnit(index, 3), 0.06),
    });
  }

  for (const y of [0.56, 0.76]) {
    box(form, [0, y, -0.25], [1.6, 0.12, 0.04], vary(TIMBER, y, 0.05));
  }

  return form;
};

/** A post with a board for each place it points the way to. */
const signForm = (at: Point, places: readonly PlaceId[]): Form => {
  const form = createForm();
  box(form, [0, -0.2, 0], [0.11, 2.3, 0.11], TIMBER_DARK);

  for (const [index, id] of places.entries()) {
    const place = PLACES[id];
    // Up is north on the map and south is +z, so the turn goes backwards.
    const turn = -Math.atan2(place.y - at.y, place.x - at.x);
    const y = 1.86 - index * 0.27;
    const way: readonly [number, number] = [Math.cos(turn), -Math.sin(turn)];
    const board = vary(PAPER, hashUnit(index, 7), 0.04);
    box(
      form,
      [way[0] * 0.36, y, way[1] * 0.36],
      [0.62, 0.19, 0.045],
      { side: board, top: shade(board, 0.9) },
      turn
    );
    const tip: Vec = [way[0] * 0.84, y + 0.095, way[1] * 0.84];
    const low: Vec = [way[0] * 0.67, y, way[1] * 0.67];
    const high: Vec = [way[0] * 0.67, y + 0.19, way[1] * 0.67];
    triangle(form, low, tip, high, TERRACOTTA);
    triangle(form, low, high, tip, TERRACOTTA);
  }

  return form;
};

/** The hull of a rowing boat at each station along it, stern to bow. */
const STATIONS: readonly (readonly [number, number, number])[] = [
  [-1.5, 0.44, 0.5],
  [-0.8, 0.62, 0.48],
  [0, 0.68, 0.48],
  [0.8, 0.54, 0.52],
  [1.35, 0.26, 0.58],
  [1.68, 0, 0.66],
];

/** A rowing boat, its bow towards +x. */
const boatForm = (paint: Rgb): Form => {
  const rings = STATIONS.map(([x, half, high]): Vec[] => [
    [x, high, -half],
    [x, high * 0.34, -half * 0.8],
    [x, 0, 0],
    [x, high * 0.34, half * 0.8],
    [x, high, half],
  ]);

  const outside = createForm();
  const inside = createForm();

  for (let station = 0; station + 1 < rings.length; station += 1) {
    const here = rings[station] ?? [];
    const next = rings[station + 1] ?? [];

    for (let strake = 0; strake < 4; strake += 1) {
      const corners = [
        here[strake],
        here[strake + 1],
        next[strake + 1],
        next[strake],
      ];

      const [a, b, c, d] = corners;

      if (a && b && c && d) {
        // The top strake is painted; below it the hull is pale.
        const upper = strake === 0 || strake === 3;
        quad(outside, [a, b, c, d], upper ? paint : shade(PLASTER, 0.97));
        quad(inside, [a, b, c, d], vary(TIMBER_PALE, station * 0.2, 0.05));
      }
    }
  }

  const [stern] = rings;
  const [portTop, portLow, keel, starLow, starTop] = stern ?? [];

  if (portTop && portLow && keel && starLow && starTop) {
    for (const [a, b, c] of [
      [keel, portLow, portTop],
      [keel, portTop, starTop],
      [keel, starTop, starLow],
    ] as const) {
      triangle(outside, a, b, c, paint);
      triangle(inside, a, b, c, TIMBER_PALE);
    }
  }

  const form = createForm();
  add(form, facingOut(outside));
  add(form, facingIn(inside));

  for (const x of [-0.7, 0.35]) {
    box(form, [x, 0.3, 0], [0.24, 0.04, 1.16], TIMBER);
  }

  beam(form, [-1.2, 0.36, 0.22], [0.9, 0.44, 0.34], 0.045, TIMBER_PALE);
  beam(form, [-1.2, 0.36, -0.22], [0.9, 0.44, -0.34], 0.045, TIMBER_PALE);

  return form;
};

/**
 * The top of a rowing boat, from gunwale to gunwale. A boat on the water
 * sits low in it, and the sea is one flat sheet that knows nothing of
 * hulls, so it would show inside the boat as if the boat were swamped. This
 * is laid over the boat and drawn as nothing at all: all it does is keep
 * the sea from being drawn through it.
 */
const boatLid = (): Form => {
  const form = createForm();

  for (let station = 0; station + 1 < STATIONS.length; station += 1) {
    const [x, half, high] = STATIONS[station] ?? [0, 0, 0];
    const [nextX, nextHalf, nextHigh] = STATIONS[station + 1] ?? [0, 0, 0];
    quad(
      form,
      [
        [x, high, -half],
        [x, high, half],
        [nextX, nextHigh, nextHalf],
        [nextX, nextHigh, -nextHalf],
      ],
      PAPER
    );
  }

  return form;
};

/** How many panels a parasol has. */
const PANELS = 8;

/** A beach parasol, leaning a little, over a striped towel. */
const parasolForm = (): Form => {
  const form = createForm();
  const top: Vec = [0.22, 2.2, 0];
  beam(form, [0, -0.2, 0], top, 0.05, TIMBER_PALE);

  for (let panel = 0; panel < PANELS; panel += 1) {
    const rim = (index: number): Vec => {
      const round = (index / PANELS) * TAU;

      return [
        top[0] + Math.cos(round) * 1.25 - 0.05,
        1.78 + Math.cos(round) * 0.1,
        Math.sin(round) * 1.25,
      ];
    };

    const colour = panel % 2 === 0 ? TERRACOTTA : CANVAS;
    triangle(form, top, rim(panel + 1), rim(panel), colour);
    triangle(form, top, rim(panel), rim(panel + 1), shade(colour, 0.78));
  }

  for (let stripe = 0; stripe < 5; stripe += 1) {
    box(
      form,
      [1.1, 0.01, -0.72 + stripe * 0.36],
      [0.9, 0.02, 0.36],
      stripe % 2 === 0 ? BOAT_BLUE : PAPER
    );
  }

  return form;
};

/** A level ring of so many points about the upright, at a height. */
const ringOf =
  (sides: number) =>
  (y: number, radius: number): Vec[] =>
    Array.from({ length: sides }, (_, side): Vec => {
      const round = (side / sides) * TAU;

      return [Math.cos(round) * radius, y, Math.sin(round) * radius];
    });

/** A barrel, standing. */
const barrelForm = (seed: number): Form => {
  const form = createForm();
  const wood = vary(TIMBER, hashUnit(seed, 1), 0.08);
  const ring = ringOf(8);
  loft(
    form,
    [
      ring(0, 0.25),
      ring(0.22, 0.31),
      ring(0.3, 0.32),
      ring(0.56, 0.32),
      ring(0.64, 0.31),
      ring(0.86, 0.25),
    ],
    {
      end: shade(wood, 1.08),
      // The hoops are the short rings, a third and two thirds of the way up.
      side: (level) => (level === 1 || level === 3 ? TIMBER_DARK : wood),
    }
  );

  return facingOut(form);
};

/** A crate, with its lid a shade paler. */
const crateForm = (size: number, seed: number): Form => {
  const form = createForm();
  const wood = vary(TIMBER_PALE, hashUnit(seed, 2), 0.1);
  box(form, [0, 0, 0], [size, size * 0.8, size], {
    side: shade(wood, 0.9),
    top: wood,
  });
  box(
    form,
    [0, size * 0.8, 0],
    [size * 1.04, 0.04, size * 1.04],
    shade(wood, 1.06)
  );

  return form;
};

/** A beehive on short legs, with a pitched lid. */
const hiveForm = (seed: number): Form => {
  const form = createForm();

  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.2, 0.2]) {
      box(form, [x, 0, z], [0.06, 0.22, 0.06], TIMBER_DARK);
    }
  }

  const paint = vary(seed % 2 === 0 ? PAPER : STRAW, hashUnit(seed, 3), 0.05);
  box(form, [0, 0.22, 0], [0.52, 0.26, 0.52], paint);
  box(form, [0, 0.5, 0], [0.52, 0.24, 0.52], shade(paint, 0.94));
  box(form, [0, 0.74, 0], [0.62, 0.07, 0.62], TERRACOTTA_DARK);

  return form;
};

/** A stack of split logs. */
const woodpileForm = (): Form => {
  const form = createForm();

  for (const [row, count] of [5, 4, 3].entries()) {
    for (let log = 0; log < count; log += 1) {
      const z = (log - (count - 1) / 2) * 0.23;
      const y = 0.11 + row * 0.2;
      const bark = vary(TIMBER_DARK, hashUnit(row, log), 0.12);
      beam(form, [-0.45, y, z], [0.45, y, z], 0.2, bark, 6);
    }
  }

  return form;
};

/** A buoy, floating: a float with a mark on a pole. */
const buoyForm = (): Form => {
  const form = createForm();
  const ring = ringOf(7);
  loft(
    form,
    [
      ring(-0.3, 0.05),
      ring(-0.05, 0.3),
      ring(0.2, 0.3),
      ring(0.42, 0.14),
      ring(0.95, 0.05),
    ],
    { end: POPPY, side: (level) => (level === 1 ? PAPER : POPPY), start: POPPY }
  );
  const whole = facingOut(form);
  box(whole, [0, 0.95, 0], [0.16, 0.16, 0.16], PAPER);

  return whole;
};

/** A run of old wall, stone laid on stone with nothing between. */
const layWall = (site: Site, from: Point, to: Point, seed: number): void => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) * METRES_PER_UNIT;
  const stones = Math.max(2, Math.round(length / 0.52));
  const turn = -Math.atan2(to.y - from.y, to.x - from.x);

  for (let index = 0; index < stones; index += 1) {
    const roll = (salt: number): number => hashUnit(seed * 131 + index, salt);
    const share = (index + 0.5) / stones;

    const at = {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
    };

    const [x, ground, z] = onGround(site, at);
    const moss = Math.min(1, lushAt(at) * 0.8 + wetAt(at) * 0.6 + 0.15);
    // Here and there a stone has fallen out, or the wall has come down.
    let courses = 0;

    if (roll(1) > 0.06) {
      courses = roll(2) > 0.2 ? 2 : 1;
    }

    let y = ground - 0.08;

    for (let course = 0; course < courses; course += 1) {
      const high = between(0.24, 0.34, roll(10 + course));
      const stone = createForm();
      box(
        stone,
        [
          x + (roll(20 + course) - 0.5) * 0.08,
          y,
          z + (roll(30 + course) - 0.5) * 0.08,
        ],
        [
          between(0.5, 0.64, roll(40 + course)),
          high,
          between(0.34, 0.46, roll(50 + course)) - course * 0.05,
        ],
        {
          bevel: 0.05,
          side: vary(
            blend(STONE_FACE, STONE, roll(60 + course)),
            roll(70),
            0.07
          ),
          top: vary(STONE_PALE, roll(80 + course), 0.05),
        },
        turn + (roll(90 + course) - 0.5) * 0.3
      );
      add(site.solid, mossed(stone, moss, seed + index + course));
      y += high - 0.02;
    }
  }
};

/** A fence of posts and two rails along a line of points on the map. */
const raiseFence = (site: Site, line: readonly Point[]): void => {
  const posts = line.map((point) => onGround(site, point));

  for (const [index, [x, y, z]] of posts.entries()) {
    box(
      site.solid,
      [x, y - 0.15, z],
      [0.1, 0.95, 0.1],
      vary(TIMBER, hashUnit(index, 5), 0.08)
    );
    const next = posts[index + 1];

    if (next) {
      for (const high of [0.36, 0.66]) {
        beam(
          site.solid,
          [x, y + high, z],
          [next[0], next[1] + high, next[2]],
          0.06,
          vary(TIMBER_PALE, hashUnit(index, 6 + high), 0.08)
        );
      }
    }
  }
};

const WASHING: readonly Rgb[] = [CANVAS, TERRACOTTA, PAPER, BOAT_BLUE, STRAW];

/** How high the line is strung, and how many strips each cloth is cut in. */
const LINE_HEIGHT = 1.75;
const CLOTH_STRIPS = 4;

/** Washing on a line between two posts. The cloths flap in the wind. */
const hangWashing = (site: Site, from: Point, to: Point): void => {
  const start = onGround(site, from);
  const end = onGround(site, to);
  const top = Math.max(start[1], end[1]) + LINE_HEIGHT;

  for (const [x, y, z] of [start, end]) {
    beam(site.solid, [x, y - 0.2, z], [x, top + 0.06, z], [0.09, 0.07], TIMBER);
  }

  const along = (share: number, drop = 0): Vec => [
    start[0] + (end[0] - start[0]) * share,
    top - Math.sin(share * Math.PI) * 0.12 - drop,
    start[2] + (end[2] - start[2]) * share,
  ];

  for (let part = 0; part < 6; part += 1) {
    beam(site.solid, along(part / 6), along((part + 1) / 6), 0.02, PAPER, 3);
  }

  const cloth = createForm();
  let share = 0.1;

  for (const [index, colour] of WASHING.entries()) {
    const wide = between(0.09, 0.15, hashUnit(index, 41));
    const long = between(0.55, 0.95, hashUnit(index, 43));

    for (let strip = 0; strip < CLOTH_STRIPS; strip += 1) {
      const upper = (strip / CLOTH_STRIPS) * long;
      const lower = ((strip + 1) / CLOTH_STRIPS) * long;

      const corners = [
        along(share, upper),
        along(share, lower),
        along(share + wide, lower),
        along(share + wide, upper),
      ] as const;

      const [a, b, c, d] = corners;
      const tone = shade(colour, strip % 2 === 0 ? 1 : 0.95);
      triangle(cloth, a, b, c, tone);
      triangle(cloth, a, c, d, tone);
      triangle(cloth, a, c, b, shade(tone, 0.88));
      triangle(cloth, a, d, c, shade(tone, 0.88));
    }

    share += wide + between(0.03, 0.06, hashUnit(index, 47));
  }

  hung(site.growing, cloth, (_x, y) => Math.max(0, top - 0.1 - y) * 0.42);
};

/** A pile of stones, one on another, such as walkers leave on a hilltop. */
const pileCairn = (site: Site, at: Point): void => {
  const [x, ground, z] = onGround(site, at);
  let y = ground;

  for (const [index, size] of [0.42, 0.33, 0.26, 0.19, 0.12].entries()) {
    boulder(
      site.solid,
      [x + (hashUnit(index, 9) - 0.5) * 0.08, y, z],
      size,
      400 + index * 7
    );
    y += size * 0.62;
  }
};

/**
 * Where the benches are, and what each looks out at. The Lookout's is under
 * the shelter there, and is built with it.
 */
export const BENCHES: readonly Set[] = [
  { at: { x: 557, y: 404 }, towards: Math.PI },
  { at: { x: 868, y: 520 }, towards: 0.9 },
];

interface Sign {
  at: Point;
  to: readonly PlaceId[];
}

/** Where the signposts stand, and where each points. */
export const SIGNS: readonly Sign[] = [
  { at: { x: 515, y: 350 }, to: ["lookout", "shed", "cove"] },
  { at: { x: 421, y: 216 }, to: ["hollow", "lookout", "soak"] },
  { at: { x: 863, y: 547 }, to: ["cafe", "cove"] },
  { at: { x: 682, y: 257 }, to: ["lookout", "cafe", "soak"] },
];

/** The runs of old wall, each from one point to another. */
export const WALLS: readonly (readonly [Point, Point])[] = [
  [
    { x: 556, y: 332 },
    { x: 628, y: 298 },
  ],
  [
    { x: 268, y: 276 },
    { x: 328, y: 246 },
  ],
  [
    { x: 516, y: 562 },
    { x: 596, y: 566 },
  ],
  [
    { x: 596, y: 566 },
    { x: 640, y: 552 },
  ],
  [
    { x: 420, y: 300 },
    { x: 444, y: 344 },
  ],
];

/** The fence along the back of the Leafy Patch. */
export const FENCE: readonly Point[] = Array.from({ length: 9 }, (_, post) => {
  const round = Math.PI * (1.08 + post * 0.105);

  return {
    x: PATCH.x + Math.cos(round) * PATCH.radiusX * 1.32,
    y: PATCH.y + Math.sin(round) * PATCH.radiusY * 1.4,
  };
});

/** The washing line, by the workshop. */
export const WASHING_LINE: readonly [Point, Point] = [
  { x: 708, y: 220 },
  { x: 736, y: 229 },
];

const BEACHED: Set = { at: { x: 246, y: 548 }, towards: 2.2 };

/** Where each of the three beehives stands. */
export const HIVES: readonly Point[] = [
  { x: 566, y: 372 },
  { x: 574, y: 366 },
  { x: 579, y: 375 },
];

const CAIRN: Point = { x: 626, y: 102 };
const WOODPILE: Point = fromBuilding(SHED, -3, -21);

const STORES: readonly Point[] = [
  fromBuilding(CAFE, 3, -24),
  fromBuilding(CAFE, -2, -25),
  fromBuilding(CAFE, 1, -28),
  onJetty(-7, 15),
  onJetty(-11, 18),
];

const MOORED: Point = onJetty(46, -15);

/** How deep the moored boat sits in the water, in metres, and its turn. */
const MOORED_DRAUGHT = 0.14;
const MOORED_TURN = -0.9;

const BUOYS: readonly Point[] = [
  onJetty(128, 26),
  { x: 300, y: 664 },
  { x: 404, y: 642 },
  { x: 952, y: 470 },
];

/** Everything set out that stands on the land, for keeping clear of. */
const STANDING: readonly Point[] = [
  ...BENCHES.map((bench) => bench.at),
  ...SIGNS.map((sign) => sign.at),
  ...HIVES,
  ...FENCE,
  ...WASHING_LINE,
  BEACHED.at,
  PARASOL.at,
  CAIRN,
  WOODPILE,
  ...STORES,
  ...ORCHARD_THINGS,
];

/** Every spot on the land where a thing stands, for checking them. */
export const THINGS: readonly Point[] = [
  ...STANDING,
  ...WALLS.flatMap(([from, to]) => [from, to]),
];

/**
 * How far a point is from the nearest thing set out, in map units. What
 * grows keeps back from them.
 */
export const clearOfThings = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const thing of STANDING) {
    least = Math.min(least, Math.hypot(point.x - thing.x, point.y - thing.y));
  }

  for (const [from, to] of [...WALLS, WASHING_LINE]) {
    least = Math.min(least, offLine(point, from, to));
  }

  for (let post = 0; post + 1 < FENCE.length; post += 1) {
    const from = FENCE[post];
    const to = FENCE[post + 1];

    if (from && to) {
      least = Math.min(least, offLine(point, from, to));
    }
  }

  return least;
};

/** Sets everything out. */
export const setOut = (site: Site): void => {
  for (const bench of BENCHES) {
    // A bench is built facing +z, which is south on the map.
    setAt(
      site.solid,
      benchForm(),
      onGround(site, bench.at),
      Math.PI / 2 - bench.towards
    );
  }

  for (const sign of SIGNS) {
    setAt(site.solid, signForm(sign.at, sign.to), onGround(site, sign.at), 0);
  }

  for (const [index, [from, to]] of WALLS.entries()) {
    layWall(site, from, to, index + 1);
  }

  raiseFence(site, FENCE);
  hangWashing(site, ...WASHING_LINE);
  pileCairn(site, CAIRN);

  const beach = onGround(site, BEACHED.at);
  setAt(
    site.solid,
    boatForm(BOAT_BLUE),
    [beach[0], beach[1] + 0.02, beach[2]],
    -BEACHED.towards
  );
  setAt(
    site.solid,
    parasolForm(),
    onGround(site, PARASOL.at),
    -PARASOL.towards
  );
  const mooring = toGround(MOORED);
  const afloat: Vec = [mooring.x, -MOORED_DRAUGHT, mooring.z];
  setAt(site.afloat, boatForm(TERRACOTTA), afloat, MOORED_TURN);
  setAt(site.dry, boatLid(), afloat, MOORED_TURN);

  for (const buoy of BUOYS) {
    const spot = toGround(buoy);
    setAt(site.afloat, buoyForm(), [spot.x, 0, spot.z], 0);
  }

  for (const [index, hive] of HIVES.entries()) {
    setAt(
      site.solid,
      hiveForm(index),
      onGround(site, hive),
      hashUnit(index, 11) * 0.6
    );
  }

  setAt(
    site.solid,
    woodpileForm(),
    onGround(site, WOODPILE),
    Math.atan2(-SHED.front.x, -SHED.front.y)
  );

  for (const [index, store] of STORES.entries()) {
    const part =
      index % 2 === 0
        ? barrelForm(index)
        : crateForm(between(0.5, 0.7, hashUnit(index, 13)), index);

    setAt(site.solid, part, onGround(site, store), hashUnit(index, 17) * TAU);
  }
};
