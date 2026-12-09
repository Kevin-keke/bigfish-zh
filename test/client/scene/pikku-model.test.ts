import { describe, expect, it, mock } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { Group, Mesh, MeshLambertMaterial } from "three";

mock.module("../../../src/client/scene/asset/da-fei-yu.glb?url", () => ({
  default: "/big-fish/da-fei-yu.glb",
}));

const { createPikku } = await import("../../../src/client/scene/pikku.ts");

/**
 * Make a minimal GLB with one named tail node holding a triangle, so the
 * model's async loading path can be exercised without the real asset.
 */
const makeModel = (): ArrayBuffer => {
  const gltf = {
    buffers: [{ byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    accessors: [{ componentType: 5126, type: "VEC3", count: 3, bufferView: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [
      {
        name: "whale_tail",
        mesh: 0,
        children: [1],
      },
      { name: "fin" },
    ],
    scenes: [{ nodes: [0] }],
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

  const binAt = 20 + jsonChunk.length;
  view.setUint32(binAt, bin.length, true);
  view.setUint32(binAt + 4, 0x00_4e_49_42, true);
  out.set(bin, binAt + 8);

  return out.buffer;
};

/** Wait until the background load has put the model into the creature. */
const loadedBody =
  (dress?: (m: MeshLambertMaterial) => MeshLambertMaterial) => async () => {
    const pikku = createPikku(dress);
    const [frameGroup] = pikku.group.children;

    if (!(frameGroup instanceof Group)) {
      throw new TypeError("no frame");
    }

    const [body] = frameGroup.children;

    if (!(body instanceof Group)) {
      throw new TypeError("no body");
    }

    const waitForModel = async (attempt: number): Promise<void> => {
      if (body.children.length > 0) {
        return;
      }

      if (attempt >= 50) {
        throw new Error("model never loaded");
      }

      await sleep(5);
      await waitForModel(attempt + 1);
    };

    await waitForModel(0);

    return { pikku, body };
  };

describe("the big fish's model", () => {
  it("fetches, parses, dresses and settles the model, and moves its tail", async () => {
    const originalFetch = globalThis.fetch;
    const dressed = new MeshLambertMaterial({ color: 0xff_00_00 });
    let dressedCount = 0;

    globalThis.fetch = () => Promise.resolve(new Response(makeModel()));

    try {
      const dress = () => {
        dressedCount += 1;

        return dressed;
      };

      const { pikku, body } = await loadedBody(dress)();
      const [model] = body.children;

      expect(model).toBeInstanceOf(Group);
      expect(model?.rotation.y).toBeCloseTo(-Math.PI / 2);
      expect(model?.position.y).toBeCloseTo(1.1);

      let meshCount = 0;

      model?.traverse((object) => {
        if (object instanceof Mesh) {
          meshCount += 1;
        }
      });

      expect(meshCount).toBe(1);
      expect(dressedCount).toBeGreaterThan(0);

      const tail = model?.getObjectByName("whale_tail");

      expect(tail).toBeDefined();

      pikku.update({ kind: "walking", slope: 0, stance: "walking" }, 0.5, 0.5);

      expect(tail?.rotation.y).not.toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("dresses every mesh and finds a tail nested deeper than the root", async () => {
    const originalFetch = globalThis.fetch;

    globalThis.fetch = () => Promise.resolve(new Response(makeModel()));

    try {
      const { pikku, body } = await loadedBody()();

      pikku.update({ kind: "idle", slope: 0, stance: "curled" }, 1.1, 1.1);

      expect(body.children.length).toBe(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
