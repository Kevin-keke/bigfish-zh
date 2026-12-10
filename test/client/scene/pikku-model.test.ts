import { describe, expect, it, mock } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { Group } from "three";
import type { MeshLambertMaterial } from "three";

mock.module("../../../src/client/scene/asset/da-fei-yu.glb?url", () => ({
  default: "/big-fish/da-fei-yu.glb",
}));

const { createBigfish } = await import("../../../src/client/scene/pikku.ts");

/** Named parts matching the joints the real model uses. */
const PARTS = [
  "shoe_-1",
  "sock_-1",
  "leg_-1",
  "shoe_1",
  "sock_1",
  "leg_1",
  "puff_sleeve_-1",
  "arm_-1",
  "hand_-1",
  "puff_sleeve_1",
  "arm_1",
  "hand_1",
  "whale_tail",
  "tail_1",
  "face",
] as const;

/**
 * Make a minimal GLB with one triangle per named part, so the async model
 * path and its moving joints can be exercised without the real asset.
 */
const makeModel = (): ArrayBuffer => {
  const gltf = {
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ componentType: 5126, type: "VEC3", count: 3, bufferView: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: PARTS.map((name) => ({ name, mesh: 0 })),
    scenes: [{ nodes: PARTS.map((_, index) => index) }],
    scene: 0,
  };

  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (json.length % 4)) % 4;
  const jsonChunk = new Uint8Array(json.length + jsonPad);
  jsonChunk.fill(0x20);
  jsonChunk.set(json);

  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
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
  dress?: (material: MeshLambertMaterial) => MeshLambertMaterial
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
    throw new TypeError("model never loaded");
  }

  const [upright] = root.children;

  if (!(upright instanceof Group)) {
    throw new TypeError("no upright layer");
  }

  const [model] = upright.children;

  if (!(model instanceof Group)) {
    throw new TypeError("no model layer");
  }

  const joint = (name: string): Group => {
    const node = model.getObjectByName(name);
    const parent = node?.parent;

    if (!(parent instanceof Group)) {
      throw new TypeError(`no joint for ${name}`);
    }

    return parent;
  };

  return { pikku, body, root, upright, model, joint };
};

const withModel = async <T>(run: () => Promise<T>): Promise<T> => {
  const originalFetch = globalThis.fetch;

  // SAFETY: the test replaces fetch with a stub returning the small model.
  globalThis.fetch = (() =>
    Promise.resolve(new Response(makeModel()))) as typeof globalThis.fetch;

  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
};

describe("big-fish model rig", () => {
  it("stands the Z-up model up, turns it to face +x and leaves its feet on the ground", async () => {
    await withModel(async () => {
      const { root, upright, model, body } = await rigOf();

      expect(root.rotation.y).toBeCloseTo(-Math.PI / 2);
      expect(upright.rotation.x).toBeCloseTo(-Math.PI / 2);
      expect(model.position.y).toBe(0);
      expect(body.children).toHaveLength(1);
    });
  });

  it("dresses every mesh in the model", async () => {
    await withModel(async () => {
      const dressed: MeshLambertMaterial[] = [];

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
      const leftLeg = joint("leg_-1");
      const rightLeg = joint("leg_1");
      const leftArm = joint("arm_-1");
      const rightArm = joint("arm_1");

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
      const leftLeg = joint("leg_-1");

      pikku.update({ stance: "walking", kind: "idle", slope: 0 }, 0.25, 0.25);

      expect(leftLeg.rotation.x).not.toBe(0);

      pikku.update({ stance: "standing", kind: "idle", slope: 0 }, 5, 0.016);

      expect(Math.abs(leftLeg.rotation.x)).toBeLessThan(0.05);
    });
  });

  it("bends the legs when sitting and sways the tail until it sleeps", async () => {
    await withModel(async () => {
      const { pikku, joint } = await rigOf();
      const leftLeg = joint("leg_-1");
      const tail = joint("whale_tail");

      pikku.update({ stance: "sat", kind: "idle", slope: 0 }, 2, 2);

      expect(leftLeg.rotation.x).toBeGreaterThan(0.5);

      pikku.update({ stance: "curled", kind: "idle", slope: 0 }, 4, 4);

      expect(tail.rotation.z).toBeCloseTo(0);
    });
  });
});
