import type { Material, Object3D } from "three";
import { Box3, Group, Mesh, MeshLambertMaterial } from "three";

import type { ActivityKind } from "../../world/activities.ts";
import modelUrl from "./asset/mira.glb?url";
import { beam, box, createForm, toGeometry } from "./kit.ts";
import { TAU, approach, mix, smoothstep } from "./maths.ts";
import { CHARRED, IRON, SCREEN, SCREEN_TEXT } from "./palette.ts";
import { parseGlb } from "./parse-glb.ts";
import type { LoadedGlb } from "./parse-glb.ts";

/**
 * The big fish, drawn from a hand-made GLB model instead of being built out
 * of plain geometry. The model is a whale-girl in a maid dress: a bell skirt
 * and sash, a blouse with puff sleeves, stockings, a whale tail behind, a
 * portrait face, and long hair with fin ears. It is painted with the pictures
 * it carries, and has no bones or animation of its own, so the pose system
 * below still moves it: the head nods and turns on its own hinge, and the legs
 * and arms swing from the hips and shoulders.
 */

/** How much smaller than the model's own size the big fish is drawn. */
export const PIKKU_SIZE = 0.5;

/**
 * How tall the model is stood in its own space, before `PIKKU_SIZE`. The
 * models Bigfish has worn have come at quite different sizes, so the model is
 * measured and scaled to this rather than each one having its own figure.
 */
const TALL = 3;

/** Where the head turns: the top of the neck, in the model's own space. */
const NECK = [0, 0.175, 0] as const;

/** Where each leg and arm swings from, in the model's own space. */
const HIP = [0.012, 0.1, 0] as const;
const SHOULDER = [0.043, 0.166, 0] as const;

/** Where the tail joins the body, in the model's own space. */
const TAIL_ROOT = [0.01, 0.105, -0.005] as const;

/** The parts that turn with the head. */
const HEADS = [
  "Portrait",
  "Hair - crown",
  "Hair - waves",
  "Fin ears",
  "Hair - fringe",
  "Lace and clip",
];

/** The parts that come in a left and a right, modelled as one piece each. */
const LEGS = ["Stockings"];
const ARMS = ["Arms", "Right hand", "Left hand"];

/** The parts that swing behind the creature. */
const TAILS = ["Tail"];

export type Stance = "walking" | "standing" | "sat" | "curled";

/** Fetch and parse the model, or hand back nothing when it cannot be read. */
const loadModel = async (): Promise<LoadedGlb | null> => {
  try {
    const response = await fetch(modelUrl);
    const bytes = await response.arrayBuffer();

    return parseGlb(bytes);
  } catch {
    return null;
  }
};

/** The moving parts of the creature, each a hinge at the joint it turns on. */
interface ModelRig {
  root: Group;
  head: Group;
  legLeft: Group;
  legRight: Group;
  armLeft: Group;
  armRight: Group;
  tail: Group;
}

/** The two sides of the model's own middle, as the model counts them. */
const LEFT = -1;
const RIGHT = 1;

/** A hinge at a joint, before anything is hung from it. */
const joint = (
  name: string,
  pivot: readonly [number, number, number],
  side = 0
): Group => {
  const hinge = new Group();

  hinge.name = name;
  hinge.position.set(
    side === 0 ? pivot[0] : Math.abs(pivot[0]) * side,
    pivot[1],
    pivot[2]
  );

  return hinge;
};

/**
 * The hinges the creature turns on, made before the model has arrived: the
 * pose then has somewhere to go from the first frame, and a model that never
 * arrives leaves a creature that still stands and breathes rather than none.
 */
const makeRig = (): ModelRig => {
  const root = new Group();

  root.name = "model";
  // The model is built facing +z, and the island faces its creatures +x.
  root.rotation.y = Math.PI / 2;

  const rig: ModelRig = {
    armLeft: joint("armLeft", SHOULDER, LEFT),
    armRight: joint("armRight", SHOULDER, RIGHT),
    head: joint("head", NECK),
    legLeft: joint("legLeft", HIP, LEFT),
    legRight: joint("legRight", HIP, RIGHT),
    root,
    tail: joint("tail", TAIL_ROOT),
  };

  root.add(
    rig.head,
    rig.legLeft,
    rig.legRight,
    rig.armLeft,
    rig.armRight,
    rig.tail
  );

  return rig;
};

/**
 * Move the named parts of the model onto a hinge, keeping where each stood:
 * the model stores every vertex in its own space, so each part's geometry is
 * shifted back by the hinge's place.
 */
const hangOn = (
  model: Object3D,
  hinge: Group,
  names: readonly string[]
): void => {
  const { x, y, z } = hinge.position;

  for (const name of names) {
    const node = findNamed(model, name);

    if (!node) {
      continue;
    }

    node.removeFromParent();
    node.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.translate(-x, -y, -z);
      }
    });
    hinge.add(node);
  }
};

/** The two halves a part is cut into, if it had anything on that side. */
interface CutHalves {
  left: Mesh | null;
  right: Mesh | null;
}

/**
 * Split a part that is modelled whole — both legs in one mesh, both arms in
 * another — down the middle of the body, so that each half can swing on its
 * own. Triangles go to the side their middle falls on; the corners are shared
 * with the half they came from, so only the lists of triangles are new.
 */
const splitMesh = (mesh: Mesh): CutHalves => {
  const { geometry } = mesh;
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;

  const lists: Record<"left" | "right", number[]> = { left: [], right: [] };

  for (let at = 0; at < corners; at += 3) {
    const first = index ? index.getX(at) : at;
    const second = index ? index.getX(at + 1) : at + 1;
    const third = index ? index.getX(at + 2) : at + 2;

    const middle =
      (position.getX(first) + position.getX(second) + position.getX(third)) / 3;

    const list = middle < 0 ? lists.left : lists.right;

    list.push(first, second, third);
  }

  const forSide = (list: number[]): Mesh | null => {
    if (list.length === 0) {
      return null;
    }

    const copy = geometry.clone();

    copy.setIndex(list);

    const made = new Mesh(copy, mesh.material);

    made.castShadow = true;
    made.receiveShadow = true;

    return made;
  };

  return { left: forSide(lists.left), right: forSide(lists.right) };
};

/**
 * Find the parts by name, cut each down the middle, and hang each side from
 * the hinge for its side, shifted back by that hinge's place.
 */
const cutInTwo = (
  model: Object3D,
  names: readonly string[],
  left: Group,
  right: Group
): void => {
  const meshes: Mesh[] = [];

  for (const name of names) {
    const node = findNamed(model, name);

    if (!node) {
      continue;
    }

    node.traverse((object) => {
      if (object instanceof Mesh) {
        meshes.push(object);
      }
    });

    node.removeFromParent();
  }

  for (const [hinge, side] of [
    [left, "left"],
    [right, "right"],
  ] as const) {
    const { x, y, z } = hinge.position;

    for (const mesh of meshes) {
      const made = splitMesh(mesh)[side];

      if (!made) {
        continue;
      }

      made.geometry.translate(-x, -y, -z);
      hinge.add(made);
    }
  }
};

/**
 * Hang the model on its rig and stand it at the height the island expects:
 * measured rather than assumed, because the models Bigfish has worn have come
 * at quite different sizes. Whatever the model's feet were at, they are set
 * down on the ground.
 */
const settleModel = (model: Object3D, rig: ModelRig): void => {
  const room = new Box3().setFromObject(model);
  const height = room.max.y - room.min.y;
  const size = height > 0 ? TALL / height : 1;

  rig.root.scale.setScalar(size);
  rig.root.position.y = -room.min.y * size;
  rig.root.add(model);

  hangOn(model, rig.head, HEADS);
  hangOn(model, rig.tail, TAILS);
  cutInTwo(model, LEGS, rig.legLeft, rig.legRight);
  cutInTwo(model, ARMS, rig.armLeft, rig.armRight);
};

/** Everything about how the creature holds its body at one moment. */
interface Pose {
  lift: number;
  pitch: number;
  roll: number;
  headPitch: number;
  headYaw: number;
  headTilt: number;
  tuck: number;
  sit: number;
  eyes: number;
  breath: number;
}

const STANDING: Pose = {
  breath: 0.014,
  eyes: 1,
  headPitch: 0,
  headTilt: 0,
  headYaw: 0,
  lift: 0,
  pitch: 0,
  roll: 0,
  sit: 0,
  tuck: 0,
};

/**
 * Sat down on the ground: the hips come down until the skirt is nearly on it,
 * the legs are out in front, and the body leans back only a little. The head
 * is held level, so the creature still looks where it is looking.
 */
const SAT_PITCH = 0.12;
const SAT_HEAD = -0.22;
const SAT_LIFT = -0.3;

const SAT: Partial<Pose> = {
  headPitch: SAT_HEAD,
  lift: SAT_LIFT,
  pitch: SAT_PITCH,
  sit: 1,
};

/**
 * Asleep on the ground and rolled onto one side, which is the only way a
 * creature with legs this long can lie down without standing in the ground.
 * The lift is what it takes to put the lowest of it back on the surface.
 */
const CURLED: Pose = {
  ...STANDING,
  breath: 0.03,
  eyes: 0,
  headPitch: -0.26,
  headYaw: 0.3,
  lift: 0.42,
  roll: -1.45,
  tuck: 1,
};

/** How far the head comes down to the phone, as an angle. */
const PHONE_HEAD = -0.66;

/** How many steps the creature takes each second at its shuffle. */
const STEPS_PER_SECOND = 1.5;

const wave = (seconds: number, perSecond: number, offset = 0): number =>
  Math.sin((seconds * perSecond + offset) * TAU);

/** A short pulse now and then: 1 while it lasts and 0 otherwise. */
const nowAndThen = (seconds: number, every: number, lasts: number): number =>
  seconds % every < lasts ? 1 : 0;

/** A slow look about that holds still at each end. */
const lookAbout = (seconds: number, perSecond: number): number =>
  smoothstep(wave(seconds, perSecond) * 1.6 + 0.5) * 2 - 1;

/** How the creature holds still for each thing it does standing up. */
const standingFor = (kind: ActivityKind, seconds: number): Partial<Pose> => {
  switch (kind) {
    case "eat": {
      return {
        headPitch: -0.74 + 0.1 * wave(seconds, 2.4),
        pitch: -0.06,
      };
    }

    case "drink": {
      return { headPitch: -0.92 + 0.06 * wave(seconds, 0.9), pitch: -0.08 };
    }

    case "tinker":
    case "making": {
      return {
        headPitch: -0.3 + 0.07 * wave(seconds, 1.7),
        headYaw: 0.16 * wave(seconds, 0.21),
      };
    }

    case "listen": {
      return {
        headTilt: 0.13 * wave(seconds, 0.45),
        headYaw: 0.16 * wave(seconds, 0.225),
        lift: 0.012 * Math.abs(wave(seconds, 0.9)),
      };
    }

    case "posting": {
      return {
        headPitch: PHONE_HEAD - 0.07 * nowAndThen(seconds, 0.9, 0.22),
        headTilt: 0.1 * smoothstep(wave(seconds, 0.06) * 3 - 1.8),
        pitch: -0.06,
      };
    }

    case "browsing": {
      return {
        headPitch: 0.04,
        headTilt: 0.2 * smoothstep(wave(seconds, 0.07) * 3 - 1.6),
      };
    }

    case "wandering":
    case "inspecting": {
      return {
        headPitch: -0.24,
        headTilt: 0.2 * wave(seconds, 0.11),
        headYaw: 0.5 * lookAbout(seconds, 0.16),
      };
    }

    case "watching": {
      return {
        ...SAT,
        headPitch: SAT_HEAD + 0.04,
        headTilt: 0.1 * wave(seconds, 0.13),
        headYaw: 0.26 * lookAbout(seconds, 0.07),
      };
    }

    case "thinking": {
      return {
        ...SAT,
        headPitch: SAT_HEAD - 0.12 + 0.03 * wave(seconds, 0.05),
        headTilt: 0.16 * smoothstep(wave(seconds, 0.03, 0.2) * 3 - 1.4),
        headYaw: 0.1 * lookAbout(seconds, 0.025),
      };
    }

    case "waiting": {
      return {
        ...SAT,
        headTilt: 0.12 * smoothstep(wave(seconds, 0.045, 0.3) * 4 - 2.6),
        headYaw: 0.3 * lookAbout(seconds, 0.04),
      };
    }

    case "gaze": {
      return { headPitch: 0.1, headYaw: 0.3 * lookAbout(seconds, 0.05) };
    }

    case "greet": {
      return {
        headPitch: 0.16,
        headTilt: 0.1 * wave(seconds, 0.4),
        lift: 0.03 * Math.abs(wave(seconds, 0.75)),
      };
    }

    case "paddle": {
      return {
        headPitch: 0.06,
        lift: 0.018 * wave(seconds, 0.3),
        roll: 0.02 * wave(seconds, 0.22),
      };
    }

    default: {
      return {
        headTilt: 0.16 * smoothstep(wave(seconds, 0.045, 0.3) * 4 - 2.6),
        headYaw: 0.34 * lookAbout(seconds, 0.06),
      };
    }
  }
};

/** What the creature does sat down wherever it is done, standing stance or no. */
const SITS: ReadonlySet<ActivityKind> = new Set([
  "thinking",
  "waiting",
  "watching",
]);

const BLINK_EVERY = 4.3;
const BLINK_LASTS = 0.13;

const BLINK_BEGINS = BLINK_EVERY / 2;

const poseFor = (stance: Stance, kind: ActivityKind, seconds: number): Pose => {
  if (stance === "curled") {
    return CURLED;
  }

  const awake: Pose = {
    ...STANDING,
    eyes: 1 - nowAndThen(seconds + BLINK_BEGINS, BLINK_EVERY, BLINK_LASTS),
  };

  if (stance === "walking") {
    const step = seconds * STEPS_PER_SECOND;

    return {
      ...awake,
      headPitch: -0.04 + 0.03 * wave(step, 2, 0.1),
      lift: 0.016 * Math.cos(step * 2 * TAU),
      roll: 0.03 * wave(step, 1),
    };
  }

  const still = standingFor(kind, seconds);

  if (stance === "sat" && !SITS.has(kind)) {
    return {
      ...awake,
      ...still,
      ...SAT,
      headPitch: SAT_HEAD + (still.headPitch ?? 0),
      lift: SAT_LIFT + (still.lift ?? 0),
    };
  }

  return { ...awake, ...still };
};

const POSE_KEYS = [
  "breath",
  "eyes",
  "headPitch",
  "headTilt",
  "headYaw",
  "lift",
  "pitch",
  "roll",
  "sit",
  "tuck",
] as const satisfies readonly (keyof Pose)[];

/** How quickly the creature settles into a new way of holding the body. */
const SETTLE_RATE = 7;

/** Eyes shut and open faster than that. */
const BLINK_RATE = 30;

export interface BigfishLook {
  stance: Stance;
  kind: ActivityKind;
  /** How steeply the ground climbs ahead of the creature: rise over run. */
  slope: number;
}

export interface Bigfish {
  /** Move and turn this to put the creature somewhere. */
  group: Group;
  update: (look: BigfishLook, seconds: number, elapsed: number) => void;
}

/**
 * The phone the creature writes on: a small dark handset with a lit screen,
 * set down on the ground with its far end propped up on its stand, so the
 * screen looks back up at it. Built with its near end at the origin, lying
 * along x.
 */
const PHONE_LONG = 0.26;
const PHONE_WIDE = 0.15;
const PHONE_THICK = 0.024;

const PHONE_AHEAD = 0.82;

const PHONE_TIP = 0.6;

const PHONE_GLOW = 0.55;

const PHONE_AWAY = 0.02;

const createPhone = (
  dress: (material: MeshLambertMaterial) => MeshLambertMaterial
): Group => {
  const middle = PHONE_LONG / 2;
  const handset = createForm();
  box(handset, [middle, 0, 0], [PHONE_LONG, PHONE_THICK, PHONE_WIDE], {
    side: CHARRED,
    top: IRON,
  });

  const screen = createForm();
  box(
    screen,
    [middle, PHONE_THICK, 0],
    [PHONE_LONG - 0.05, 0.005, PHONE_WIDE - 0.03],
    SCREEN
  );

  const glass = new MeshLambertMaterial({
    emissiveIntensity: PHONE_GLOW,
    vertexColors: true,
  });

  glass.emissive.setRGB(...SCREEN_TEXT);

  const tipped = new Group();
  tipped.rotation.z = PHONE_TIP;

  const handsetMesh = new Mesh(
    toGeometry(handset),
    dress(new MeshLambertMaterial({ vertexColors: true }))
  );

  handsetMesh.castShadow = true;
  handsetMesh.receiveShadow = true;

  tipped.add(handsetMesh, new Mesh(toGeometry(screen), glass));

  const far = PHONE_LONG * 0.8;
  const stand = createForm();
  beam(
    stand,
    [far * Math.cos(PHONE_TIP), far * Math.sin(PHONE_TIP), 0],
    [far * Math.cos(PHONE_TIP) + 0.05, 0, 0],
    0.026,
    IRON
  );

  const standMesh = new Mesh(
    toGeometry(stand),
    dress(new MeshLambertMaterial({ vertexColors: true }))
  );

  standMesh.castShadow = true;
  standMesh.receiveShadow = true;

  const phone = new Group();
  phone.add(tipped, standMesh);

  return phone;
};

/** How far the creature leans into the ground it stands on, over-run. */
const STEEPEST = 0.32;

/** Find a named node under the model, if there is one. */
const findNamed = (root: Object3D, name: string): Object3D | null => {
  if (root.name === name) {
    return root;
  }

  for (const child of root.children) {
    const found = findNamed(child, name);

    if (found) {
      return found;
    }
  }

  return null;
};

export const createBigfish = (
  dress: <Kind extends Material>(material: Kind) => Kind = (material) =>
    material
): Bigfish => {
  const group = new Group();
  group.scale.setScalar(PIKKU_SIZE);

  /** Everything that leans, bobs and lies down together. */
  const frame = new Group();
  group.add(frame);

  // The hinges are made at once, so the creature can stand, breathe and turn
  // its head before its model has arrived. The model is fetched and parsed in
  // the background, then dressed and hung on the rig it finds waiting.
  const body = new Group();
  frame.add(body);

  const rig = makeRig();

  body.add(rig.root);

  const settleIn = async (): Promise<void> => {
    const loaded = await loadModel();

    if (!loaded) {
      return;
    }

    loaded.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.material = dress(object.material);
      }
    });

    settleModel(loaded.group, rig);
  };

  void settleIn();

  const phone = createPhone(dress);
  group.add(phone);

  const pose: Pose = { ...STANDING };
  let gait = 0;
  let out = 0;

  const update = (
    look: BigfishLook,
    seconds: number,
    elapsed: number
  ): void => {
    const target = poseFor(look.stance, look.kind, seconds);
    const settle = elapsed <= 0 ? 1 : approach(SETTLE_RATE, elapsed);

    for (const key of POSE_KEYS) {
      const rate =
        key === "eyes" && elapsed > 0 ? approach(BLINK_RATE, elapsed) : settle;

      pose[key] = mix(pose[key], target[key], rate);
    }

    gait = mix(gait, look.stance === "walking" ? 1 : 0, settle);

    const lean = Math.atan(Math.min(STEEPEST, Math.max(-STEEPEST, look.slope)));

    out = mix(out, look.kind === "posting" ? 1 : 0, settle);
    phone.visible = out > PHONE_AWAY;
    phone.scale.setScalar(out);
    phone.rotation.z = lean;

    phone.position.set(
      PHONE_AHEAD * Math.cos(lean),
      PHONE_AHEAD * Math.sin(lean),
      0
    );

    frame.position.y = pose.lift;
    frame.rotation.set(pose.roll, 0, pose.pitch + lean * (1 - pose.tuck));

    const breath = wave(seconds, 0.38) * pose.breath;
    body.scale.set(1, 1 + breath, 1 + breath * 0.6);

    // The model's own axes are X across, Y up and Z forward, so a nod is a
    // turn about X, a shake about Y and a tilt about Z. The pose keeps the
    // reading it has always had, where looking down is negative, so the nod
    // is turned round on its way to the hinge.
    rig.head.rotation.set(-pose.headPitch, pose.headYaw, pose.headTilt);

    // Walk with the legs and arms, rather than sliding the whole body along.
    // Each limb hangs from a pivot at its shoulder or hip.
    const stride = gait * Math.sin(seconds * STEPS_PER_SECOND * TAU) * 0.45;
    const sitting = pose.sit;

    rig.legLeft.rotation.x = stride + sitting * 1.35;
    rig.legRight.rotation.x = -stride + sitting * 1.35;
    rig.armLeft.rotation.x = -stride * 0.6 - sitting * 0.3;
    rig.armRight.rotation.x = stride * 0.6 - sitting * 0.3;

    // The tail sways from side to side about the model's up axis, and rests
    // while it sleeps.
    rig.tail.rotation.z =
      (0.08 + 0.14 * gait) * wave(seconds, 0.5) * (1 - pose.tuck);
  };

  update({ kind: "idle", slope: 0, stance: "standing" }, 0, 0);

  return { group, update };
};
