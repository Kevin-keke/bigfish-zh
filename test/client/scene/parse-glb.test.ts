import { describe, expect, it } from "bun:test";

import { Mesh, MeshStandardMaterial } from "three";

import { parseGlb } from "../../../src/client/scene/parse-glb.ts";

interface AccessorSpec {
  componentType: number;
  type: string;
  count: number;
  byteOffset?: number;
  bufferView?: number;
}

interface BufferViewSpec {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
}

interface AttributesSpec {
  POSITION: number;
  COLOR_0?: number;
}

interface PrimitiveSpec {
  attributes: AttributesSpec;
  indices?: number;
}

interface MeshSpec {
  primitives: PrimitiveSpec[];
}

interface NodeSpec {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface SceneSpec {
  nodes?: number[];
}

interface GltfSpec {
  buffers: { byteLength: number }[];
  bufferViews: BufferViewSpec[];
  accessors: AccessorSpec[];
  meshes: MeshSpec[];
  nodes: NodeSpec[];
  scenes: SceneSpec[];
  scene: number;
}

/**
 * Build a small but valid GLB from a glTF document and its binary body. The
 * parser under test only reads the JSON and BIN chunks that trimesh writes,
 * so this keeps everything else at the minimum the format asks for.
 */
const makeGlb = (gltf: GltfSpec, bin: Uint8Array): ArrayBuffer => {
  const json = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (json.length % 4)) % 4;
  const binPad = (4 - (bin.length % 4)) % 4;
  const jsonChunk = new Uint8Array(json.length + jsonPad);
  jsonChunk.fill(0x20);
  jsonChunk.set(json);

  const binChunk = new Uint8Array(bin.length + binPad);
  binChunk.set(bin);

  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);

  view.setUint32(0, 0x46_54_6c_67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);

  view.setUint32(12, jsonChunk.length, true);
  view.setUint32(16, 0x4e_4f_53_4a, true);
  out.set(jsonChunk, 20);

  const binAt = 20 + jsonChunk.length;
  view.setUint32(binAt, binChunk.length, true);
  view.setUint32(binAt + 4, 0x00_4e_49_42, true);
  out.set(binChunk, binAt + 8);

  return out.buffer;
};

const baseGltf = (
  accessors: AccessorSpec[],
  views: BufferViewSpec[],
  meshes: MeshSpec[],
  nodes: NodeSpec[],
  scenes: SceneSpec[] = [{ nodes: [0] }]
): GltfSpec => ({
  buffers: [{ byteLength: 512 }],
  bufferViews: views,
  accessors,
  meshes,
  nodes,
  scenes,
  scene: 0,
});

const floats = (values: number[]): Uint8Array => {
  const out = new Uint8Array(values.length * 4);
  const view = new DataView(out.buffer);

  for (const [index, value] of values.entries()) {
    view.setFloat32(index * 4, value, true);
  }

  return out;
};

describe("the GLB reader", () => {
  it("refuses bytes that are not a GLB", () => {
    const bad = new Uint8Array(20);
    new DataView(bad.buffer).setUint32(0, 0xde_ad_be_ef, true);

    expect(() => parseGlb(bad.buffer)).toThrow("Not a GLB file");
  });

  it("refuses a GLB with no JSON chunk", () => {
    const out = new Uint8Array(12 + 8);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x46_54_6c_67, true);
    view.setUint32(8, out.length, true);
    view.setUint32(12, 0, true);
    view.setUint32(16, 0x00_4e_49_42, true);

    expect(() => parseGlb(out.buffer)).toThrow("GLB has no JSON chunk");
  });

  it("reads a triangle with positions, colours and indices", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const colour = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255,
    ]);

    const indices = new Uint8Array([0, 1, 2]);

    const bin = new Uint8Array(
      position.length + colour.length + indices.length
    );

    bin.set(position, 0);
    bin.set(colour, position.length);
    bin.set(indices, position.length + colour.length);

    const gltf = baseGltf(
      [
        { componentType: 5126, type: "VEC3", count: 3, bufferView: 0 },
        {
          componentType: 5121,
          type: "VEC4",
          count: 3,
          bufferView: 1,
        },
        {
          componentType: 5121,
          type: "SCALAR",
          count: 3,
          bufferView: 2,
        },
      ],
      [
        { buffer: 0, byteOffset: 0, byteLength: position.length },
        {
          buffer: 0,
          byteOffset: position.length,
          byteLength: colour.length,
        },
        {
          buffer: 0,
          byteOffset: position.length + colour.length,
          byteLength: indices.length,
        },
      ],
      [
        {
          primitives: [
            {
              attributes: { POSITION: 0, COLOR_0: 1 },
              indices: 2,
            },
          ],
        },
      ],
      [{ name: "triangle", mesh: 0 }]
    );

    const { group } = parseGlb(makeGlb(gltf, bin));
    const [node] = group.children;
    const mesh = node?.children[0];

    expect(node?.name).toBe("triangle");
    expect(mesh).toBeInstanceOf(Mesh);

    // SAFETY: the instanceof assertion above establishes that this is a Mesh.
    expect((mesh as Mesh).material).toBeInstanceOf(MeshStandardMaterial);

    // SAFETY: the instanceof assertion above establishes that this is a Mesh.
    const { geometry } = mesh as Mesh;

    expect(geometry.getAttribute("position").count).toBe(3);
    expect(geometry.getAttribute("color").count).toBe(3);
    expect(geometry.getIndex()?.count).toBe(3);
  });

  it("reads a mesh with no colour and no indices", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [{ componentType: 5126, type: "VEC3", count: 3, bufferView: 0 }],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [{ name: "bare", mesh: 0 }]
    );

    const { group } = parseGlb(makeGlb(gltf, position));

    // SAFETY: the minimal GLB above defines one mesh under the scene node.
    const mesh = group.children[0]?.children[0] as Mesh;

    expect(mesh.geometry.getAttribute("color")).toBeUndefined();
    expect(mesh.geometry.getIndex()).toBeNull();
  });

  it("applies a node matrix", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [{ componentType: 5126, type: "VEC3", count: 3, bufferView: 0 }],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [
        {
          name: "shifted",
          mesh: 0,
          matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1],
        },
      ]
    );

    const { group } = parseGlb(makeGlb(gltf, position));

    expect(group.children[0]?.position.x).toBe(5);
    expect(group.children[0]?.position.y).toBe(6);
    expect(group.children[0]?.position.z).toBe(7);
  });

  it("applies translation, rotation and scale, and visits children", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [{ componentType: 5126, type: "VEC3", count: 3, bufferView: 0 }],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [
        {
          name: "parent",
          translation: [1, 2, 3],
          rotation: [0, 0, 0, 1],
          scale: [2, 2, 2],
          children: [1],
        },
        { name: "child", mesh: 0 },
      ]
    );

    const { group } = parseGlb(makeGlb(gltf, position));
    const [parent] = group.children;
    const child = parent?.children[0];

    expect(parent?.position.x).toBe(1);
    expect(parent?.scale.x).toBe(2);
    expect(parent?.quaternion.w).toBe(1);
    expect(child?.name).toBe("child");
  });

  it("reads every supported index component type", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const cases: { componentType: number; bytes: Uint8Array }[] = [
      { componentType: 5123, bytes: new Uint8Array([0, 0, 1, 0, 2, 0, 0, 0]) },
      { componentType: 5122, bytes: new Uint8Array([0, 0, 1, 0, 2, 0]) },
      {
        componentType: 5125,
        bytes: new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]),
      },
    ];

    for (const { componentType, bytes } of cases) {
      const bin = new Uint8Array(position.length + bytes.length);
      bin.set(position, 0);
      bin.set(bytes, position.length);

      const gltf = baseGltf(
        [
          { componentType: 5126, type: "VEC3", count: 3, bufferView: 0 },
          { componentType, type: "SCALAR", count: 3, bufferView: 1 },
        ],
        [
          { buffer: 0, byteOffset: 0, byteLength: position.length },
          {
            buffer: 0,
            byteOffset: position.length,
            byteLength: bytes.length,
          },
        ],
        [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        [{ mesh: 0 }]
      );

      const { group } = parseGlb(makeGlb(gltf, bin));

      // SAFETY: the minimal GLB above defines one mesh under the scene node.
      const mesh = group.children[0]?.children[0] as Mesh;

      expect(mesh.geometry.getIndex()?.count).toBe(3);
    }
  });

  it("honours accessor byte offsets", () => {
    const position = floats([9, 9, 9, 0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [
        {
          componentType: 5126,
          type: "VEC3",
          count: 3,
          byteOffset: 12,
          bufferView: 0,
        },
      ],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [{ mesh: 0 }]
    );

    const { group } = parseGlb(makeGlb(gltf, position));

    // SAFETY: the minimal GLB above defines one mesh under the scene node.
    const mesh = group.children[0]?.children[0] as Mesh;

    expect(mesh.geometry.getAttribute("position").getX(0)).toBe(0);
  });

  it("refuses an unsupported component type", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [{ componentType: 9999, type: "VEC3", count: 3, bufferView: 0 }],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [{ mesh: 0 }]
    );

    expect(() => parseGlb(makeGlb(gltf, position))).toThrow(
      "Unsupported accessor componentType 9999"
    );
  });

  it("refuses a component type with no array reader", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);

    const gltf = baseGltf(
      [{ componentType: 5120, type: "VEC3", count: 3, bufferView: 0 }],
      [{ buffer: 0, byteOffset: 0, byteLength: position.length }],
      [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      [{ mesh: 0 }]
    );

    expect(() => parseGlb(makeGlb(gltf, position))).toThrow(
      "Unsupported accessor componentType 5120"
    );
  });
});
