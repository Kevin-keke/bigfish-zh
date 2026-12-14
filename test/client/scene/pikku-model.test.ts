import { describe, expect, it, mock } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { Group } from "three";
import type { Material } from "three";

mock.module("../../../src/client/scene/asset/mira.glb?url", () => ({
  default: "/big-fish/mira.glb",
}));

const { createBigfish } = await import("../../../src/client/scene/pikku.ts");

/** Named parts matching the parts the real model is built from. */
const PARTS = [
  "Bell skirt",
  "Sash",
  "Blouse",
  "Arms",
  "Right hand",
  "Left hand",
  "Stockings",
  "Tail",
  "Portrait",
  "Hair - crown",
  "Hair - waves",
  "Fin ears",
  "Hair - fringe",
  "Lace and clip",
] as const;

/** The root the real model hangs its parts from. */
const ROOT_NAME = "Mira - Tidepool";

/**
 * Two triangles, one either side of the middle, so that a part modelled whole
 * has something on both sides to be cut into.
 */
const CORNERS = [
  -1, 0, 0, -0.5, 0, 0, -0.75, 1, 0, 0.5, 0, 0, 1, 0, 0, 0.75, 1, 0,
];

/**
 * Make a minimal GLB with one pair of triangles per named part, so the async
 * model path, its hinges and the splitting of a part in two can be exercised
 * without the real asset.
 */
const makeModel = (
  parts: readonly string[] = PARTS,
  corners: readonly number[] = CORNERS
): ArrayBuffer => {
  const positions = new Float32Array(corners);

  const gltf = {
    buffers: [{ byteLength: positions.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.byteLength },
    ],
    accessors: [{ componentType: 5126, type: "VEC3", count: 6, bufferView: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [
      {
        name: ROOT_NAME,
        children: parts.map((_, index) => index + 1),
      },
      ...parts.map((name) => ({ name, mesh: 0 })),
    ],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };

  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (json.length % 4)) % 4;
  const jsonChunk = new Uint8Array(json.length + jsonPad);
  jsonChunk.fill(0x20);
  jsonChunk.set(json);

  const bin = new Uint8Array(positions.buffer);

  const total = 12 + 8 + jsonChunk.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);

  view.setUint32(0, 0x46_54_6c_67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonChunk.length, true);
  view.setUint32(16, 0x4e_4f_53_4a, true);
  out.set(jsonChunk, 20);
  view.setUint32(20 + jsonChunk.length, bin.length, true);
  view.setUint32(24 + jsonChunk.length, 0x00_4e_49_42, true);
  out.set(bin, 28 + jsonChunk.length);

  return out.buffer;
};

/** Wait for the background load and hand back the layers of the rig. */
const rigOf = async (
  dress?: <Kind extends Material>(material: Kind) => Kind
) => {
  const pikku = createBigfish(dress);
  const [frameGroup] = pikku.group.children;

  if (!(frameGroup instanceof Group)) {
    throw new TypeError("no frame");
  }

  const [body] = frameGroup.children;

  if (!(body instanceof Group)) {
    throw new TypeError("no body");
  }

  // The model arrives on a microtask, so give the loader a tick.
  await sleep(10);

  const [root] = body.children;

  if (!(root instanceof Group)) {
    throw new TypeError("model never arrived");
  }

  const joint = (name: string): Group => {
    const node = root.getObjectByName(name);

    if (!(node instanceof Group)) {
      throw new TypeError(`no joint for ${name}`);
    }

    return node;
  };

  const model = root.getObjectByName(ROOT_NAME);

  if (!(model instanceof Group)) {
    throw new TypeError("no model under the rig");
  }

  return { pikku, body, root, model, joint };
};

const withModel = async <T>(
  run: () => Promise<T>,
  model: () => ArrayBuffer = makeModel
): Promise<T> => {
  const originalFetch = globalThis.fetch;

  // SAFETY: the test replaces fetch with a stub returning the small model.
  globalThis.fetch = (() =>
    Promise.resolve(new Response(model()))) as typeof globalThis.fetch;

  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

describe("big-fish model rig", () => {
  it("turns the model to face +x, scales it to the island and leaves its feet on the ground", async () => {
    await withModel(async () => {
      const { root, model, body } = await rigOf();

      expect(root.rotation.y).toBeCloseTo(Math.PI / 2);
      // The model it was given is one unit tall, and is stood three high.
      expect(root.scale.y).toBeCloseTo(3);
      expect(root.position.y).toBeCloseTo(0);
      expect(model.position.y).toBe(0);
      expect(body.children).toHaveLength(1);
    });
  });

  it("hangs each part on a hinge of its own, split into a left and a right", async () => {
    await withModel(async () => {
      const { joint, model } = await rigOf();

      const leftLeg = joint("legLeft");
      const rightLeg = joint("legRight");
      const leftArm = joint("armLeft");
      const tail = joint("tail");

      expect(leftLeg.children).toHaveLength(1);
      expect(rightLeg.children).toHaveLength(1);
      expect(leftArm.children.length).toBeGreaterThan(0);
      expect(tail.children).toHaveLength(1);
      // What was hung on a hinge is no longer a child of the model itself.
      expect(model.getObjectByName("Stockings")).toBeUndefined();
    });
  });

  it("dresses every mesh in the model", async () => {
    await withModel(async () => {
      const dressed: Material[] = [];

      await rigOf((material) => {
        dressed.push(material);

        return material;
      });

      // Every mesh in the model is dressed; the phone takes two more coats.
      expect(dressed).toHaveLength(PARTS.length + 2);
    });
  });

  it("swings the legs in opposition and the arms with them while walking", async () => {
    await withModel(async () => {
      const { pikku, joint } = await rigOf();
      const leftLeg = joint("legLeft");
      const rightLeg = joint("legRight");
      const leftArm = joint("armLeft");
      const rightArm = joint("armRight");

      pikku.update({ stance: "walking", kind: "idle", slope: 0 }, 0.25, 0.25);

      expect(leftLeg.rotation.x).toBeGreaterThan(0);
      expect(rightLeg.rotation.x).toBeCloseTo(-leftLeg.rotation.x);
      expect(leftArm.rotation.x).toBeCloseTo(-leftLeg.rotation.x * 0.6);
      expect(rightArm.rotation.x).toBeCloseTo(leftLeg.rotation.x * 0.6);
    });
  });

  it("settles the limbs back to neutral when it stops walking", async () => {
    await withModel(async () => {
      const { pikku, joint } = await rigOf();
      const leftLeg = joint("legLeft");

      pikku.update({ stance: "walking", kind: "idle", slope: 0 }, 0.25, 0.25);

      expect(leftLeg.rotation.x).not.toBe(0);

      pikku.update({ stance: "standing", kind: "idle", slope: 0 }, 5, 0.016);

      expect(Math.abs(leftLeg.rotation.x)).toBeLessThan(0.05);
    });
  });

  it("bends the legs when sitting and sways the tail until it sleeps", async () => {
    await withModel(async () => {
      const { pikku, joint } = await rigOf();
      const leftLeg = joint("legLeft");
      const tail = joint("tail");

      pikku.update({ stance: "sat", kind: "idle", slope: 0 }, 2, 2);

      expect(leftLeg.rotation.x).toBeGreaterThan(0.5);

      pikku.update({ stance: "curled", kind: "idle", slope: 0 }, 4, 4);

      expect(tail.rotation.z).toBeCloseTo(0);
    });
  });

  it("leaves a hinge empty where the model has nothing on that side", async () => {
    // Only the right-hand triangles, and no tail at all.
    const oneSided = [0.5, 0, 0, 1, 0, 0, 0.75, 1, 0];

    const parts = PARTS.filter(
      (part) => part !== "Tail" && part !== "Arms" && part !== "Stockings"
    );

    await withModel(
      async () => {
        const { joint } = await rigOf();

        expect(joint("legLeft").children).toHaveLength(0);
        expect(joint("legRight").children).toHaveLength(0);
        expect(joint("tail").children).toHaveLength(0);
      },
      () => makeModel(parts, oneSided)
    );
  });

  it("nods with the head hinge, and leaves the body standing", async () => {
    await withModel(async () => {
      const { pikku, joint, model } = await rigOf();
      const head = joint("head");

      pikku.update({ stance: "standing", kind: "eat", slope: 0 }, 3, 3);

      expect(head.rotation.x).toBeGreaterThan(0);
      expect(model.rotation.x).toBe(0);
    });
  });
});
