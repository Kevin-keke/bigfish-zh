import { describe, expect, it } from "bun:test";

import { Mesh, MeshLambertMaterial, Vector3 } from "three";
import type { BufferGeometry, Object3D } from "three";

import { createAnimals, settledAt } from "../../../src/client/scene/animals.ts";
import type { Animals, Roaming } from "../../../src/client/scene/animals.ts";
import { createGround } from "../../../src/client/scene/ground.ts";
import { toGround, toMap } from "../../../src/client/scene/island.ts";
import type { Vec } from "../../../src/client/scene/kit.ts";
import { HAUNTS } from "../../../src/client/scene/layout.ts";
import { mix, turnBetween } from "../../../src/client/scene/maths.ts";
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
  shade,
} from "../../../src/client/scene/palette.ts";
import type { Rgb } from "../../../src/client/scene/palette.ts";
import { ANIMALS, roam } from "../../../src/client/scene/roaming.ts";
import type {
  Animal,
  Roamer,
  Whereabouts,
} from "../../../src/client/scene/roaming.ts";
import type { Staged } from "../../../src/client/scene/staging.ts";
import { PLACES } from "../../../src/world/map.ts";
import type { PlaceId } from "../../../src/world/map.ts";

const ground = createGround();
const material = new MeshLambertMaterial();

/** Bigfish off at the far corner of the map, doing nothing in particular. */
const AWAY: Staged = {
  at: { x: 0, y: 0 },
  heading: 0,
  kind: "idle",
  stance: "standing",
};

/** Everything the animals are told but the time. */
type Setting = Omit<Roaming, "seconds">;

const DAY: Setting = { dark: 0, hour: 12, pikku: AWAY };
const DUSK: Setting = { dark: 0.5, hour: 20.4, pikku: AWAY };
const NIGHT: Setting = { dark: 1, hour: 23, pikku: AWAY };
const BEFORE_DAWN: Setting = { dark: 1, hour: 3, pikku: AWAY };
const MORNING: Setting = { dark: 0, hour: 7, pikku: AWAY };

/** Bigfish sat where a place's animals are watched from, watching them. */
const watchingAt = (place: PlaceId): Staged => ({
  at: HAUNTS[place]?.from ?? PLACES[place],
  heading: 0,
  kind: "watching",
  stance: "sat",
});

/** One animal as it is drawn: the parts of it that a test looks at. */
interface Drawn {
  animal: Animal;
  /** Which of `ANIMALS` it is. */
  index: number;
  /** What is moved about the island and turned. */
  root: Object3D;
  /** What leans and bobs, with everything else hung on it. */
  frame: Object3D;
  body: Object3D;
  /** What is hung on the front of it: a head, or on a frog its throat. */
  front: Object3D;
  /** The wings of a bird, left then right. */
  wings: readonly Object3D[];
}

const drawn = (animals: Animals): Drawn[] =>
  ANIMALS.flatMap((animal, index) => {
    const root = animals.group.children[index];
    const [frame] = root?.children ?? [];
    const [body, front, ...wings] = frame?.children ?? [];

    return root && frame && body && front
      ? [{ animal, body, frame, front, index, root, wings }]
      : [];
  });

/** The animals as they are first made, before anything is asked of them. */
const MADE = drawn(createAnimals(ground, material));
const RABBITS = MADE.filter(({ animal }) => animal.kind === "rabbits");
const FROGS = MADE.filter(({ animal }) => animal.kind === "frogs");
const BIRDS = MADE.filter(({ animal }) => animal.kind === "birds");

/** The seeds of some animals, which is a short way to say which they are. */
const seedsOf = (some: readonly Drawn[]): number[] =>
  some.map(({ animal }) => animal.seed);

/** What a part is made of, in the order its pieces are hung. */
const madeOf = (part: Object3D): string =>
  part.children.map((child) => child.type).join(" ");

/** A number to three places, which is as fine as any pose is set. */
const PLACES_KEPT = 1000;

const rounded = (value: number): number =>
  Math.round(value * PLACES_KEPT) / PLACES_KEPT;

/** An animal is built facing along x, standing up in y, with its sides in z. */
const ALONG = 0;
const UP = 1;
const ACROSS = 2;

/** One flat triangle of a part, in the part's own space. */
interface Facet {
  colour: Rgb;
  corners: readonly Vec[];
  /** How high its middle is. */
  height: number;
}

const CORNERS = [0, 1, 2] as const;

const facetsOf = (part: Object3D): Facet[] => {
  const facets: Facet[] = [];

  part.traverse((child) => {
    if (child instanceof Mesh) {
      const geometry: BufferGeometry = child.geometry;
      const at = geometry.getAttribute("position");
      const colours = geometry.getAttribute("color");

      for (let first = 0; first < at.count; first += CORNERS.length) {
        const corners = CORNERS.map((step): Vec => [
          at.getX(first + step),
          at.getY(first + step),
          at.getZ(first + step),
        ]);

        facets.push({
          colour: [
            colours.getX(first),
            colours.getY(first),
            colours.getZ(first),
          ],
          corners,
          height:
            corners.reduce((sum, corner) => sum + corner[UP], 0) /
            corners.length,
        });
      }
    }
  });

  return facets;
};

/** A colour is kept to fewer places once it is drawn than it was mixed to. */
const AS_DRAWN = 1e-6;

const isColour = (colour: Rgb, of: Rgb): boolean =>
  colour.every(
    (channel, index) => Math.abs(channel - (of[index] ?? 0)) < AS_DRAWN
  );

/** No facet is made lighter or darker than its colour by more than this. */
const VARIED = 0.07;

/** Whether a colour is another one made only a little lighter or darker. */
const isShadeOf = (colour: Rgb, of: Rgb): boolean => {
  const by = colour[0] / of[0];

  return Math.abs(by - 1) < VARIED && isColour(colour, shade(of, by));
};

const cornersOf = (facets: readonly Facet[]): Vec[] =>
  facets.flatMap((facet) => facet.corners);

/** Every corner of a part. */
const allOf = (part: Object3D): Vec[] => cornersOf(facetsOf(part));

/** The corners of the facets of a part that are just one colour. */
const coloured = (part: Object3D, colour: Rgb): Vec[] =>
  cornersOf(facetsOf(part).filter((facet) => isColour(facet.colour, colour)));

/** The facets of a part that are in the shades of any of some colours. */
const inShadesOf = (part: Object3D, colours: readonly Rgb[]): Facet[] =>
  facetsOf(part).filter((facet) =>
    colours.some((colour) => isShadeOf(facet.colour, colour))
  );

/** The facets of a part that are in the shades of none of some colours. */
const otherThan = (part: Object3D, colours: readonly Rgb[]): Facet[] =>
  facetsOf(part).filter(
    (facet) => !colours.some((colour) => isShadeOf(facet.colour, colour))
  );

/** How high some facets are, on the whole. */
const heightOf = (facets: readonly Facet[]): number =>
  facets.reduce((sum, facet) => sum + facet.height, 0) / facets.length;

/** The least and the most of some corners, one way. */
const span = (
  corners: readonly Vec[],
  way: number
): readonly [least: number, most: number] => {
  const each = corners.map((corner) => corner[way] ?? 0);

  return [Math.min(...each), Math.max(...each)];
};

/** How many corners are on the left of the middle, and how many on the right. */
const onEachSide = (
  corners: readonly Vec[]
): readonly [left: number, right: number] => [
  corners.filter((corner) => corner[ACROSS] < 0).length,
  corners.filter((corner) => corner[ACROSS] > 0).length,
];

/** How far out to the side some corners are, on the whole. */
const outOf = (corners: readonly Vec[]): number =>
  corners.reduce((sum, corner) => sum + Math.abs(corner[ACROSS]), 0) /
  corners.length;

/**
 * How many flat pieces some facets are the faces of. A piece that is seen
 * from both of its sides has two faces, on the same three corners.
 */
const leavesIn = (facets: readonly Facet[]): number =>
  new Set(
    facets.map(({ corners }) =>
      corners
        .map((corner) => corner.map(rounded).join(","))
        .toSorted()
        .join(" ")
    )
  ).size;

/** Which of some colours a part has on it somewhere, unmixed. */
const wornBy = (part: Object3D, colours: readonly Rgb[]): Rgb[] =>
  colours.filter((colour) => coloured(part, colour).length > 0);

/** How many times life size a kind is drawn, for each size of it there is. */
const timesLife = (kind: Roamer): number[] => [
  ...new Set(
    MADE.filter(({ animal }) => animal.kind === kind).flatMap(
      ({ animal, root }) =>
        root.scale.toArray().map((scale) => rounded(scale / animal.size))
    )
  ),
];

const ascending = (one: number, other: number): number => one - other;

/** How long one frame lasts, in seconds. */
const FRAME = 1 / 30;

/** How long an animal takes to start on a thing or to leave off it, at most. */
const EASED = 0.5;

/** Whether an animal has sat down and is wholly at whatever it does sitting. */
const isAtIt = (where: Whereabouts): boolean =>
  where.sat > EASED && where.left > EASED;

/** How long an animal takes to turn to face the way it is about to go, at most. */
const TURNED = 0.3;

/**
 * Has the animals go about for a while, a frame at a time, and shows each
 * one as it is drawn beside where the roaming says it is.
 */
const watch = (
  setting: Setting,
  seconds: number,
  see: (one: Drawn, where: Whereabouts) => void
): void => {
  const animals = createAnimals(ground, material);
  const all = drawn(animals);
  const settled = settledAt(setting.hour);
  // The frogs are up all night.
  const settledFor = (kind: Roamer): number => (kind === "frogs" ? 0 : settled);

  for (let at = 0; at < seconds; at += FRAME) {
    animals.update({ ...setting, seconds: at });
    const everywhere = roam(at, settledFor);

    for (const one of all) {
      const where = everywhere[one.index];

      if (where) {
        see(one, where);
      }
    }
  }
};

/** How far off the ground under it an animal is. */
const liftOf = ({ root }: Drawn): number =>
  root.position.y - ground.heightAt(root.position.x, root.position.z);

/** How a rabbit or a bird holds itself: its lean, its height and its head. */
const poseOf = ({ frame, front }: Drawn): string =>
  [frame.rotation.z, frame.position.y, front.rotation.y, front.rotation.z]
    .map(rounded)
    .join(" ");

/** How a bird holds its wings: each one's turn back, then how it hangs. */
const wingsOf = ({ wings }: Drawn): string =>
  wings
    .flatMap((wing) => [rounded(wing.rotation.y), rounded(wing.rotation.x)])
    .join(" ");

/** A wing folded back along each side, its edge hanging down. */
const FOLDED = "1.4 -0.85 -1.4 0.85";

/** How big a throat gets with breathing alone, and a little over. */
const BREATH = 1.07;

/** Each sit a frog swells its throat out in, over two minutes. */
const croakedIn = (setting: Setting): Set<string> => {
  const sits = new Set<string>();

  watch(setting, 120, ({ animal, front: throat, index }, where) => {
    if (animal.kind === "frogs" && throat.scale.x > BREATH) {
      sits.add(`${index} in sit ${where.sit}`);
    }
  });

  return sits;
};

/**
 * What a bird that has sat down is seen to be doing, if anything: dipped
 * forward, with its head turned, or with a wing not folded right back.
 */
const doingsOf = ({ frame, front: head, wings: [left] }: Drawn): string[] => {
  const doings: string[] = [];

  if (frame.rotation.z < -0.1) {
    doings.push("pecking");
  }

  if (Math.abs(head.rotation.y) > 0.1) {
    doings.push("looking");
  }

  if (left && left.rotation.y < 1.39) {
    doings.push("shaking");
  }

  return doings;
};

/** Each angle the animals that sleep are seen to hold their heads down at. */
interface Tucked {
  birds: number[];
  rabbits: number[];
}

/**
 * How far down the rabbits and the birds hold their heads between one sit
 * and the next, when they are at nothing else.
 */
const tuckedIn = (setting: Setting): Tucked => {
  const birds = new Set<number>();
  const rabbits = new Set<number>();

  watch(setting, 30, ({ animal, front: head }, where) => {
    if (animal.kind === "birds" && where.sat === 0) {
      birds.add(rounded(head.rotation.z));
    }

    if (animal.kind === "rabbits" && where.sat === 0) {
      rabbits.add(rounded(head.rotation.z));
    }
  });

  return { birds: [...birds], rabbits: [...rabbits] };
};

/** How far round from the way it was facing an animal has been turned. */
const turnedFrom = ({ root }: Drawn, where: Whereabouts): number =>
  Math.abs(turnBetween(where.heading, -root.rotation.y));

/** How far round from facing Bigfish an animal is. */
const turnedFromBigfish = ({ root }: Drawn, pikku: Staged): number => {
  const at = toMap(root.position.x, root.position.z);
  const towards = Math.atan2(pikku.at.y - at.y, pikku.at.x - at.x);

  return Math.abs(turnBetween(towards, -root.rotation.y));
};

/** The furthest any animal turns from its own way in half a minute. */
const mostTurned = (setting: Setting): number => {
  let most = 0;

  watch(setting, 30, (one, where) => {
    most = Math.max(most, turnedFrom(one, where));
  });

  return most;
};

/** As near as two angles or two heights come that are meant to be the same. */
const SAME = 1e-9;

describe("the rabbits, the frogs and the birds", () => {
  it("are each drawn once, bigger than life so that they read from afar", () => {
    expect(MADE).toHaveLength(ANIMALS.length);
    expect(timesLife("birds")).toStrictEqual([1.5]);
    expect(timesLife("frogs")).toStrictEqual([1.3]);
    expect(timesLife("rabbits")).toStrictEqual([1.2]);
  });

  it("are all of the one material, and cast shadows and take them", () => {
    const { group } = createAnimals(ground, material);
    const meshes: Mesh[] = [];

    group.traverse((child) => {
      if (child instanceof Mesh) {
        meshes.push(child);
      }
    });

    expect(meshes.length).toBeGreaterThan(ANIMALS.length);
    expect(meshes.every((mesh) => mesh.material === material)).toBeTruthy();
    expect(
      meshes.every((mesh) => mesh.castShadow && mesh.receiveShadow)
    ).toBeTruthy();
  });

  it("have a dark bead of an eye on each side of the head", () => {
    const blind = MADE.filter(({ body, front }) => {
      const [left, right] = onEachSide([
        ...coloured(body, EYE),
        ...coloured(front, EYE),
      ]);

      return left === 0 || left !== right;
    });

    expect(seedsOf(blind)).toStrictEqual([]);
  });

  it("are out at their haunts from the first, and not left in a heap", () => {
    const astray = MADE.filter(({ animal, root }) => {
      const haunt = HAUNTS[animal.place];
      const at = toMap(root.position.x, root.position.z);

      // Making room for another can push one a little way over the edge.
      return (
        !haunt ||
        Math.hypot(at.x - haunt.at.x, at.y - haunt.at.y) > haunt.reach + 1.5
      );
    });

    expect(seedsOf(astray)).toStrictEqual([]);
  });

  it("are where the roaming has them, turned the way it has them facing", () => {
    let adrift = 0;
    let askew = 0;

    watch(DAY, 60, ({ root }, where) => {
      const spot = toGround(where.at);

      adrift = Math.max(
        adrift,
        Math.hypot(root.position.x - spot.x, root.position.z - spot.z)
      );
      // The scene turns the other way round the upright from the map.
      askew = Math.max(askew, Math.abs(root.rotation.y + where.heading));
    });

    expect(adrift).toBe(0);
    expect(askew).toBe(0);
  });

  it("sit on the ground between moves, and leave it to hop or to fly", () => {
    let offTheGround = 0;
    const highest = new Map<number, number>();

    watch(DAY, 60, (one, where) => {
      const lift = liftOf(one);

      if (where.sat > 0) {
        offTheGround = Math.max(offTheGround, Math.abs(lift));
      }

      highest.set(one.index, Math.max(highest.get(one.index) ?? 0, lift));
    });

    expect(offTheGround).toBeLessThan(SAME);
    expect(highest.size).toBe(ANIMALS.length);
    expect(Math.min(...highest.values())).toBeGreaterThan(0.05);
  });

  it("face the way they are going", () => {
    const before = new Map<number, Vector3>();
    let steps = 0;
    let least = 1;

    watch(DAY, 60, ({ animal, index, root }, where) => {
      const was = before.get(index);
      const step = root.position.clone().sub(was ?? root.position);
      step.y = 0;
      const turned = animal.every - where.left > TURNED;

      // Once it has turned to go, each step it takes is straight ahead of it.
      if (where.sat === 0 && turned && step.length() > 1e-4) {
        const ahead = new Vector3(1, 0, 0).applyEuler(root.rotation);
        steps += 1;
        least = Math.min(least, ahead.dot(step.normalize()));
      }

      before.set(index, root.position.clone());
    });

    expect(steps).toBeGreaterThan(ANIMALS.length);
    expect(least).toBeGreaterThan(0.999);
  });

  it("ease into what they do once sat, and are out of it again by the time they move", () => {
    let inTheMiddle = 0;
    let atTheEnds = 0;

    watch(DAY, 120, ({ frame }, where) => {
      const lean = Math.abs(frame.rotation.z);

      if (isAtIt(where)) {
        inTheMiddle = Math.max(inTheMiddle, lean);
      }

      if (where.sat > 0 && Math.min(where.sat, where.left) < FRAME) {
        atTheEnds = Math.max(atTheEnds, lean);
      }
    });

    expect(inTheMiddle).toBeGreaterThan(0.8);
    expect(atTheEnds).toBeLessThan(0.05);
  });
});

describe("a rabbit", () => {
  it("is a body with a head on it, and a white tail at the other end", () => {
    const wrong = RABBITS.filter(({ body, front: head }) => {
      const [rear, fore] = span(coloured(body, SCUT), ALONG);

      return !(
        rear === span(allOf(body), ALONG)[0] &&
        fore < 0 &&
        head.position.x > 0 &&
        head.position.y > 0
      );
    });

    expect(RABBITS.map(({ frame }) => madeOf(frame))).toStrictEqual(
      RABBITS.map(() => "Mesh Group")
    );
    expect(RABBITS.map(({ front: head }) => madeOf(head))).toStrictEqual(
      RABBITS.map(() => "Mesh")
    );
    expect(seedsOf(wrong)).toStrictEqual([]);
  });

  it("has two long ears that stand up above its head, one on each side", () => {
    const earless = RABBITS.filter(({ front: head }) => {
      const corners = allOf(head);
      const [low, high] = span(corners, UP);
      const [rear, fore] = span(corners, ALONG);
      const tipsFrom = mix(low, high, 0.75);
      const tips = corners.filter((corner) => corner[UP] > tipsFrom);
      const [left, right] = onEachSide(tips);

      // Nothing as high as the tips of its ears is on the middle of its head,
      // and with them its head is taller than it is long.
      return !(
        left > 0 &&
        left === right &&
        left + right === tips.length &&
        high - low > fore - rear
      );
    });

    expect(seedsOf(earless)).toStrictEqual([]);
  });

  it("has a dark nose at the very front of its face", () => {
    const noseless = RABBITS.filter(({ front: head }) => {
      const [coat = SCUT] = wornBy(head, RABBIT_COATS);

      const dark = facetsOf(head).filter(
        ({ colour }) => !isColour(colour, EYE) && colour[0] < coat[0] * 0.7
      );

      return span(cornersOf(dark), ALONG)[1] !== span(allOf(head), ALONG)[1];
    });

    expect(seedsOf(noseless)).toStrictEqual([]);
  });

  it("comes in one of the rabbits' coats, and they are not all in the same one", () => {
    const coats = RABBITS.map(({ front: head }) => wornBy(head, RABBIT_COATS));

    expect(coats.map((found) => found.length)).toStrictEqual(
      RABBITS.map(() => 1)
    );
    expect(new Set(coats.flat()).size).toBeGreaterThan(1);
  });

  it("is paler underneath than on its back, down to its feet", () => {
    const upsideDown = RABBITS.filter(({ body, front: head }) => {
      const [coat = SCUT] = wornBy(head, RABBIT_COATS);

      const under = otherThan(body, [coat, SCUT]);
      const [lowest] = span(cornersOf(under), UP);

      return !(
        under.every(({ colour }) => colour[0] > coat[0]) &&
        heightOf(under) < heightOf(inShadesOf(body, [coat])) &&
        lowest === 0
      );
    });

    expect(seedsOf(upsideDown)).toStrictEqual([]);
  });
});

describe("a frog", () => {
  it("is a squat body with a pale throat under its chin, and no neck", () => {
    const lanky = FROGS.filter(({ body }) => {
      const corners = allOf(body);
      const [bottom, top] = span(corners, UP);
      const [left, right] = span(corners, ACROSS);

      return right - left <= top - bottom;
    });

    const chinless = FROGS.filter(({ body, front: throat }) => {
      const [bottom, top] = span(allOf(body), UP);
      const [, reach] = span(allOf(throat), ACROSS);

      return !(
        throat.position.x > 0 &&
        throat.position.y < mix(bottom, top, 0.5) &&
        reach > 0 &&
        reach < span(allOf(body), ACROSS)[1] &&
        otherThan(throat, [FROG_THROAT]).length === 0
      );
    });

    expect(FROGS.map(({ frame }) => madeOf(frame))).toStrictEqual(
      FROGS.map(() => "Mesh Mesh")
    );
    expect(seedsOf(lanky)).toStrictEqual([]);
    expect(seedsOf(chinless)).toStrictEqual([]);
  });

  it("squats on legs folded out to either side, wider than its body", () => {
    const legless = FROGS.filter(({ body }) => {
      const [back = SCUT] = wornBy(body, FROG_BACKS);
      const trunk = [back, FROG_THROAT, EYE];
      const legs = cornersOf(otherThan(body, trunk));
      const [left, right] = onEachSide(legs);
      const [, widest] = span(cornersOf(inShadesOf(body, trunk)), ACROSS);

      return !(
        left > 0 &&
        left === right &&
        span(legs, ACROSS)[1] > widest &&
        span(legs, UP)[0] <= 0
      );
    });

    expect(seedsOf(legless)).toStrictEqual([]);
  });

  it("is one of the frogs' greens above and pale underneath", () => {
    const backs = FROGS.map(({ body }) => wornBy(body, FROG_BACKS));

    const upsideDown = FROGS.filter(({ body }) => {
      const [back = SCUT] = wornBy(body, FROG_BACKS);

      return !(
        heightOf(inShadesOf(body, [FROG_THROAT])) <
        heightOf(inShadesOf(body, [back]))
      );
    });

    expect(backs.map((found) => found.length)).toStrictEqual(
      FROGS.map(() => 1)
    );
    expect(new Set(backs.flat()).size).toBeGreaterThan(1);
    expect(seedsOf(upsideDown)).toStrictEqual([]);
  });

  it("has eyes that stand up out of its head, with the bead on the outside", () => {
    const flat = FROGS.filter(({ body }) => {
      const [back = SCUT] = wornBy(body, FROG_BACKS);
      // Only what its eyes stand on is the green of its back with no shading.
      const stalks = coloured(body, back);

      return !(
        span(stalks, UP)[1] === span(allOf(body), UP)[1] &&
        outOf(coloured(body, EYE)) > outOf(stalks)
      );
    });

    expect(seedsOf(flat)).toStrictEqual([]);
  });
});

describe("a bird", () => {
  it("has a head, and a wing hinged at each shoulder that reaches out its own side", () => {
    const hinged = BIRDS.map(({ wings }) =>
      wings.map((wing) => Math.sign(wing.position.z))
    );

    const reaches = BIRDS.map(({ wings }) =>
      wings.map((wing) => span(allOf(wing), ACROSS).map(rounded))
    );

    expect(BIRDS.map(({ frame }) => madeOf(frame))).toStrictEqual(
      BIRDS.map(() => "Mesh Group Group Group")
    );
    expect(hinged).toStrictEqual(BIRDS.map(() => [-1, 1]));
    expect(reaches).toStrictEqual(
      BIRDS.map(() => [
        [-0.15, 0],
        [0, 0.15],
      ])
    );
  });

  it("is brown above, with a breast the colour of rust", () => {
    const upsideDown = BIRDS.filter(
      ({ body }) =>
        !(
          heightOf(inShadesOf(body, [BIRD_BREAST])) <
          heightOf(inShadesOf(body, [BIRD_BACK]))
        )
    );

    expect(seedsOf(upsideDown)).toStrictEqual([]);
  });

  it("holds its head up at the front, with a dark beak out in front of that", () => {
    const beakless = BIRDS.filter(
      ({ front: head }) =>
        span(coloured(head, BEAK), ALONG)[1] !== span(allOf(head), ALONG)[1]
    );

    const hangdog = BIRDS.filter(
      ({ body, front: head }) =>
        !(
          head.position.x > 0 &&
          head.position.y + span(allOf(head), UP)[1] > span(allOf(body), UP)[1]
        )
    );

    expect(seedsOf(beakless)).toStrictEqual([]);
    expect(seedsOf(hangdog)).toStrictEqual([]);
  });

  it("has a flat tail out behind, and flat wings, each with a face above and below", () => {
    const tailless = BIRDS.filter(({ body }) => {
      const tail = otherThan(body, [BIRD_BACK, BIRD_BREAST, BIRD_LEG]);
      const [rear] = span(cornersOf(tail), ALONG);

      return !(
        tail.length === 2 &&
        leavesIn(tail) === 1 &&
        rear === span(allOf(body), ALONG)[0]
      );
    });

    const wings = BIRDS.flatMap((bird) => bird.wings.map(facetsOf));

    expect(seedsOf(tailless)).toStrictEqual([]);
    expect(wings.map((wing) => [wing.length, leavesIn(wing)])).toStrictEqual(
      wings.map(() => [4, 2])
    );
  });

  it("stands on two legs, which are the lowest of it", () => {
    const legless = BIRDS.filter(({ body }) => {
      const legs = coloured(body, BIRD_LEG);
      const [left, right] = onEachSide(legs);
      const [foot] = span(legs, UP);

      return !(left > 0 && left === right && foot === span(allOf(body), UP)[0]);
    });

    expect(seedsOf(legless)).toStrictEqual([]);
  });
});

describe("a rabbit or a frog in the middle of a hop", () => {
  it("is tipped nose-up as it leaps and nose-down as it lands, a frog further than a rabbit", () => {
    const steepest = new Map<Roamer, number>();
    let wrongWay = 0;

    watch(DAY, 60, ({ animal, frame }, where) => {
      if (animal.kind !== "birds" && where.hop > 0) {
        const lean = frame.rotation.z;
        wrongWay += Math.sign(lean) === Math.sign(0.5 - where.hop) ? 0 : 1;
        steepest.set(
          animal.kind,
          Math.max(steepest.get(animal.kind) ?? 0, Math.abs(lean))
        );
      }
    });

    expect(wrongWay).toBe(0);
    expect(steepest.get("rabbits")).toBeCloseTo(0.32, 1);
    expect(steepest.get("frogs")).toBeCloseTo(0.5, 1);
  });
});

describe("a rabbit that has sat down", () => {
  it("nibbles, or sits up on its haunches, or only sits, and not the same every time", () => {
    const leans = new Map<number, Set<number>>();
    const still = new Set<string>();

    watch(DAY, 120, (one, where) => {
      if (one.animal.kind === "rabbits" && isAtIt(where)) {
        const seen = leans.get(one.index) ?? new Set<number>();
        leans.set(one.index, seen.add(rounded(one.frame.rotation.z)));
      }

      if (one.animal.kind === "rabbits" && one.frame.rotation.z === 0) {
        still.add(poseOf(one));
      }
    });

    const each = [...leans.values()];
    const all = new Set(each.flatMap((seen) => [...seen]));

    // Nose a little down to nibble, level to sit, and reared right up.
    expect([...all].toSorted(ascending)).toStrictEqual([-0.06, 0, 0.8]);
    expect(Math.min(...each.map((seen) => seen.size))).toBeGreaterThan(1);
    expect([...still]).toStrictEqual(["0 0 0 0"]);
  });

  it("rises on its haunches to sit up, head held level, and looks one way and the other", () => {
    const tipped = new Set<number>();
    let lowest = Number.POSITIVE_INFINITY;
    let leftmost = 0;
    let rightmost = 0;

    watch(DAY, 120, ({ animal, frame, front: head }, where) => {
      if (animal.kind === "rabbits" && isAtIt(where) && frame.rotation.z > 0) {
        tipped.add(rounded(head.rotation.z));
        lowest = Math.min(lowest, frame.position.y);
        leftmost = Math.min(leftmost, head.rotation.y);
        rightmost = Math.max(rightmost, head.rotation.y);
      }
    });

    // Reared most of the way up, with its head tipped most of the way back down.
    expect([...tipped]).toStrictEqual([-0.62]);
    expect(lowest).toBeGreaterThan(0.08);
    expect(leftmost).toBeLessThan(-0.4);
    expect(rightmost).toBeGreaterThan(0.4);
  });

  it("puts its nose down to nibble, and chews", () => {
    let furthestDown = 0;
    let furthestUp = Number.NEGATIVE_INFINITY;
    let aside = 0;

    watch(DAY, 120, ({ animal, frame, front: head }, where) => {
      if (animal.kind === "rabbits" && isAtIt(where) && frame.rotation.z < 0) {
        furthestDown = Math.min(furthestDown, head.rotation.z);
        furthestUp = Math.max(furthestUp, head.rotation.z);
        aside = Math.max(aside, Math.abs(head.rotation.y));
      }
    });

    expect(furthestUp).toBeLessThan(-0.4);
    expect(furthestUp - furthestDown).toBeGreaterThan(0.1);
    expect(aside).toBe(0);
  });
});

describe("a frog that has sat down", () => {
  it("breathes all the time, and swells its throat right out to croak", () => {
    let smallest = Number.POSITIVE_INFINITY;
    let biggest = 0;
    let biggestOnTheMove = 0;

    watch(DAY, 60, ({ animal, front: throat }, where) => {
      if (animal.kind === "frogs") {
        smallest = Math.min(smallest, ...throat.scale.toArray());
        biggest = Math.max(biggest, ...throat.scale.toArray());
      }

      if (animal.kind === "frogs" && where.sat === 0) {
        biggestOnTheMove = Math.max(biggestOnTheMove, throat.scale.x);
      }
    });

    expect(smallest).toBeGreaterThan(0.93);
    expect(smallest).toBeLessThan(0.95);
    expect(biggestOnTheMove).toBeGreaterThan(1.05);
    expect(biggestOnTheMove).toBeLessThan(BREATH);
    expect(biggest).toBeGreaterThan(1.8);
  });

  it("is one of more that croak after dark, with none that croaked by day gone quiet", () => {
    const byDay = croakedIn(DAY);
    const afterDark = croakedIn(NIGHT);

    expect(byDay.size).toBeGreaterThan(0);
    expect(afterDark.size).toBeGreaterThan(byDay.size);
    expect([...byDay].filter((sit) => !afterDark.has(sit))).toStrictEqual([]);
  });
});

describe("a bird on the move", () => {
  it("keeps its wings folded back along its sides to hop, and holds itself level", () => {
    const wings = new Set<string>();
    const leans = new Set<number>();

    watch(DAY, 60, (one, where) => {
      if (one.animal.kind === "birds" && where.sat === 0 && !where.flying) {
        wings.add(wingsOf(one));
        leans.add(rounded(one.frame.rotation.z));
      }
    });

    expect([...wings]).toStrictEqual([FOLDED]);
    expect([...leans]).toStrictEqual([0]);
  });

  it("spreads its wings to fly and beats them, one the mirror of the other, nose up", () => {
    const leans = new Set<number>();
    let swept = 0;
    let lopsided = 0;
    let lowest = 0;
    let highest = 0;

    watch(DAY, 60, ({ animal, frame, wings: [left, right] }, where) => {
      if (animal.kind === "birds" && where.flying && left && right) {
        leans.add(rounded(frame.rotation.z));
        swept = Math.max(swept, Math.abs(left.rotation.y), right.rotation.y);
        lopsided = Math.max(
          lopsided,
          Math.abs(left.rotation.x + right.rotation.x)
        );
        lowest = Math.min(lowest, right.rotation.x);
        highest = Math.max(highest, right.rotation.x);
      }
    });

    expect([...leans]).toStrictEqual([0.22]);
    expect(swept).toBe(0);
    expect(lopsided).toBeLessThan(SAME);
    expect(highest - lowest).toBeGreaterThan(1.5);
  });
});

describe("a bird that has sat down", () => {
  it("pecks at the ground, or looks sharply about, or shakes out its wings, one thing to a sit", () => {
    const sits = new Map<string, Set<string>>();

    watch(DAY, 120, (one, where) => {
      if (one.animal.kind === "birds" && isAtIt(where)) {
        const sit = `${one.index} in sit ${where.sit}`;
        const doings = sits.get(sit) ?? new Set<string>();

        for (const doing of doingsOf(one)) {
          doings.add(doing);
        }

        sits.set(sit, doings);
      }
    });

    const each = [...sits.values()];

    expect(new Set(each.flatMap((doings) => [...doings]))).toStrictEqual(
      new Set(["looking", "pecking", "shaking"])
    );
    expect(Math.max(...each.map((doings) => doings.size))).toBe(1);
  });

  it("looks one way and then the other all at once, and dips right down to peck", () => {
    const glances = new Set<number>();
    let deepest = 0;

    watch(DAY, 120, ({ animal, frame, front: head }, where) => {
      if (animal.kind === "birds" && isAtIt(where)) {
        glances.add(rounded(head.rotation.y));
        deepest = Math.min(deepest, frame.rotation.z);
      }
    });

    expect([...glances].toSorted(ascending)).toStrictEqual([-0.6, 0, 0.6]);
    expect(deepest).toBeLessThan(-0.8);
  });
});

describe("the night", () => {
  it("has the rabbits and the birds tucked down where they are, and still", () => {
    const rabbits = new Set<string>();
    const birds = new Set<string>();
    const from = new Map<number, Vector3>();
    let stirred = 0;

    watch(NIGHT, 30, (one) => {
      if (one.animal.kind === "rabbits") {
        rabbits.add(poseOf(one));
      }

      if (one.animal.kind === "birds") {
        birds.add(`${poseOf(one)}, ${wingsOf(one)}`);
      }

      if (one.animal.kind !== "frogs") {
        const first = from.get(one.index) ?? one.root.position.clone();
        from.set(one.index, first);
        stirred = Math.max(stirred, first.distanceTo(one.root.position));
      }
    });

    // Sunk a little, with the head down: a bird's further than a rabbit's.
    expect([...rabbits]).toStrictEqual(["0 -0.012 0 -0.3"]);
    expect([...birds]).toStrictEqual([`0 -0.03 0 -0.5, ${FOLDED}`]);
    expect(stirred).toBeLessThan(SAME);
  });

  it("leaves the frogs up, hopping about and croaking", () => {
    let highest = 0;
    let biggest = 0;

    watch(NIGHT, 30, (one) => {
      if (one.animal.kind === "frogs") {
        highest = Math.max(highest, liftOf(one));
        biggest = Math.max(biggest, one.front.scale.x);
      }
    });

    expect(highest).toBeGreaterThan(0.15);
    expect(biggest).toBeGreaterThan(1.8);
  });

  it("comes on by degrees: at dusk their heads are part of the way down", () => {
    const part = settledAt(DUSK.hour);

    expect(part).toBeGreaterThan(0.4);
    expect(part).toBeLessThan(0.6);
    expect(tuckedIn(DUSK)).toStrictEqual({
      birds: [rounded(-0.5 * part)],
      rabbits: [rounded(-0.3 * part)],
    });
  });

  it("lasts until dawn, and by morning their heads are up again", () => {
    expect(tuckedIn(NIGHT)).toStrictEqual({ birds: [-0.5], rabbits: [-0.3] });
    expect(tuckedIn(BEFORE_DAWN)).toStrictEqual(tuckedIn(NIGHT));
    expect(tuckedIn(MORNING)).toStrictEqual({ birds: [0], rabbits: [0] });
  });
});

describe("an animal that Bigfish has come to watch", () => {
  it("turns right round to look back at Bigfish for some of its sits, and not for others", () => {
    const pikku = watchingAt("patch");
    const lookedBack = new Set<number>();
    const lookedAway = new Set<number>();
    let between = 0;

    watch({ ...DAY, pikku }, 120, (one, where) => {
      if (one.animal.place === "patch" && isAtIt(where)) {
        const back = turnedFromBigfish(one, pikku) < SAME;
        const away = turnedFrom(one, where) < SAME;
        (back ? lookedBack : lookedAway).add(one.index);
        between += back || away ? 0 : 1;
      }
    });

    const both = [...lookedBack].filter((index) => lookedAway.has(index));

    expect(both.length).toBeGreaterThan(0);
    expect(between).toBe(0);
  });

  it("only turns round once it has sat: on the move it faces the way it is going", () => {
    let onTheMove = 0;
    let moves = 0;

    watch({ ...DAY, pikku: watchingAt("patch") }, 60, (one, where) => {
      if (one.animal.place === "patch" && where.sat === 0) {
        moves += 1;
        onTheMove = Math.max(onTheMove, turnedFrom(one, where));
      }
    });

    expect(moves).toBeGreaterThan(0);
    expect(onTheMove).toBe(0);
  });

  it("looks back alone: the animals of the other places take no notice", () => {
    let elsewhere = 0;

    watch({ ...DAY, pikku: watchingAt("patch") }, 60, (one, where) => {
      if (one.animal.place !== "patch") {
        elsewhere = Math.max(elsewhere, turnedFrom(one, where));
      }
    });

    expect(elsewhere).toBe(0);
  });

  it("takes no notice until Bigfish has sat down to watch, at the spot it is watched from", () => {
    const sat = watchingAt("patch");

    expect(mostTurned({ ...DAY, pikku: sat })).toBeGreaterThan(1);
    expect(mostTurned({ ...DAY, pikku: { ...sat, stance: "walking" } })).toBe(
      0
    );
    expect(mostTurned({ ...DAY, pikku: { ...sat, kind: "idle" } })).toBe(0);
    expect(mostTurned({ ...DAY, pikku: { ...sat, at: AWAY.at } })).toBe(0);
  });

  it("sleeps through it at night, though a frog, being up, still looks back", () => {
    expect(mostTurned({ ...NIGHT, pikku: watchingAt("patch") })).toBe(0);
    expect(
      mostTurned({ ...NIGHT, pikku: watchingAt("hollow") })
    ).toBeGreaterThan(1);
  });
});
