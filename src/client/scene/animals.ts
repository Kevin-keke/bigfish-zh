import { Group, Mesh } from "three";
import type { Material } from "three";

import { isSleeper } from "../../world/animals.ts";
import { SETTLE_FROM, STIR_FROM } from "../../world/daylight.ts";
import type { PlaceId, Point } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import type { Ground } from "./ground.ts";
import { POOL_LEVEL } from "./ground.ts";
import { POOL, reachIn, toGround } from "./island.ts";
import {
  add,
  beam,
  blob,
  box,
  createForm,
  facingOut,
  levelRing,
  loft,
  toGeometry,
  triangle,
  uprightRing,
} from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { hauntWatchedFrom } from "./layout.ts";
import { TAU, mix, smoothstep, turnBetween } from "./maths.ts";
import type { Rgb } from "./palette.ts";
import {
  BEAK,
  BIRD_BACK,
  BIRD_BREAST,
  BIRD_LEG,
  EYE,
  FROG_BACKS,
  FROG_THROAT,
  RABBIT_COATS,
  SCUT,
  blend,
  shade,
  vary,
} from "./palette.ts";
import { ANIMALS, roam } from "./roaming.ts";
import type { Animal, Roamer, Whereabouts } from "./roaming.ts";
import type { Staged } from "./staging.ts";

/**
 * The rabbits, the frogs and the birds. The fish are drawn in a file of
 * their own, since they are never still. Each is a few lumps with broad
 * facets, built facing along x and standing on the ground at the origin,
 * like Bigfish. Where each one is comes from `roaming`; this is what it looks
 * like, and what it does with itself while it sits.
 */

/** How much bigger than life each kind is drawn, so that it reads from afar. */
const SIZES: Readonly<Record<Roamer, number>> = {
  birds: 1.5,
  frogs: 1.3,
  rabbits: 1.2,
};

type Ring = readonly [x: number, y: number, up: number, out: number];

const pickFrom = <T>(options: readonly T[], roll: number, otherwise: T): T =>
  options[Math.floor(roll * options.length)] ?? otherwise;

/** Whether a facet of a body, by which side it is, is on the underneath. */
const isUnder = (side: number, sides: number): boolean =>
  Math.sin(((side + 0.75) / sides) * TAU) < -0.25;

/** A body: a skin over rings that stand across the way it faces. */
const lump = (
  rings: readonly Ring[],
  sides: number,
  colour: (ring: number, side: number) => Rgb
): Form => {
  const form = createForm();
  loft(
    form,
    rings.map(([x, y, up, out], index) =>
      // Every other ring is turned half a side, to cut the skin in triangles.
      uprightRing([x, y, 0], up, out, {
        sides,
        turn: index % 2 === 0 ? 0 : 0.5,
      })
    ),
    {
      end: colour(rings.length - 1, 0),
      side: colour,
      start: colour(0, 0),
    }
  );

  return facingOut(form);
};

/** A flat piece that is seen from both of its sides. */
const leaf = (into: Form, a: Vec, b: Vec, c: Vec, colour: Rgb): void => {
  triangle(into, a, b, c, colour);
  triangle(into, a, c, b, shade(colour, 0.88));
};

/** A dark bead of an eye on each side of a head. */
const eyes = (into: Form, [x, y, z]: Vec, radius: number): void => {
  for (const side of [-1, 1]) {
    blob(into, [x, y, z * side], {
      colour: () => EYE,
      radius: [radius, radius, radius],
      roughness: 0,
      seed: 1,
    });
  }
};

/** One animal as it is drawn: the parts of it that move. */
interface Body {
  /** Moves and turns the whole animal. */
  root: Group;
  /** Everything that leans and bobs together. */
  frame: Group;
  head: Group | null;
  /** The two wings, left then right, on what has them. */
  wings: readonly Group[];
  /** The part of a frog that swells as it croaks. */
  throat: Mesh | null;
}

const RABBIT_BODY: readonly Ring[] = [
  [-0.19, 0.11, 0.05, 0.05],
  [-0.13, 0.13, 0.115, 0.11],
  [-0.03, 0.135, 0.125, 0.115],
  [0.08, 0.125, 0.1, 0.095],
  [0.15, 0.13, 0.06, 0.06],
];

const RABBIT_HEAD: readonly Ring[] = [
  [-0.05, 0, 0.06, 0.06],
  [0.02, 0.012, 0.075, 0.07],
  [0.085, 0, 0.058, 0.052],
  [0.125, -0.012, 0.03, 0.032],
];

const RABBIT_NECK: Vec = [0.15, 0.2, 0];

const rabbitBody = (coat: Rgb, seed: number): Form => {
  const pale = blend(coat, SCUT, 0.4);

  const form = lump(RABBIT_BODY, 6, (ring, side) =>
    vary(isUnder(side, 6) ? pale : coat, hashUnit(seed + ring, side), 0.04)
  );

  blob(form, [-0.2, 0.14, 0], {
    colour: () => SCUT,
    radius: [0.042, 0.042, 0.042],
    seed,
  });

  for (const side of [-1, 1]) {
    box(form, [-0.07, 0, side * 0.085], [0.13, 0.035, 0.05], pale);
    box(form, [0.1, 0, side * 0.045], [0.05, 0.03, 0.035], pale);
  }

  return form;
};

const rabbitHead = (coat: Rgb, seed: number): Form => {
  const form = lump(RABBIT_HEAD, 6, (ring, side) =>
    vary(coat, hashUnit(seed + ring + 40, side), 0.04)
  );

  const inner = shade(coat, 0.82);

  for (const side of [-1, 1]) {
    const ear = createForm();
    loft(
      ear,
      [
        levelRing([-0.02, 0.055, side * 0.032], 0.022, 0.014, { sides: 4 }),
        levelRing([-0.036, 0.14, side * 0.037], 0.027, 0.015, { sides: 4 }),
        levelRing([-0.052, 0.215, side * 0.04], 0.012, 0.008, { sides: 4 }),
      ],
      { end: inner, side: (ring) => (ring === 0 ? coat : inner) }
    );
    add(form, facingOut(ear));
  }

  eyes(form, [0.045, 0.03, 0.06], 0.015);
  blob(form, [0.128, -0.008, 0], {
    colour: () => shade(coat, 0.6),
    radius: [0.012, 0.011, 0.014],
    roughness: 0,
    seed,
  });

  return form;
};

const FROG_BODY: readonly Ring[] = [
  [-0.11, 0.045, 0.03, 0.045],
  [-0.06, 0.06, 0.06, 0.085],
  [0.02, 0.07, 0.07, 0.092],
  [0.085, 0.072, 0.06, 0.078],
  [0.13, 0.062, 0.035, 0.05],
];

const FROG_THROAT_AT: Vec = [0.1, 0.034, 0];

const frogBody = (back: Rgb, seed: number): Form => {
  const form = lump(FROG_BODY, 6, (ring, side) =>
    vary(
      isUnder(side, 6) ? FROG_THROAT : back,
      hashUnit(seed + ring, side),
      0.06
    )
  );

  const leg = shade(back, 0.9);

  for (const side of [-1, 1]) {
    // An eye stands up out of the head, with the bead on the outside of it.
    blob(form, [0.075, 0.132, side * 0.045], {
      colour: () => back,
      radius: [0.03, 0.028, 0.028],
      roughness: 0,
      seed,
    });
    blob(form, [0.086, 0.138, side * 0.064], {
      colour: () => EYE,
      radius: [0.014, 0.016, 0.012],
      roughness: 0,
      seed,
    });
    // A hind leg, folded: out to the knee, back in to the foot.
    beam(
      form,
      [-0.05, 0.05, side * 0.07],
      [-0.1, 0.06, side * 0.13],
      0.05,
      leg
    );
    beam(
      form,
      [-0.1, 0.06, side * 0.13],
      [-0.02, 0.016, side * 0.12],
      0.036,
      leg
    );
    box(form, [0.005, 0, side * 0.125], [0.075, 0.016, 0.045], leg);
    beam(form, [0.07, 0.05, side * 0.06], [0.09, 0, side * 0.085], 0.03, leg);
  }

  return form;
};

const frogThroat = (seed: number): Form => {
  const form = createForm();
  blob(form, [0, 0, 0], {
    colour: (roll) => vary(FROG_THROAT, roll, 0.03),
    radius: [0.045, 0.03, 0.05],
    roughness: 0.04,
    seed,
  });

  return form;
};

const BIRD_BODY: readonly Ring[] = [
  [-0.075, 0.105, 0.028, 0.03],
  [-0.03, 0.11, 0.06, 0.055],
  [0.025, 0.115, 0.066, 0.06],
  [0.065, 0.125, 0.048, 0.045],
];

const BIRD_NECK: Vec = [0.07, 0.175, 0];

/** Where a wing is hinged, on the bird's right. */
const SHOULDER: Vec = [0.03, 0.142, 0.05];

/** The colours of a bird: its back, and its breast. */
interface Plumage {
  back: Rgb;
  breast: Rgb;
}

const PLUMAGE: Plumage = { back: BIRD_BACK, breast: BIRD_BREAST };

const birdBody = ({ back, breast }: Plumage, seed: number): Form => {
  const form = lump(BIRD_BODY, 6, (ring, side) =>
    vary(isUnder(side, 6) ? breast : back, hashUnit(seed + ring, side), 0.05)
  );

  leaf(
    form,
    [-0.065, 0.122, 0.024],
    [-0.065, 0.122, -0.024],
    [-0.175, 0.14, 0],
    shade(back, 0.85)
  );

  for (const side of [-1, 1]) {
    beam(
      form,
      [0, 0.06, side * 0.022],
      [0.005, 0, side * 0.022],
      0.012,
      BIRD_LEG
    );
    box(form, [0.014, 0, side * 0.022], [0.04, 0.008, 0.024], BIRD_LEG);
  }

  return form;
};

const birdHead = ({ back }: Plumage, seed: number): Form => {
  const form = createForm();
  blob(form, [0, 0, 0], {
    colour: (roll) => vary(back, roll, 0.04),
    radius: [0.046, 0.044, 0.043],
    roughness: 0.03,
    seed,
  });
  const tip: Vec = [0.084, -0.006, 0];

  const corners: readonly Vec[] = [
    [0.036, 0.01, 0],
    [0.036, -0.014, 0.013],
    [0.036, -0.014, -0.013],
  ];

  for (const [index, corner] of corners.entries()) {
    const next = corners[(index + 1) % corners.length];

    if (next) {
      leaf(form, corner, next, tip, BEAK);
    }
  }

  eyes(form, [0.02, 0.01, 0.037], 0.011);

  return form;
};

/** A wing, hinged at the origin and reaching out along z. */
const birdWing = ({ back }: Plumage, side: number): Form => {
  const form = createForm();
  const feather = shade(back, 0.8);
  const front: Vec = [0.045, 0, 0];
  const rear: Vec = [-0.05, 0, 0];
  const tip: Vec = [-0.04, 0, side * 0.15];
  const elbow: Vec = [0.02, 0, side * 0.1];
  leaf(form, front, rear, tip, feather);
  leaf(form, front, tip, elbow, shade(feather, 0.92));

  return form;
};

const part = (form: Form, material: Material): Mesh => {
  const mesh = new Mesh(toGeometry(form), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
};

const build = (animal: Animal, material: Material): Body => {
  const root = new Group();
  root.scale.setScalar(SIZES[animal.kind] * animal.size);
  const frame = new Group();
  root.add(frame);
  const roll = hashUnit(animal.seed, 21);

  if (animal.kind === "rabbits") {
    const coat = pickFrom(RABBIT_COATS, roll, SCUT);
    const head = new Group();
    head.position.set(...RABBIT_NECK);
    head.rotation.order = "YZX";
    head.add(part(rabbitHead(coat, animal.seed), material));
    frame.add(part(rabbitBody(coat, animal.seed), material), head);

    return { frame, head, root, throat: null, wings: [] };
  }

  if (animal.kind === "frogs") {
    const throat = part(frogThroat(animal.seed), material);
    throat.position.set(...FROG_THROAT_AT);
    frame.add(
      part(frogBody(pickFrom(FROG_BACKS, roll, SCUT), animal.seed), material),
      throat
    );

    return { frame, head: null, root, throat, wings: [] };
  }

  const head = new Group();
  head.position.set(...BIRD_NECK);
  head.rotation.order = "YZX";
  head.add(part(birdHead(PLUMAGE, animal.seed), material));

  const wings = [-1, 1].map((side) => {
    const wing = new Group();
    wing.position.set(SHOULDER[0], SHOULDER[1], SHOULDER[2] * side);
    wing.add(part(birdWing(PLUMAGE, side), material));

    return wing;
  });

  frame.add(part(birdBody(PLUMAGE, animal.seed), material), head, ...wings);

  return { frame, head, root, throat: null, wings };
};

/** Everything about one animal at one moment. */
interface Moment {
  where: Whereabouts;
  seconds: number;
  /** How far it has gone to ground for the night, from 0 to 1. */
  settled: number;
  /** How dark it is, from 0 to 1. */
  dark: number;
  /** Which of the things it does sitting it has picked for this sit. */
  choice: number;
  /** How far into doing it it is: 0 while it moves, and as it starts or stops. */
  doing: number;
}

/** How long an animal takes to start on something, and to leave off it. */
const EASE_SECONDS = 0.45;

const doingOf = (where: Whereabouts): number =>
  where.sat <= 0
    ? 0
    : smoothstep(where.sat / EASE_SECONDS) *
      smoothstep(where.left / EASE_SECONDS);

/** How far nose-up something leaps off, and nose-down it lands. */
const leanOf = (where: Whereabouts, most: number): number =>
  where.hop > 0 ? most * Math.cos(where.hop * Math.PI) : 0;

/** A rabbit nibbles, or sits up on its haunches and looks about, or sits. */
const NIBBLES_BELOW = 0.45;
const SITS_UP_BELOW = 0.75;

const poseRabbit = (body: Body, animal: Animal, moment: Moment): void => {
  const { choice, doing, seconds, settled, where } = moment;
  const awake = doing * (1 - settled);
  const nibbling = choice < NIBBLES_BELOW ? awake : 0;
  const upright = choice >= NIBBLES_BELOW && choice < SITS_UP_BELOW ? awake : 0;
  body.frame.rotation.z = leanOf(where, 0.32) + upright * 0.8 - nibbling * 0.06;
  // Sitting up, it turns about its haunches, not about its middle.
  body.frame.position.y = upright * 0.085 - settled * 0.012;
  const chew = 0.07 * Math.sin(seconds * 15 + animal.seed);
  body.head?.rotation.set(
    0,
    upright * 0.55 * Math.sin(seconds * 0.8 + animal.seed),
    -upright * 0.62 - nibbling * (0.5 + chew) - settled * 0.3
  );
};

/** A frog croaks, more of them after dark, or it just sits. */
const CROAKS_BELOW = 0.45;
const CROAKS_MORE = 0.4;

const poseFrog = (body: Body, animal: Animal, moment: Moment): void => {
  const { choice, dark, doing, seconds, where } = moment;
  body.frame.rotation.z = leanOf(where, 0.5);
  const croaking = choice < CROAKS_BELOW + dark * CROAKS_MORE ? doing : 0;

  const swell =
    croaking * Math.max(0, Math.sin(seconds * TAU * 1.3 + animal.seed)) ** 2;

  const breath = 0.06 * Math.sin(seconds * 3.1 + animal.seed);
  body.throat?.scale.setScalar(1 + breath + swell * 0.85);
};

/** A bird pecks at the ground, or looks sharply about, or shakes out. */
const PECKS_BELOW = 0.5;
const LOOKS_BELOW = 0.82;

/** How far back a folded wing is turned, and how far its edge hangs down. */
const FOLDED = 1.4;
const HUNG = 0.85;
const BEATS_PER_SECOND = 7;

const poseBird = (body: Body, animal: Animal, moment: Moment): void => {
  const { choice, doing, seconds, settled, where } = moment;
  const awake = doing * (1 - settled);
  const pecking = choice < PECKS_BELOW ? awake : 0;
  const looking = choice >= PECKS_BELOW && choice < LOOKS_BELOW ? awake : 0;
  const shaking = choice >= LOOKS_BELOW ? awake : 0;

  const dip =
    pecking * Math.max(0, Math.sin(seconds * TAU * 2.1 + animal.seed)) ** 3;

  body.frame.rotation.z = (where.flying ? 0.22 : 0) - dip * 0.85;
  body.frame.position.y = -settled * 0.03;
  // It looks one way, then the other, all at once, as birds do.
  const glance = Math.round(Math.sin(seconds * 1.1 + animal.seed) * 1.4);
  body.head?.rotation.set(0, looking * glance * 0.6, -settled * 0.5);

  const beat = Math.sin(seconds * TAU * BEATS_PER_SECOND + animal.seed);
  const shake = shaking * Math.max(0, Math.sin(seconds * 2.3 + animal.seed));
  const open = where.flying ? 1 : shake * 0.55;

  for (const [index, wing] of body.wings.entries()) {
    const side = index === 0 ? -1 : 1;
    wing.rotation.y = mix(-FOLDED * side, 0, open);
    wing.rotation.x = mix(HUNG * side, -side * (0.15 + beat * 0.85), open);
  }
};

const POSES: Readonly<
  Record<Roamer, (body: Body, animal: Animal, moment: Moment) => void>
> = {
  birds: poseBird,
  frogs: poseFrog,
  rabbits: poseRabbit,
};

/**
 * How long the animals that sleep take to settle for the night, and to get
 * up again, in hours. The world says when each begins, since a look round
 * tells Bigfish's mind of it at the same hours.
 */
const SETTLING = 0.75;
const NOON = 12;

/** How far the animals that sleep have settled for the night, at an hour. */
export const settledAt = (hour: number): number =>
  hour >= NOON
    ? smoothstep((hour - SETTLE_FROM) / SETTLING)
    : 1 - smoothstep((hour - STIR_FROM) / SETTLING);

/** How much of the time an animal being watched looks back at Bigfish. */
const LOOKS_BACK = 0.6;

/** The place whose animals Bigfish is sat watching, if Bigfish is. */
const watchedBy = (pikku: Staged): PlaceId | null =>
  pikku.kind === "watching" && pikku.stance !== "walking"
    ? (hauntWatchedFrom(pikku.at)?.place ?? null)
    : null;

export interface Roaming {
  /** The hour on Bigfish's clock. */
  hour: number;
  /** How dark it is, from 0 to 1. */
  dark: number;
  pikku: Staged;
  seconds: number;
}

export interface Animals {
  group: Group;
  /** Moves every animal on. */
  update: (roaming: Roaming) => void;
}

export const createAnimals = (ground: Ground, material: Material): Animals => {
  const group = new Group();

  const bodies = ANIMALS.map((animal) => {
    const body = build(animal, material);
    group.add(body.root);

    return body;
  });

  /** How high an animal sits at a spot: on the ground, or on the pool. */
  const levelAt = (at: Point): number => {
    const spot = toGround(at);
    const floor = ground.heightAt(spot.x, spot.z);

    return reachIn(POOL, at) < 1 ? Math.max(floor, POOL_LEVEL - 0.03) : floor;
  };

  const update = ({ dark, hour, pikku, seconds }: Roaming): void => {
    const night = settledAt(hour);
    const watched = watchedBy(pikku);
    // Frogs are up all night.
    const settledFor = (kind: Roamer): number => (isSleeper(kind) ? night : 0);
    const everywhere = roam(seconds, settledFor);

    for (const [index, animal] of ANIMALS.entries()) {
      const body = bodies[index];
      const where = everywhere[index];

      if (body && where) {
        const settled = settledFor(animal.kind);
        const choice = hashUnit(animal.seed * 17 + 3, where.sit);
        const doing = doingOf(where);
        const spot = toGround(where.at);
        body.root.position.set(spot.x, levelAt(where.at) + where.lift, spot.z);

        // An animal that is being watched looks back, some of the time.
        const minds =
          watched === animal.place &&
          hashUnit(animal.seed * 17 + 4, where.sit) < LOOKS_BACK
            ? doing * (1 - settled)
            : 0;

        const towards = Math.atan2(
          pikku.at.y - where.at.y,
          pikku.at.x - where.at.x
        );

        // The scene turns the other way round the upright from the map.
        body.root.rotation.y = -(
          where.heading +
          turnBetween(where.heading, towards) * minds
        );
        POSES[animal.kind](body, animal, {
          choice,
          dark,
          doing,
          seconds,
          settled,
          where,
        });
      }
    }
  };

  update({
    dark: 0,
    hour: NOON,
    pikku: { at: { x: 0, y: 0 }, heading: 0, kind: "idle", stance: "standing" },
    seconds: 0,
  });

  return { group, update };
};
