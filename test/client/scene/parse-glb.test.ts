import { describe, expect, it, mock } from "bun:test";

import type { Group } from "three";
import {
  DoubleSide,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
} from "three";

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
  NORMAL?: number;
  TEXCOORD_0?: number;
  COLOR_0?: number;
}

interface PrimitiveSpec {
  attributes: AttributesSpec;
  indices?: number;
  material?: number;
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

interface MaterialSpec {
  alphaMode?: string;
  doubleSided?: boolean;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
    roughnessFactor?: number;
  };
}

interface GltfSpec {
  buffers: { byteLength: number }[];
  bufferViews: BufferViewSpec[];
  accessors: AccessorSpec[];
  meshes: MeshSpec[];
  nodes: NodeSpec[];
  scenes: SceneSpec[];
  scene: number;
  materials?: MaterialSpec[];
  textures?: { source?: number }[];
  images?: { mimeType?: string; bufferView?: number }[];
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
  scenes: SceneSpec[] = [{ nodes: [0] }],
  extra: Partial<Pick<GltfSpec, "materials" | "textures" | "images">> = {}
): GltfSpec => ({
  buffers: [{ byteLength: 512 }],
  bufferViews: views,
  accessors,
  meshes,
  nodes,
  scenes,
  scene: 0,
  ...extra,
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

/** The one mesh the small models below are built with. */
const firstMesh = (group: Group): Mesh => {
  const [node] = group.children;
  const mesh = node?.children[0];

  if (!(mesh instanceof Mesh)) {
    throw new TypeError("the model has no mesh");
  }

  return mesh;
};

/** The material the one mesh is painted with. */
const paintedBy = (group: Group): MeshStandardMaterial => {
  const { material } = firstMesh(group);

  if (!(material instanceof MeshStandardMaterial)) {
    throw new TypeError("the mesh is not painted with a standard material");
  }

  return material;
};

/**
 * One triangle with its own uvs, painted by whatever material, texture and
 * picture are given, so that the painting of a part can be tried on its own.
 */
const onePart = (
  extra: Partial<Pick<GltfSpec, "materials" | "textures" | "images">>,
  attributes?: AttributesSpec,
  material: number | undefined = 0
): ArrayBuffer => {
  const painted = attributes ?? { POSITION: 0 };
  const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const uv = floats([0, 0, 1, 0, 0, 1]);
  const bin = new Uint8Array(position.length + uv.length);

  bin.set(position, 0);
  bin.set(uv, position.length);

  const gltf = baseGltf(
    [
      { componentType: 5126, type: "VEC3", count: 3, bufferView: 0 },
      { componentType: 5126, type: "VEC2", count: 3, bufferView: 1 },
    ],
    [
      { buffer: 0, byteOffset: 0, byteLength: position.length },
      { buffer: 0, byteOffset: position.length, byteLength: uv.length },
    ],
    [{ primitives: [{ attributes: painted, material }] }],
    [{ name: "part", mesh: 0 }],
    [{ nodes: [0] }],
    extra
  );

  return makeGlb(gltf, bin);
};

/** A model whose one part is painted with a picture carried on the part. */
const paintedPart = (): ArrayBuffer =>
  onePart({
    images: [{ bufferView: 1, mimeType: "image/png" }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
  });

describe("the paint on a GLB", () => {
  it("takes its colour, sides and see-through-ness from the material", () => {
    const gltf = onePart({
      materials: [
        {
          alphaMode: "BLEND",
          doubleSided: true,
          pbrMetallicRoughness: {
            baseColorFactor: [0.2, 0.4, 0.6, 0.5],
            roughnessFactor: 0.3,
          },
        },
      ],
    });

    const paint = paintedBy(parseGlb(gltf).group);

    expect(paint.color.r).toBeCloseTo(0.2);
    expect(paint.side).toBe(DoubleSide);
    expect(paint.transparent).toBe(true);
    expect(paint.opacity).toBeCloseTo(0.5);
    expect(paint.roughness).toBeCloseTo(0.3);
  });

  it("keeps the uvs a part is painted by", () => {
    const gltf = onePart({}, { POSITION: 0, TEXCOORD_0: 1 }, undefined);

    expect(
      firstMesh(parseGlb(gltf).group).geometry.getAttribute("uv").count
    ).toBe(3);
  });

  it("keeps the normals a part is lit by", () => {
    const position = floats([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const normal = floats([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const bin = new Uint8Array(position.length + normal.length);

    bin.set(position, 0);
    bin.set(normal, position.length);

    const gltf = baseGltf(
      [
        { componentType: 5126, type: "VEC3", count: 3, bufferView: 0 },
        { componentType: 5126, type: "VEC3", count: 3, bufferView: 1 },
      ],
      [
        { buffer: 0, byteOffset: 0, byteLength: position.length },
        { buffer: 0, byteOffset: position.length, byteLength: normal.length },
      ],
      [
        {
          primitives: [
            { attributes: { NORMAL: 1, POSITION: 0 }, material: undefined },
          ],
        },
      ],
      [{ name: "lit", mesh: 0 }]
    );

    const mesh = firstMesh(parseGlb(makeGlb(gltf, bin)).group);

    expect(mesh.geometry.getAttribute("normal").count).toBe(3);
  });

  it("hangs the picture the model carries on its material", async () => {
    const picture = new Texture();
    const decode = mock(() => Promise.resolve(picture));

    const { group, ready } = parseGlb(paintedPart(), decode);

    await ready;

    expect(paintedBy(group).map).toBe(picture);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it("keeps the flat colour when a picture cannot be made", async () => {
    const decode = mock(() => Promise.resolve(null));

    const { group, ready } = parseGlb(paintedPart(), decode);

    await ready;

    expect(paintedBy(group).map).toBeNull();
  });

  it("keeps the flat colour when the picture is not all there", async () => {
    const decode = mock(() => Promise.resolve(new Texture()));

    const missing: Partial<Pick<GltfSpec, "images" | "textures">>[] = [
      // A texture that names no picture.
      { textures: [{}] },
      // A picture that is not held anywhere in the body.
      { images: [{}], textures: [{ source: 0 }] },
      // A picture held in a view the document does not have.
      { images: [{ bufferView: 99 }], textures: [{ source: 0 }] },
    ];

    const maps = await Promise.all(
      missing.map(async (extra) => {
        const { group, ready } = parseGlb(
          onePart({
            ...extra,
            materials: [
              { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
            ],
          }),
          decode
        );

        await ready;

        return paintedBy(group).map;
      })
    );

    expect(maps).toStrictEqual([null, null, null]);

    expect(decode).not.toHaveBeenCalled();
  });

  it("decodes a picture with the browser, where it has a decoder of its own", async () => {
    const decoded = mock(() => Promise.resolve({ height: 1, width: 1 }));

    Object.defineProperty(globalThis, "createImageBitmap", {
      configurable: true,
      value: decoded,
      writable: true,
    });

    try {
      const { group, ready } = parseGlb(paintedPart());

      await ready;

      const paint = paintedBy(group);

      // glTF's pictures already have their corner where the material wants it.
      expect(paint.map?.flipY).toBe(false);
      expect(paint.map?.colorSpace).toBe(SRGBColorSpace);
      expect(decoded).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(globalThis, "createImageBitmap");
    }
  });

  it("keeps the flat colour where the browser has no decoder", async () => {
    expect("createImageBitmap" in globalThis).toBe(false);

    const { group, ready } = parseGlb(paintedPart());

    await ready;

    expect(paintedBy(group).map).toBeNull();
  });
});
