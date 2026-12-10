import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Matrix4,
} from "three";

/**
 * A tiny, synchronous GLB reader for the big-fish model.
 *
 * The model was produced by `trimesh` and contains only `POSITION` and
 * `COLOR_0` vertex data: no textures, no skins, no animation. Reading it
 * synchronously keeps `createBigfish` a plain function, so nothing upstream
 * has to learn to await a loader.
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
    COLOR_0?: number;
    [key: string]: number | undefined;
  };
  indices?: number;
}

interface GlbMesh {
  primitives: Primitive[];
}

interface GlbScene {
  nodes?: number[];
}

interface Gltf {
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: BufferView[];
  accessors: Accessor[];
  meshes: GlbMesh[];
  nodes: GlbNode[];
  scenes: GlbScene[];
  scene?: number;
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
}

/**
 * Read a GLB file's bytes into a Three.js scene graph, applying each node's
 * transform. Every primitive becomes a mesh coloured by its vertex `COLOR_0`.
 */
export const parseGlb = (bytes: ArrayBuffer): LoadedGlb => {
  const { json, bin } = readChunks(new Uint8Array(bytes));

  const root = new Group();

  const buildNode = (nodeIndex: number, parent: Group): void => {
    // SAFETY: scene and child indices reference nodes in this document.
    const node = json.nodes[nodeIndex] as GlbNode;
    const group = applyNode(node, parent);

    if (node.mesh !== undefined) {
      // SAFETY: node.mesh references a mesh defined in this document.
      const meshDef = json.meshes[node.mesh] as GlbMesh;

      for (const primitive of meshDef.primitives) {
        const geometry = new BufferGeometry();

        // SAFETY: POSITION is always a VEC3 of FLOAT, per the glTF spec.
        const position = buildAccessorArray(
          json,
          bin,
          primitive.attributes.POSITION
        ) as Float32Array;

        geometry.setAttribute("position", new BufferAttribute(position, 3));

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

        geometry.computeVertexNormals();

        const material = new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.9,
          metalness: 0,
        });

        const mesh = new Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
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

  return { group: root };
};
