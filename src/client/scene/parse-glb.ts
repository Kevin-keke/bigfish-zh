import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Matrix4,
  SRGBColorSpace,
} from "three";
import type { Material, Texture } from "three";

/**
 * A tiny GLB reader for the creature's model.
 *
 * The model is a hand-made one: no skins and no animation, which is why it can
 * be read without a loader of its own. It is kept in step with the two models
 * it has been given: the first carried only `POSITION` and `COLOR_0` vertex
 * data, the second is painted with the pictures inside it, so `NORMAL`,
 * `TEXCOORD_0` and the `KHR`-free parts of the material list are read too.
 *
 * Reading the meshes stays synchronous, so `createBigfish` is still a plain
 * function. The pictures are the one thing that has to be decoded by the
 * browser, and they come back later through `ready`.
 */

interface Accessor {
  componentType: number;
  type: string;
  count: number;
  byteOffset?: number;
  bufferView?: number;
}

interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
}

interface GlbNode {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

interface Primitive {
  attributes: {
    POSITION: number;
    NORMAL?: number;
    TEXCOORD_0?: number;
    COLOR_0?: number;
    [key: string]: number | undefined;
  };
  indices?: number;
  material?: number;
}

interface GlbMesh {
  name?: string;
  primitives: Primitive[];
}

interface GlbScene {
  nodes?: number[];
}

/** The parts of a glTF material this reader keeps: its colour and its picture. */
interface GlbMaterial {
  name?: string;
  alphaMode?: string;
  doubleSided?: boolean;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
    metallicFactor?: number;
    roughnessFactor?: number;
  };
}

interface GlbTexture {
  source?: number;
}

interface GlbImage {
  name?: string;
  mimeType?: string;
  bufferView?: number;
}

interface Gltf {
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: BufferView[];
  accessors: Accessor[];
  meshes: GlbMesh[];
  nodes: GlbNode[];
  scenes: GlbScene[];
  scene?: number;
  materials?: GlbMaterial[];
  textures?: GlbTexture[];
  images?: GlbImage[];
}

/** The byte width of each glTF accessor component type. */
const COMPONENT_SIZES = {
  5120: 1,
  5121: 1,
  5122: 2,
  5123: 2,
  5125: 4,
  5126: 4,
} satisfies Record<number, number>;

/** How many scalars each glTF accessor type carries. */
const COMPONENT_COUNT = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
} satisfies Record<string, number>;

interface Chunks {
  json: Gltf;
  bin: Uint8Array;
}

const readChunks = (data: Uint8Array<ArrayBuffer>): Chunks => {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

  const magic = view.getUint32(0, true);

  if (magic !== 0x46_54_6c_67) {
    throw new Error("Not a GLB file (bad magic)");
  }

  const totalLength = view.getUint32(8, true);
  let offset = 12;
  let json: Gltf | null = null;
  let bin = new Uint8Array(0);

  while (offset < totalLength) {
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const chunk = data.subarray(offset + 8, offset + 8 + chunkLength);

    if (chunkType === 0x4e_4f_53_4a) {
      // SAFETY: the JSON chunk of a GLB is always a well-formed glTF object.
      json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
    } else if (chunkType === 0x00_4e_49_42) {
      bin = chunk;
    }

    offset += 8 + chunkLength;
  }

  if (!json) {
    throw new Error("GLB has no JSON chunk");
  }

  return { json, bin };
};

const componentSize = (componentType: number): number => {
  // SAFETY: componentType is one of the glTF component types in this table.
  const size = COMPONENT_SIZES[componentType as keyof typeof COMPONENT_SIZES];

  if (!size) {
    throw new Error(`Unsupported accessor componentType ${componentType}`);
  }

  return size;
};

type AccessorArray =
  | Float32Array
  | Uint8Array
  | Uint16Array
  | Uint32Array
  | Int16Array;

const buildAccessorArray = (
  gltf: Gltf,
  bin: Uint8Array,
  accessorIndex: number
): AccessorArray => {
  // SAFETY: accessor indices come from valid glTF accessor references.
  const accessor = gltf.accessors[accessorIndex] as Accessor;

  // SAFETY: accessor.bufferView resolves to a view in this document.
  const view = gltf.bufferViews[accessor.bufferView ?? -1] as BufferView;

  // SAFETY: accessor.type is one of the glTF accessor types in this table.
  const count =
    accessor.count *
    (COMPONENT_COUNT[accessor.type as keyof typeof COMPONENT_COUNT] ?? 1);

  const size = componentSize(accessor.componentType);
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);

  const source = bin.subarray(start, start + count * size);

  switch (accessor.componentType) {
    case 5126: {
      return new Float32Array(
        source.buffer.slice(
          source.byteOffset,
          source.byteOffset + source.byteLength
        )
      );
    }

    case 5121: {
      return new Uint8Array(
        source.buffer.slice(
          source.byteOffset,
          source.byteOffset + source.byteLength
        )
      );
    }

    case 5123: {
      const raw = new Uint8Array(
        source.buffer.slice(
          source.byteOffset,
          source.byteOffset + source.byteLength
        )
      );

      return new Uint16Array(raw.buffer);
    }

    case 5125: {
      const raw = new Uint8Array(
        source.buffer.slice(
          source.byteOffset,
          source.byteOffset + source.byteLength
        )
      );

      return new Uint32Array(raw.buffer);
    }

    case 5122: {
      const raw = new Uint8Array(
        source.buffer.slice(
          source.byteOffset,
          source.byteOffset + source.byteLength
        )
      );

      return new Int16Array(raw.buffer);
    }

    default: {
      throw new Error(
        `Unsupported accessor componentType ${accessor.componentType}`
      );
    }
  }
};

/** The bytes of one picture the model carries, and what kind it is. */
interface Picture {
  bytes: Uint8Array;
  mime: string;
}

const pictureFor = (
  gltf: Gltf,
  bin: Uint8Array,
  index: number
): Picture | null => {
  const texture = gltf.textures?.[index];

  if (texture?.source === undefined) {
    return null;
  }

  const image = gltf.images?.[texture.source];

  if (image?.bufferView === undefined) {
    return null;
  }

  const view = gltf.bufferViews[image.bufferView];

  if (!view) {
    return null;
  }

  const start = view.byteOffset ?? 0;

  return {
    bytes: bin.subarray(start, start + view.byteLength),
    mime: image.mimeType ?? "image/png",
  };
};

/** Whether this browser can turn bytes into a picture on its own. */
const canDecode = (): boolean => "createImageBitmap" in globalThis;

/**
 * Turn one picture into something a material can be painted with. A browser
 * without `createImageBitmap` gets nothing, and the material keeps the flat
 * colour it was given, rather than the whole model failing to arrive.
 */
const decodeTexture = async (picture: Picture): Promise<Texture | null> => {
  if (!canDecode()) {
    return null;
  }

  const bitmap = await createImageBitmap(
    new Blob([new Uint8Array(picture.bytes)], { type: picture.mime })
  );

  const texture = new CanvasTexture(bitmap);

  // The model's pictures are painted for glTF's own corner, and are already
  // in the colours the eye expects, so no turn and no second conversion.
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;

  return texture;
};

/** What turns one picture into a texture. Given, so tests need no browser. */
export type Decoder = (picture: Picture) => Promise<Texture | null>;

/**
 * A material for one of the model's parts. The pictures are the model's own,
 * so the colours come from them; a part painted in a flat colour says so with
 * `baseColorFactor`. Metalness is left off: there is no sky or sea reflected
 * in the shader, and metal with nothing to reflect comes out black.
 */
const materialFor = (
  gltf: Gltf,
  index: number | undefined,
  pending: Wanted[]
): Material => {
  if (index === undefined) {
    return new MeshStandardMaterial({
      metalness: 0,
      roughness: 0.9,
      vertexColors: true,
    });
  }

  const said = gltf.materials?.[index];
  const painted = said?.pbrMetallicRoughness;
  const colour = painted?.baseColorFactor ?? [1, 1, 1, 1];

  const material = new MeshStandardMaterial({
    // The factors are linear, which is the space the shader works in.
    color: new Color(colour[0] ?? 1, colour[1] ?? 1, colour[2] ?? 1),
    metalness: 0,
    opacity: colour[3] ?? 1,
    roughness: painted?.roughnessFactor ?? 0.9,
    side: said?.doubleSided ? DoubleSide : FrontSide,
    transparent: said?.alphaMode === "BLEND",
    vertexColors: false,
  });

  if (painted?.baseColorTexture) {
    pending.push({ material, texture: painted.baseColorTexture.index });
  }

  return material;
};

/** A material still waiting for the picture it is painted with. */
interface Wanted {
  material: MeshStandardMaterial;
  texture: number;
}

/** The numbers of a float accessor, which is what a position or a normal is. */
const floatsAt = (
  gltf: Gltf,
  bin: Uint8Array,
  accessorIndex: number
): Float32Array =>
  // SAFETY: POSITION, NORMAL and TEXCOORD_0 are FLOAT accessors in glTF, and
  // the reader only asks for this of those three.
  buildAccessorArray(gltf, bin, accessorIndex) as Float32Array;

const NODE_MATRIX = new Matrix4();

const applyNode = (node: GlbNode, parent: Group): Group => {
  const group = new Group();
  group.name = node.name ?? "";

  if (node.matrix) {
    NODE_MATRIX.fromArray(node.matrix);
    group.applyMatrix4(NODE_MATRIX);
  } else {
    if (node.translation) {
      group.position.fromArray(node.translation);
    }

    if (node.rotation) {
      group.quaternion.fromArray(node.rotation);
    }

    if (node.scale) {
      group.scale.fromArray(node.scale);
    }
  }

  parent.add(group);

  return group;
};

export interface LoadedGlb {
  /** The root group, holding every mesh, already transformed into place. */
  group: Group;
  /** Resolves once every picture the model is painted with has been read. */
  ready: Promise<void>;
}

/**
 * Read a GLB file's bytes into a Three.js scene graph, applying each node's
 * transform. Every primitive becomes a mesh of its own, painted by its
 * material's picture or its vertex colours.
 */
export const parseGlb = (
  bytes: ArrayBuffer,
  decode: Decoder = decodeTexture
): LoadedGlb => {
  const { json, bin } = readChunks(new Uint8Array(bytes));

  const root = new Group();
  const pending: Wanted[] = [];

  const buildNode = (nodeIndex: number, parent: Group): void => {
    // SAFETY: scene and child indices reference nodes in this document.
    const node = json.nodes[nodeIndex] as GlbNode;
    const group = applyNode(node, parent);

    if (node.mesh !== undefined) {
      // SAFETY: node.mesh references a mesh defined in this document.
      const meshDef = json.meshes[node.mesh] as GlbMesh;

      for (const primitive of meshDef.primitives) {
        const geometry = new BufferGeometry();

        const position = floatsAt(json, bin, primitive.attributes.POSITION);

        geometry.setAttribute("position", new BufferAttribute(position, 3));

        if (primitive.attributes.NORMAL !== undefined) {
          const normal = floatsAt(json, bin, primitive.attributes.NORMAL);

          geometry.setAttribute("normal", new BufferAttribute(normal, 3));
        }

        if (primitive.attributes.TEXCOORD_0 !== undefined) {
          const uv = floatsAt(json, bin, primitive.attributes.TEXCOORD_0);

          geometry.setAttribute("uv", new BufferAttribute(uv, 2));
        }

        if (primitive.attributes.COLOR_0 !== undefined) {
          const colour = buildAccessorArray(
            json,
            bin,
            primitive.attributes.COLOR_0
          );

          geometry.setAttribute("color", new BufferAttribute(colour, 4, true));
        }

        if (primitive.indices !== undefined) {
          const indices = buildAccessorArray(json, bin, primitive.indices);

          geometry.setIndex(new BufferAttribute(indices, 1));
        }

        if (primitive.attributes.NORMAL === undefined) {
          geometry.computeVertexNormals();
        }

        const mesh = new Mesh(
          geometry,
          materialFor(json, primitive.material, pending)
        );

        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.name = meshDef.name ?? "";
        group.add(mesh);
      }
    }

    for (const child of node.children ?? []) {
      buildNode(child, group);
    }
  };

  // SAFETY: scene indices reference a scene in this document.
  const scene = json.scenes[json.scene ?? 0] as GlbScene;

  for (const nodeIndex of scene.nodes ?? []) {
    buildNode(nodeIndex, root);
  }

  const ready = (async (): Promise<void> => {
    await Promise.all(
      pending.map(async ({ material, texture }) => {
        const picture = pictureFor(json, bin, texture);

        if (!picture) {
          return;
        }

        const painted = await decode(picture);

        if (painted) {
          material.map = painted;
          material.needsUpdate = true;
        }
      })
    );
  })();

  return { group: root, ready };
};
