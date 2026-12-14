import { describe, expect, it } from "bun:test";

import { Box3, Mesh, MeshLambertMaterial, Object3D } from "three";
import type { Material } from "three";

import { PIKKU_SIZE, createBigfish } from "../../../src/client/scene/pikku.ts";
import type { Bigfish, Stance } from "../../../src/client/scene/pikku.ts";
import type { ActivityKind } from "../../../src/world/activities.ts";

/** How long a frame lasts, in seconds. */
const FRAME = 1 / 60;

/** A minute and a little more, looked at about five times a second. */
const MINUTE = Array.from({ length: 300 }, (_, step) => step * 0.21);

/** Stands in for a part that is not there, so nothing is read off nothing. */
const MISSING = new Object3D();

/** The first hinge with this name under the creature, or nothing. */
const named = (from: Object3D, name: string): Object3D | null => {
  if (from.name === name) {
    return from;
  }

  for (const child of from.children) {
    const found = named(child, name);

    if (found) {
      return found;
    }
  }

  return null;
};

/**
 * How the creature is holding itself. Everything is read off the groups that
 * move it: the `frame` that leans, bobs and lies down, the `body` that holds
 * the model and breathes, and the hinge the head turns on.
 */
interface Held {
  /** How far the body is off its standing height, and its roll and lean. */
  lift: number;
  roll: number;
  lean: number;
  /** The head: tipped to one side, turned, and nose up. */
  headTilt: number;
  headYaw: number;
  headPitch: number;
  /** How much taller than itself the breath makes the body, as a share. */
  breath: number;
}

const heldBy = ({ group }: Bigfish): Held => {
  const [frame = MISSING] = group.children;
  const [body = MISSING] = frame.children;
  const head = named(body, "head") ?? MISSING;

  return {
    breath: body.scale.y - 1,
    // The hinge is turned the other way about x, so a bow reads negative.
    headPitch: -head.rotation.x,
    headTilt: head.rotation.z,
    headYaw: head.rotation.y,
    lean: frame.rotation.z,
    lift: frame.position.y,
    roll: frame.rotation.x,
  };
};

/**
 * How the creature holds itself doing one thing, at each of a row of
 * moments. No time passes between them, so each is where it would settle.
 */
const through = (
  kind: ActivityKind,
  stance: Stance,
  moments: readonly number[]
): Held[] => {
  const pikku = createBigfish();

  return moments.map((seconds) => {
    pikku.update({ kind, slope: 0, stance }, seconds, 0);

    return heldBy(pikku);
  });
};

/** How the creature holds itself doing one thing at one moment, settled into it. */
const holding = (
  kind: ActivityKind,
  stance: Stance,
  seconds: number,
  slope = 0
): Held => {
  const pikku = createBigfish();
  pikku.update({ kind, slope, stance }, seconds, 0);

  return heldBy(pikku);
};

const least = (values: readonly number[]): number => Math.min(...values);
const most = (values: readonly number[]): number => Math.max(...values);

/** Every mesh the creature is drawn with. */
const meshesOf = ({ group }: Bigfish): Mesh[] => {
  const meshes: Mesh[] = [];

  group.traverse((part) => {
    if (part instanceof Mesh) {
      meshes.push(part);
    }
  });

  return meshes;
};

describe("the big fish as it is built", () => {
  it("is drawn a little smaller than it is built, with its nose along x", () => {
    const pikku = createBigfish();

    expect(pikku.group.scale.toArray()).toStrictEqual([
      PIKKU_SIZE,
      PIKKU_SIZE,
      PIKKU_SIZE,
    ]);
  });

  it("wears whatever its coat is dressed in, from its phone to its body", () => {
    const given: Material[] = [];

    createBigfish((coat) => {
      given.push(coat);

      return coat;
    });

    // The phone's case and stand are dressed at once; the model itself is
    // fetched and dressed when it arrives. The screen is not coat.
    expect(given.length).toBeGreaterThanOrEqual(2);
    expect(
      given.every(
        (coat) => coat instanceof MeshLambertMaterial && coat.vertexColors
      )
    ).toBeTruthy();
  });
});

/** The phone, which is the last thing the creature is built with. */
const phoneOf = ({ group }: Bigfish): Object3D =>
  group.children.at(-1) ?? MISSING;

/** Where the middle of the phone's screen is, and how big the phone is drawn. */
const phoneAt = (pikku: Bigfish) => {
  const phone = phoneOf(pikku);

  return {
    ahead: phone.position.x,
    size: phone.scale.x,
    up: phone.position.y,
    visible: phone.visible,
  };
};

/** How brightly a mesh glows by itself, in green, which the screen's light is. */
const glow = (mesh: Mesh | undefined): number =>
  mesh?.material instanceof MeshLambertMaterial
    ? mesh.material.emissiveIntensity * mesh.material.emissive.g
    : Number.NaN;

describe("the phone the big fish writes on", () => {
  it("is put away while the creature does anything else", () => {
    for (const kind of ["idle", "browsing", "eat", "thinking"] as const) {
      const pikku = createBigfish();
      pikku.update({ kind, slope: 0, stance: "standing" }, 3, 0);

      expect(phoneAt(pikku).visible).toBeFalsy();
    }
  });

  it("is out on the ground ahead of the creature while it writes, where its nose comes down", () => {
    const pikku = createBigfish();
    pikku.update({ kind: "posting", slope: 0, stance: "standing" }, 3, 0);
    pikku.group.updateMatrixWorld(true);
    const room = new Box3().setFromObject(phoneOf(pikku), true);

    expect(phoneAt(pikku)).toStrictEqual({
      ahead: 0.82,
      size: 1,
      up: 0,
      visible: true,
    });
    // It rests on the ground, propped up: its near end down, its far end up.
    expect(Math.abs(room.min.y)).toBeLessThan(0.01);
    expect(room.max.y).toBeGreaterThan(0.08 * PIKKU_SIZE);
    expect(room.max.y).toBeLessThan(0.2 * PIKKU_SIZE);
    expect(room.min.x).toBeGreaterThan(0.3);
  });

  it("has a screen that is lit, on a case and a stand that take the light as the creature does", () => {
    const [handset, screen, stand] = meshesOf(createBigfish()).slice(-3);

    expect(glow(screen)).toBeGreaterThan(0.3);
    expect(glow(handset)).toBe(0);
    expect(glow(stand)).toBe(0);
    expect([handset?.castShadow, stand?.castShadow]).toStrictEqual([
      true,
      true,
    ]);
  });

  it("comes out and goes away over a moment, and not all at once", () => {
    const pikku = createBigfish();
    const look = { slope: 0, stance: "standing" } as const;
    pikku.update({ ...look, kind: "posting" }, 0, FRAME);
    const coming = phoneAt(pikku).size;
    pikku.update({ ...look, kind: "posting" }, 1, 2);
    const out = phoneAt(pikku);
    pikku.update({ ...look, kind: "idle" }, 1, FRAME);
    const going = phoneAt(pikku);
    pikku.update({ ...look, kind: "idle" }, 3, 2);

    expect(coming).toBeGreaterThan(0);
    expect(coming).toBeLessThan(0.5);
    expect(out.size).toBeCloseTo(1, 3);
    expect(going.size).toBeLessThan(out.size);
    expect([going.visible, phoneAt(pikku).visible]).toStrictEqual([
      true,
      false,
    ]);
  });

  it("lies on the ground however steeply it climbs ahead", () => {
    const pikku = createBigfish();
    pikku.update({ kind: "posting", slope: 0.2, stance: "standing" }, 3, 0);
    const up = phoneAt(pikku);
    pikku.update({ kind: "posting", slope: -0.2, stance: "standing" }, 3, 0);
    const down = phoneAt(pikku);

    // Ahead of the creature the ground is higher by its slope, and so is the phone.
    expect(up.up / up.ahead).toBeCloseTo(0.2, 5);
    expect(down.up / down.ahead).toBeCloseTo(-0.2, 5);
    expect(phoneOf(pikku).rotation.z).toBeCloseTo(Math.atan(-0.2), 5);
  });
});

describe("how the big fish holds itself awake", () => {
  it("sits level with nothing to do, and looks about", () => {
    const idling = through("idle", "standing", MINUTE);
    const turns = idling.map((held) => held.headYaw);

    expect(most(turns)).toBeGreaterThan(0.3);
    expect(least(turns)).toBeLessThan(-0.3);
    expect(most(idling.map((held) => Math.abs(held.headPitch)))).toBe(0);
    expect(most(idling.map((held) => Math.abs(held.lift)))).toBe(0);
  });

  it("lowers its head to eat, and lower still to drink", () => {
    const eating = through("eat", "standing", MINUTE);
    const drinking = through("drink", "standing", MINUTE);
    const bites = eating.map((held) => held.headPitch);
    const sips = drinking.map((held) => held.headPitch);

    expect(most(bites)).toBeLessThan(-0.6);
    expect(most(sips)).toBeLessThan(least(bites));
    // It nods as it chews, more than it does lapping at the water.
    expect(most(bites) - least(bites)).toBeGreaterThan(
      most(sips) - least(sips)
    );
    // The body tips forward to it, and further to reach the water.
    expect(eating[0]?.lean).toBeLessThan(0);
    expect(drinking[0]?.lean).toBeLessThan(eating[0]?.lean ?? 0);
  });

  it("bends its head to what it is making, and looks from side to side of it", () => {
    const tinkering = through("tinker", "standing", MINUTE);
    const making = through("making", "standing", MINUTE);
    const nods = tinkering.map((held) => held.headPitch);
    const turns = tinkering.map((held) => held.headYaw);

    expect(making).toStrictEqual(tinkering);
    expect(most(nods)).toBeLessThan(-0.2);
    expect(least(nods)).toBeGreaterThan(-0.4);
    expect(most(turns)).toBeGreaterThan(0.1);
    expect(least(turns)).toBeLessThan(-0.1);
  });

  it("cocks its head to listen, and bobs to what it hears", () => {
    const listening = through("listen", "standing", MINUTE);
    const tilts = listening.map((held) => held.headTilt);
    const lifts = listening.map((held) => held.lift);

    expect(most(tilts)).toBeGreaterThan(0.1);
    expect(least(tilts)).toBeLessThan(-0.1);
    // A bob is up off the ground and back, and never down into it.
    expect(least(lifts)).toBeGreaterThanOrEqual(0);
    expect(most(lifts)).toBeGreaterThan(0.01);
  });

  it("holds its head up to the screen, and tilts it only now and then", () => {
    const browsing = through("browsing", "standing", MINUTE);
    const tilts = browsing.map((held) => held.headTilt);
    const level = tilts.filter((tilt) => tilt === 0);

    expect(new Set(browsing.map((held) => held.headPitch)).size).toBe(1);
    expect(browsing[0]?.headPitch).toBeGreaterThan(0);
    expect(most(tilts)).toBeCloseTo(0.2);
    expect(least(tilts)).toBe(0);
    expect(level.length).toBeGreaterThan(tilts.length / 2);
  });

  it("bows its head to the phone, and prods at it with its nose every so often", () => {
    const writing = through("posting", "standing", MINUTE);
    const nods = writing.map((held) => held.headPitch);
    const still = nods.filter((nod) => nod === most(nods));

    // Lower than to what it is making, and not so low as to eat.
    expect(most(nods)).toBeLessThan(-0.5);
    expect(least(nods)).toBeGreaterThan(-0.8);
    expect(most(nods) - least(nods)).toBeCloseTo(0.07);
    expect(still.length).toBeGreaterThan(nods.length / 2);
    expect(writing[0]?.lean).toBeLessThan(0);
  });

  it("keeps its nose down and looks about on a wander, as it does looking a thing over", () => {
    const wandering = through("wandering", "standing", MINUTE);
    const inspecting = through("inspecting", "standing", MINUTE);
    const turns = wandering.map((held) => held.headYaw);

    expect(inspecting).toStrictEqual(wandering);
    expect(most(wandering.map((held) => held.headPitch))).toBeLessThan(-0.2);
    expect(most(turns)).toBeCloseTo(0.5);
    expect(least(turns)).toBeCloseTo(-0.5);
  });

  it("lifts its head to gaze out, and looks along the horizon", () => {
    const gazing = through("gaze", "standing", MINUTE);
    const turns = gazing.map((held) => held.headYaw);

    expect(least(gazing.map((held) => held.headPitch))).toBeGreaterThan(0);
    expect(most(turns)).toBeGreaterThan(0.25);
    expect(least(turns)).toBeLessThan(-0.25);
  });

  it("lifts its head higher to greet the ferry, and bobs", () => {
    const greeting = through("greet", "standing", MINUTE);
    const gazing = holding("gaze", "standing", 0);
    const lifts = greeting.map((held) => held.lift);
    const tilts = greeting.map((held) => held.headTilt);

    expect(least(greeting.map((held) => held.headPitch))).toBeGreaterThan(
      gazing.headPitch
    );
    expect(least(lifts)).toBeGreaterThanOrEqual(0);
    expect(most(lifts)).toBeGreaterThan(0.02);
    expect(most(tilts)).toBeGreaterThan(0.05);
    expect(least(tilts)).toBeLessThan(-0.05);
  });

  it("rocks gently in the water as it paddles", () => {
    const paddling = through("paddle", "standing", MINUTE);
    const rolls = paddling.map((held) => held.roll);
    const lifts = paddling.map((held) => held.lift);

    expect(most(rolls)).toBeGreaterThan(0.015);
    expect(least(rolls)).toBeLessThan(-0.015);
    expect(most(lifts)).toBeGreaterThan(0.01);
    expect(least(lifts)).toBeLessThan(-0.01);
    expect(most(rolls.map((roll) => Math.abs(roll)))).toBeLessThan(0.03);
  });

  it("leans into a climb and back on the way down, and only so far", () => {
    const climbing = holding("idle", "standing", 0, 0.2);
    const steep = holding("idle", "standing", 0, 0.32);

    expect(climbing.lean).toBeCloseTo(Math.atan(0.2));
    expect(holding("idle", "standing", 0, -0.2).lean).toBeCloseTo(
      -Math.atan(0.2)
    );
    expect(steep.lean).toBeGreaterThan(climbing.lean);
    expect(holding("idle", "standing", 0, 5).lean).toBe(steep.lean);
    expect(holding("idle", "standing", 0, -5).lean).toBe(-steep.lean);
  });

  it("breathes in and out as it goes about", () => {
    const going = through("idle", "standing", MINUTE);
    const breaths = going.map((held) => held.breath);

    expect(most(breaths)).toBeGreaterThan(0.01);
    expect(least(breaths)).toBeLessThan(-0.01);
  });
});

describe("how the big fish sits", () => {
  const SITTING = ["watching", "thinking", "waiting"] as const;

  it("goes down on its belly to watch, to think and to wait", () => {
    const sat = SITTING.map((kind) => holding(kind, "standing", 3));

    // Sat low on the ground, leaning back only a little.
    expect(most(sat.map((held) => held.lift))).toBeLessThan(-0.2);
    expect(least(sat.map((held) => held.lean))).toBeGreaterThanOrEqual(0.1);
  });

  it("follows the animals with its head, and holds it lower to think", () => {
    const watching = through("watching", "standing", MINUTE);
    const thinking = through("thinking", "standing", MINUTE);
    const waiting = through("waiting", "standing", MINUTE);
    const followed = watching.map((held) => held.headYaw);

    expect(most(followed) - least(followed)).toBeGreaterThan(0.5);
    expect(most(thinking.map((held) => held.headPitch))).toBeLessThan(
      least(waiting.map((held) => held.headPitch))
    );
    expect(most(waiting.map((held) => held.headPitch))).toBeLessThan(
      least(watching.map((held) => held.headPitch))
    );
  });

  it("does sat down what it would do standing, with the same turn of the head", () => {
    const standing = holding("gaze", "standing", 7);
    const sat = holding("gaze", "sat", 7);
    const waiting = holding("waiting", "standing", 7);

    expect(sat.headYaw).toBe(standing.headYaw);
    expect(sat.lean).toBe(waiting.lean);
    expect(sat.lift).toBe(waiting.lift);
    // The head is set against the lean of the body, and then as it was.
    expect(sat.headPitch - waiting.headPitch).toBeCloseTo(standing.headPitch);
  });

  it("is sat no lower for being told to sit to what is done sat down", () => {
    for (const kind of SITTING) {
      expect(holding(kind, "sat", 7)).toStrictEqual(
        holding(kind, "standing", 7)
      );
    }
  });

  it("still bobs to greet the ferry when it is sat down to it", () => {
    const greeting = through("greet", "sat", MINUTE);
    const waiting = holding("waiting", "standing", 0);
    const lifts = greeting.map((held) => held.lift);

    expect(least(lifts)).toBeGreaterThanOrEqual(waiting.lift);
    expect(most(lifts)).toBeGreaterThan(waiting.lift + 0.02);
  });
});

describe("how the big fish sleeps", () => {
  it("curls up on the ground with its eyes shut and its head laid down", () => {
    const asleep = holding("sleeping", "curled", 5);

    // Rolled onto one side, and lifted back so that side rests on the ground.
    expect(asleep.roll).toBeLessThan(-1.3);
    expect(asleep.lift).toBeGreaterThan(0.2);
    // The head is laid down and turned in to its side.
    expect(asleep.headPitch).toBeLessThan(-0.2);
    expect(asleep.headYaw).toBeGreaterThan(0.2);
  });

  it("neither looks about nor nods in its sleep", () => {
    const asleep = through("sleeping", "curled", MINUTE);

    expect(new Set(asleep.map((held) => held.headYaw)).size).toBe(1);
    expect(new Set(asleep.map((held) => held.headPitch)).size).toBe(1);
  });

  it("breathes in and out, and more deeply asleep than awake", () => {
    const asleep = through("sleeping", "curled", MINUTE);
    const awake = through("idle", "standing", MINUTE);
    const deep = asleep.map((held) => held.breath);
    const light = awake.map((held) => held.breath);

    expect(most(light)).toBeGreaterThan(0.01);
    expect(least(light)).toBeLessThan(-0.01);
    expect(most(deep)).toBeGreaterThan(most(light) * 2);
    expect(least(deep)).toBeLessThan(least(light) * 2);
  });

  it("lies level on a slope it would lean into standing", () => {
    expect(holding("idle", "standing", 0, 0.3).lean).toBeGreaterThan(0.25);
    expect(holding("sleeping", "curled", 0, 0.3).lean).toBeCloseTo(0);
  });
});

describe("how the big fish shuffles", () => {
  /** A moment at which the creature is as far into its stride as it swings. */
  const FULL_STRIDE = 1 / 6;

  it("bobs and rolls with each step, with its head a little down", () => {
    const walking = through("walking", "walking", MINUTE);
    const lifts = walking.map((held) => held.lift);
    const rolls = walking.map((held) => held.roll);
    const nods = walking.map((held) => held.headPitch);

    expect(most(lifts)).toBeGreaterThan(0.01);
    expect(least(lifts)).toBeLessThan(-0.01);
    expect(most(rolls)).toBeGreaterThan(0.02);
    expect(least(rolls)).toBeLessThan(-0.02);
    expect(most(nods)).toBeLessThan(0);
  });

  it("gets into its stride over a few steps, and out of it again", () => {
    const pikku = createBigfish();
    const walking = { kind: "walking", slope: 0, stance: "walking" } as const;
    pikku.update(walking, FULL_STRIDE, FRAME);
    const setOff = heldBy(pikku).roll;

    // The clock is held where the body is rolled, to watch it grow.
    for (let frame = 0; frame < 120; frame += 1) {
      pikku.update(walking, FULL_STRIDE, FRAME);
    }

    const striding = heldBy(pikku).roll;
    pikku.update(
      { kind: "idle", slope: 0, stance: "standing" },
      FULL_STRIDE,
      FRAME
    );
    const stopping = heldBy(pikku).roll;

    expect(setOff).toBeGreaterThan(0);
    expect(setOff).toBeLessThan(striding / 2);
    expect(stopping).toBeLessThan(striding);
    expect(stopping).toBeGreaterThan(striding / 2);
  });
});

describe("how the big fish changes what it is doing", () => {
  it("settles into a new way of holding itself, and does not snap to it", () => {
    const pikku = createBigfish();
    const drinking = { kind: "drink", slope: 0, stance: "standing" } as const;
    pikku.update(drinking, 0, FRAME);
    const begun = heldBy(pikku).headPitch;

    for (let frame = 0; frame < 120; frame += 1) {
      pikku.update(drinking, 0, FRAME);
    }

    const settled = heldBy(pikku).headPitch;

    expect(begun).toBeLessThan(0);
    expect(begun).toBeGreaterThan(settled / 2);
    expect(settled).toBeCloseTo(holding("drink", "standing", 0).headPitch, 3);
  });

  it("shuts its eyes faster than it lies down", () => {
    const pikku = createBigfish();
    const asleep = holding("sleeping", "curled", 0);
    pikku.update({ kind: "sleeping", slope: 0, stance: "curled" }, 0, FRAME);
    const dropping = heldBy(pikku);

    // How much of the way the body has gone in one frame.
    const down = dropping.lift / asleep.lift;

    expect(down).toBeGreaterThan(0);
  });
});
