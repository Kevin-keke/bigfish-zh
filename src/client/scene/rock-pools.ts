import type { Point } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { heightAt } from "./ground.ts";
import { METRES_PER_UNIT, toGround } from "./island.ts";
import { add, createForm, disc, facingOut, facingUp, triangle } from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { ROCK_POOLS_AT } from "./layout.ts";
import { TAU } from "./maths.ts";
import {
  LIMPET,
  POOL_WATER,
  ROCK_WET,
  ROCK_WET_FACE,
  SEAWEED,
  SEAWEED_DARK,
  TERRACOTTA,
  vary,
} from "./palette.ts";
import { ledge } from "./props.ts";
import type { Site } from "./site.ts";

/**
 * The rock pools, low on the Cove's sand: a few flat rocks that the sea is
 * over for most of the day. When the tide goes out it leaves water in the
 * hollows of them, and what lives there is left out in the air.
 */

/**
 * Which way the rocks lie along the beach, as an angle on the map. They are
 * strung out across the slope and not down it, so they come out of the sea
 * near enough together.
 */
const ALONG = 0.37;

/** However the sand lies, no rock stands higher than this against the sea. */
const HIGHEST = -0.15;

/** How far down into the sand each rock goes, so none shows its underside. */
const SUNK = 0.5;

interface Lie {
  /** Where it lies from the middle of them: along the beach, and down it. */
  off: readonly [number, number];
  /** How far it reaches, and how far it stands out of the sand, in metres. */
  size: readonly [number, number];
  /** How far across the pool in the top of it is, where it holds one. */
  pool: number;
}

const LIES: readonly Lie[] = [
  { off: [0, 0], pool: 0.4, size: [0.9, 0.13] },
  { off: [-1.5, 0.25], pool: 0.2, size: [0.6, 0.1] },
  { off: [1.35, -0.2], pool: 0, size: [0.7, 0.15] },
  { off: [0.55, 1], pool: 0.18, size: [0.5, 0.12] },
  { off: [-0.7, -0.75], pool: 0, size: [0.42, 0.08] },
];

/** A rock as it lies: where it is, and how high its flat top comes. */
export interface Rock {
  at: Point;
  /** How high its top is, in metres against the sea at its middle height. */
  top: number;
  /** How far it stands out of the sand at its middle. */
  proud: number;
  radius: number;
  pool: number;
}

const rockFor = ({ off: [along, down], pool, size }: Lie): Rock => {
  const [radius, proud] = size;

  const at = {
    x:
      ROCK_POOLS_AT.x +
      (along * Math.cos(ALONG) - down * Math.sin(ALONG)) / METRES_PER_UNIT,
    y:
      ROCK_POOLS_AT.y +
      (along * Math.sin(ALONG) + down * Math.cos(ALONG)) / METRES_PER_UNIT,
  };

  const sand = heightAt(at);
  const top = Math.min(sand + proud, HIGHEST);

  return { at, pool, proud: top - sand, radius, top };
};

/** The rocks, with the biggest of them, which Bigfish looks at, first. */
export const ROCKS: readonly Rock[] = LIES.map((lie) => rockFor(lie));

/** Keeps the rolls for the pools apart from every other roll of the dice. */
const SALT = 9100;

const between = (low: number, high: number, chance: number): number =>
  low + (high - low) * chance;

/** A spot on a rock's top, some way round it and some share of the way out. */
const onTop = (
  [x, y, z]: Vec,
  reach: number,
  round: number,
  lift: number
): Vec => [x + Math.cos(round) * reach, y + lift, z + Math.sin(round) * reach];

const ARMS = 5;

/** A starfish, lying flat. */
const starfish = (into: Form, at: Vec, size: number, turn: number): void => {
  const part = createForm();

  for (let arm = 0; arm < ARMS; arm += 1) {
    const round = turn + (arm / ARMS) * TAU;
    const tip = onTop(at, size, round, 0);

    for (const side of [-1, 1]) {
      triangle(
        part,
        [at[0], at[1] + size * 0.14, at[2]],
        tip,
        onTop(at, size * 0.4, round + (side * TAU) / (ARMS * 2), 0),
        vary(TERRACOTTA, hashUnit(SALT + arm, side + 2), 0.08)
      );
    }
  }

  add(into, facingUp(part));
};

/** A limpet: a small shallow cone, stuck fast. */
const limpet = (into: Form, at: Vec, size: number, seed: number): void => {
  const part = createForm();
  const sides = 5;

  for (let side = 0; side < sides; side += 1) {
    triangle(
      part,
      [at[0], at[1] + size * 0.55, at[2]],
      onTop(at, size, (side / sides) * TAU, 0),
      onTop(at, size, ((side + 1) / sides) * TAU, 0),
      vary(LIMPET, hashUnit(seed, side), 0.1)
    );
  }

  add(into, facingOut(part));
};

/** Weed lying flat on the rock where the water left it: a few blades. */
const weed = (into: Form, at: Vec, reach: number, seed: number): void => {
  const part = createForm();
  const towards = hashUnit(seed, 1) * TAU;
  const blades = 4;

  for (let blade = 0; blade < blades; blade += 1) {
    const round = towards + (blade - (blades - 1) / 2) * 0.42;
    const long = reach * between(0.7, 1.1, hashUnit(seed, 10 + blade));
    const wide = 0.045;

    triangle(
      part,
      onTop(at, wide, round + TAU / 4, 0),
      onTop(at, wide, round - TAU / 4, 0),
      onTop(at, long, round + (hashUnit(seed, 20 + blade) - 0.5) * 0.3, 0),
      blade % 2 === 0 ? SEAWEED : SEAWEED_DARK
    );
  }

  add(into, facingUp(part));
};

/** How far above the rock what lies on it is drawn, to be seen clear of it. */
const LAID = 0.006;

/** The pool in the top of a rock, and the starfish in the biggest of them. */
const fill = (into: Form, middle: Vec, rock: Rock, seed: number): void => {
  if (rock.pool === 0) {
    return;
  }

  const round = hashUnit(seed, 2) * TAU;
  const pool = onTop(middle, rock.radius * 0.18, round, 0);

  disc(
    into,
    [pool[0], pool[1] + 0.002, pool[2]],
    [rock.pool, LAID],
    { side: ROCK_WET_FACE, top: POOL_WATER },
    7
  );

  if (rock === ROCKS[0]) {
    starfish(
      into,
      onTop(pool, rock.pool * 0.35, round + 2, LAID * 2),
      0.11,
      round
    );
  }
};

/** What has taken to the top of a rock, round the edge of any pool in it. */
const dress = (into: Form, middle: Vec, rock: Rock, seed: number): void => {
  const clear = Math.max(rock.pool + 0.08, rock.radius * 0.3);
  const edge = rock.radius * 0.72;

  for (let index = 0; index < 3; index += 1) {
    const round = hashUnit(seed, 30 + index) * TAU;

    limpet(
      into,
      onTop(middle, between(clear, edge, hashUnit(seed, 40 + index)), round, 0),
      between(0.03, 0.045, hashUnit(seed, 50 + index)),
      seed + index
    );
  }

  weed(
    into,
    onTop(middle, clear, hashUnit(seed, 60) * TAU, LAID),
    edge - clear + 0.12,
    seed + 7
  );
};

/** Lays the rocks on the sand, with their pools and what lives in them. */
export const layRockPools = (site: Site): void => {
  for (const [index, rock] of ROCKS.entries()) {
    // A rock the sand has all but covered is left out.
    if (rock.proud >= 0.03) {
      const { x, z } = toGround(rock.at);
      const seed = SALT + index * 17;
      const middle: Vec = [x, rock.top, z];

      ledge(
        site.solid,
        [x, rock.top - rock.proud, z],
        [rock.radius, rock.proud, SUNK],
        seed,
        { side: ROCK_WET_FACE, top: ROCK_WET }
      );
      fill(site.solid, middle, rock, seed);
      dress(site.solid, middle, rock, seed);
    }
  }
};
