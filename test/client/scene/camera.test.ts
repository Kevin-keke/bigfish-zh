import { describe, expect, it } from "bun:test";

import {
  FURTHEST,
  NEAREST,
  USUAL,
  createRig,
  fieldFor,
  sideAt,
} from "../../../src/client/scene/camera.ts";
import type { Rig } from "../../../src/client/scene/camera.ts";
import { turnBetween } from "../../../src/client/scene/maths.ts";
import { PLACES } from "../../../src/world/map.ts";

const DEGREES = Math.PI / 180;
const FLAT = (): number => 1;
const HILL = (): number => 9;
const SEA = (): number => -5;
const SUBJECT = { side: 0, x: 10, y: 1, z: -4 };

/** A camera a visitor has dragged as far down as it goes. */
const tippedDown = (): Rig => {
  const rig = createRig();
  rig.swing(0, -10);

  return rig;
};

const distanceBetween = (
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe("which side the camera stands on", () => {
  it("stands side-on and a little behind Bigfish", () => {
    const heading = 40 * DEGREES;

    const standing = sideAt(PLACES.jetty, heading, false);
    const walking = sideAt(PLACES.soak, -100 * DEGREES, true);

    expect(Math.abs(turnBetween(heading, standing)) / DEGREES).toBeCloseTo(106);
    expect(
      Math.abs(turnBetween(-100 * DEGREES, walking)) / DEGREES
    ).toBeCloseTo(100);
  });

  it("takes the side of Bigfish that the place likes", () => {
    const facingSouth = 90 * DEGREES;

    // At the Cove the camera likes the east, looking along the sand.
    const side = sideAt(PLACES.cove, facingSouth, false);

    expect(Math.cos(side)).toBeGreaterThan(0);
  });
});

describe("which side the camera stands on as Bigfish turns", () => {
  it("goes round to Bigfish's other side when Bigfish turns about, to keep the side the place likes", () => {
    const facingSouth = 90 * DEGREES;
    const facingNorth = -90 * DEGREES;
    const fromSouth = sideAt(PLACES.cove, facingSouth, false);
    const fromNorth = sideAt(PLACES.cove, facingNorth, false);

    // East of Bigfish both times, along the sand, which is one side of Bigfish
    // facing south and the other facing north.
    expect(Math.cos(fromSouth)).toBeGreaterThan(0);
    expect(Math.cos(fromNorth)).toBeGreaterThan(0);
    expect(
      turnBetween(facingSouth, fromSouth) * turnBetween(facingNorth, fromNorth)
    ).toBeLessThan(0);
  });
});

describe("the camera", () => {
  it("looks at Bigfish from close by, about level with Bigfish's eye", () => {
    const framing = createRig().frame(SUBJECT, 0, FLAT);

    expect(framing.target[0]).toBeCloseTo(SUBJECT.x);
    expect(framing.target[2]).toBeCloseTo(SUBJECT.z);
    expect(distanceBetween(framing.position, framing.target)).toBeCloseTo(6.5);
    expect(framing.position[1] - SUBJECT.y).toBeGreaterThan(0.6);
    expect(framing.position[1] - SUBJECT.y).toBeLessThan(1.8);
  });

  it("leaves Bigfish room in the picture to look into", () => {
    const facingEast = createRig().frame({ ...SUBJECT, heading: 0 }, 0, FLAT);

    const facingSouth = createRig().frame(
      { ...SUBJECT, heading: 90 * DEGREES },
      0,
      FLAT
    );

    expect(facingEast.target[0] - SUBJECT.x).toBeCloseTo(1.3);
    expect(facingEast.target[2]).toBeCloseTo(SUBJECT.z);
    expect(facingSouth.target[2] - SUBJECT.z).toBeCloseTo(1.3);
  });

  it("looks further ahead to take in something near that Bigfish is watching", () => {
    const watching = createRig().frame(
      { ...SUBJECT, ahead: 4, heading: 0 },
      0,
      FLAT
    );

    const glancing = createRig().frame(
      { ...SUBJECT, ahead: 1, heading: 0 },
      0,
      FLAT
    );

    // A little past half way to it, and never less far than usual.
    expect(watching.target[0] - SUBJECT.x).toBeCloseTo(2.2);
    expect(glancing.target[0] - SUBJECT.x).toBeCloseTo(1.3);
  });

  it("never goes under the ground or the sea", () => {
    const onHill = createRig().frame(SUBJECT, 0, HILL);
    const atSea = createRig().frame({ ...SUBJECT, y: -0.4 }, 0, SEA);

    expect(onHill.position[1]).toBeGreaterThan(9);
    expect(atSea.position[1]).toBeGreaterThan(0);
  });

  it("keeps as far over the sea at high tide as at low", () => {
    const paddling = { ...SUBJECT, y: -0.4 };
    const high = tippedDown().frame(paddling, 0, SEA, 0.4);
    const middle = tippedDown().frame(paddling, 0, SEA);
    const low = tippedDown().frame(paddling, 0, SEA, -0.4);

    expect(high.position[1] - 0.4).toBeCloseTo(0.4, 10);
    expect(middle.position[1]).toBeCloseTo(0.4, 10);
    expect(low.position[1] + 0.4).toBeCloseTo(0.4, 10);
  });

  it("never looks straight down, however far back and however far it is tipped", () => {
    const rig = createRig();
    rig.zoom(1000);
    rig.swing(0, 10);
    rig.hold();

    let framing = rig.frame(SUBJECT, 0, FLAT);

    for (let step = 0; step < 200; step += 1) {
      framing = rig.frame(SUBJECT, 0.1, FLAT);
    }

    const [x, y, z] = framing.position;
    const [onX, onY, onZ] = framing.target;
    const back = Math.hypot(x - onX, z - onZ);

    // A degree short of overhead, so there is still a way round to be.
    expect(Math.atan2(y - onY, back) / DEGREES).toBeCloseTo(89, 6);
    expect(back).toBeGreaterThan(3);
  });

  it("can be pulled back to see the whole island, and no further", () => {
    const rig = createRig();
    rig.zoom(1000);

    let framing = rig.frame(SUBJECT, 0, FLAT);

    for (let step = 0; step < 200; step += 1) {
      framing = rig.frame(SUBJECT, 0.1, FLAT);
    }

    expect(framing.distance).toBeCloseTo(FURTHEST, 0);
    expect(framing.target[0]).toBeCloseTo(0, 0);
    expect(framing.position[1]).toBeGreaterThan(60);
  });

  it("never jumps across the island as Bigfish turns, however far back it is", () => {
    // Bigfish's turn takes the camera's side past due north, where the short
    // way round to the south changes from one side to the other.
    const northward = -90 * DEGREES;
    const frame = 1 / 60;

    const biggestTurn = (pulledBack: number): number => {
      const rig = createRig();
      rig.zoom(pulledBack / USUAL);

      const framed = Array.from({ length: 1500 }, (_, step) => {
        const side = northward + (step < 900 ? -20 : 20) * DEGREES;

        const { position, target } = rig.frame(
          { ...SUBJECT, side },
          step === 0 ? 0 : frame,
          FLAT
        );

        return Math.atan2(position[2] - target[2], position[0] - target[0]);
      });

      // Once the camera has got back to where it was pulled to.
      const turns = framed
        .slice(601)
        .map((round, index) =>
          Math.abs(turnBetween(framed[600 + index] ?? 0, round))
        );

      return Math.max(...turns) / DEGREES;
    };

    // Two degrees in a sixtieth of a second is the camera going round, and
    // not a jump: taken afresh each frame, the short way threw it 176.
    expect(biggestTurn(45)).toBeLessThan(2);
    expect(biggestTurn(80)).toBeLessThan(2);
    expect(biggestTurn(113)).toBeLessThan(2);
    expect(biggestTurn(140)).toBeLessThan(2);
    expect(biggestTurn(200)).toBeLessThan(2);
  });

  it("ends up where the short way round to the south puts it", () => {
    const northward = -90 * DEGREES;

    const settled = (from: number): number => {
      const rig = createRig();
      rig.zoom(113 / USUAL);

      let framing = rig.frame({ ...SUBJECT, side: from }, 0, FLAT);

      for (let step = 0; step < 1500; step += 1) {
        framing = rig.frame(
          { ...SUBJECT, side: step < 300 ? from : northward + 20 * DEGREES },
          1 / 30,
          FLAT
        );
      }

      return Math.atan2(
        framing.position[2] - framing.target[2],
        framing.position[0] - framing.target[0]
      );
    };

    // Whichever side of due north it came from.
    expect(
      turnBetween(
        settled(northward - 20 * DEGREES),
        settled(northward + 20 * DEGREES)
      ) / DEGREES
    ).toBeCloseTo(0, 1);
  });

  it("can be brought in close, and no closer", () => {
    const rig = createRig();
    rig.zoom(0.001);

    let framing = rig.frame(SUBJECT, 0, FLAT);

    for (let step = 0; step < 100; step += 1) {
      framing = rig.frame(SUBJECT, 0.1, FLAT);
    }

    expect(framing.distance).toBeCloseTo(NEAREST, 1);
  });

  it("drifts back after a visitor swings it and lets go", () => {
    const rig = createRig();
    const untouched = rig.frame(SUBJECT, 0, FLAT);
    rig.swing(90 * DEGREES, 0);

    const swung = rig.frame(SUBJECT, 0.1, FLAT);
    let later = swung;

    for (let step = 0; step < 300; step += 1) {
      later = rig.frame(SUBJECT, 0.1, FLAT);
    }

    expect(distanceBetween(swung.position, untouched.position)).toBeGreaterThan(
      5
    );
    expect(distanceBetween(later.position, untouched.position)).toBeLessThan(
      0.2
    );
  });

  it("stays where a visitor swung it when it is to be kept there", () => {
    const rig = createRig();
    const kept = { ...SUBJECT, kept: true };
    const untouched = rig.frame(kept, 0, FLAT);
    rig.swing(90 * DEGREES, 0);

    const swung = rig.frame(kept, 0.1, FLAT);
    let later = swung;

    for (let step = 0; step < 300; step += 1) {
      later = rig.frame(kept, 0.1, FLAT);
    }

    expect(distanceBetween(swung.position, untouched.position)).toBeGreaterThan(
      5
    );
    expect(distanceBetween(later.position, swung.position)).toBeLessThan(0.01);
  });

  it("stays where a visitor swung it for good once it is held there", () => {
    const held = createRig();
    const free = createRig();
    const untouched = held.frame(SUBJECT, 0, FLAT);
    free.frame(SUBJECT, 0, FLAT);
    held.swing(90 * DEGREES, 0);
    free.swing(90 * DEGREES, 0);
    held.hold();

    const swung = held.frame(SUBJECT, 0.1, FLAT);
    let later = swung;
    let drifted = free.frame(SUBJECT, 0.1, FLAT);

    for (let step = 0; step < 300; step += 1) {
      later = held.frame(SUBJECT, 0.1, FLAT);
      drifted = free.frame(SUBJECT, 0.1, FLAT);
    }

    expect(distanceBetween(swung.position, untouched.position)).toBeGreaterThan(
      5
    );
    expect(distanceBetween(later.position, swung.position)).toBeLessThan(0.01);
    expect(distanceBetween(drifted.position, swung.position)).toBeGreaterThan(
      5
    );
  });

  it("drifts back the short way after being spun round many times", () => {
    const spun = createRig();
    const turned = createRig();
    spun.frame(SUBJECT, 0, FLAT);
    turned.frame(SUBJECT, 0, FLAT);

    // Twenty times round and a quarter, a little at a time as a drag is.
    for (let part = 0; part < 20 * 12 + 3; part += 1) {
      spun.swing(30 * DEGREES, 0);
    }

    turned.swing(90 * DEGREES, 0);

    // The hold is over after six seconds, and both are on their way back.
    let far = 0;

    for (let step = 0; step < 100; step += 1) {
      far = Math.max(
        far,
        distanceBetween(
          spun.frame(SUBJECT, 0.1, FLAT).position,
          turned.frame(SUBJECT, 0.1, FLAT).position
        )
      );
    }

    expect(far).toBeLessThan(0.01);
  });
});

/** How wide the camera sees from side to side in such a picture, in degrees. */
const across = (aspect: number): number =>
  (2 * Math.atan(Math.tan((fieldFor(aspect) / 2) * DEGREES) * aspect)) /
  DEGREES;

describe("how wide the camera sees", () => {
  it("sees the same up and down in any wide picture", () => {
    expect(fieldFor(21 / 9)).toBe(32);
    expect(fieldFor(16 / 10)).toBe(32);
    expect(fieldFor(4 / 3)).toBe(32);
  });

  it("sees more up and down in a tall one, to keep some island either side", () => {
    expect(fieldFor(1)).toBe(44);
    expect(fieldFor(3 / 4)).toBeGreaterThan(44);
    expect(across(3 / 4)).toBeCloseTo(38);
  });

  it("never sees so much that the picture is pulled out of shape", () => {
    expect(fieldFor(9 / 19.5)).toBe(62);
    expect(fieldFor(0.2)).toBe(62);
    expect(across(9 / 19.5)).toBeGreaterThan(28);
  });
});
