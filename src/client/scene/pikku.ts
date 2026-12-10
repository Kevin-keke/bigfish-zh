import type { Object3D } from "three";
import { Group, Mesh, MeshLambertMaterial } from "three";

import type { ActivityKind } from "../../world/activities.ts";
import modelUrl from "./asset/da-fei-yu.glb?url";
import { beam, box, createForm, toGeometry } from "./kit.ts";
import { TAU, approach, mix, smoothstep } from "./maths.ts";
import { CHARRED, IRON, SCREEN, SCREEN_TEXT } from "./palette.ts";
import { parseGlb } from "./parse-glb.ts";
import type { LoadedGlb } from "./parse-glb.ts";

/**
 * The big fish, drawn from a hand-made GLB model instead of being built out
 * of plain geometry. The model is a chubby whale-girl in a maid dress: a
 * round blue body, a great split tail behind, a maid's apron, hair and a
 * whale-fin earpiece, big eyes and a pink blush. It has no bones or
 * animation of its own, so the whole creature still leans, bobs and lies
 * down together as one, driven by the pose system below.
 */

/** How much smaller than the model's native size the big fish is drawn. */
export const PIKKU_SIZE = 0.5;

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

/**
 * The big-fish model is built Z-up: its feet sit at z ≈ 0, its head reaches
 * z ≈ 3, and its face looks along +y. Three.js and the island are Y-up with
 * creatures facing +x, so the model is stood up and turned before it is shown.
 */
const settleModel = (model: Object3D): ModelRig => {
  // Turn +z (head) into +y, and +y (face) into -z.
  const upright = new Group();
  upright.rotation.x = -Math.PI / 2;
  upright.add(model);

  // Turn the face from -z to +x, the way the island expects.
  const root = new Group();
  root.rotation.y = -Math.PI / 2;
  root.add(upright);

  // The feet were at z ≈ 0, which is now y ≈ 0: no lift is needed.

  const rig: ModelRig = {
    root,
    legLeft: hingeAt(
      model,
      [-0.2, 0, 0.74],
      ["shoe_-1", "shoe_strap_-1", "sock_-1", "sock_frill_-1", "leg_-1"]
    ),
    legRight: hingeAt(
      model,
      [0.2, 0, 0.74],
      ["shoe_1", "shoe_strap_1", "sock_1", "sock_frill_1", "leg_1"]
    ),
    armLeft: hingeAt(
      model,
      [-0.5, 0, 1.56],
      ["puff_sleeve_-1", "cuff_-1", "arm_-1", "hand_-1"]
    ),
    armRight: hingeAt(
      model,
      [0.5, 0, 1.56],
      ["puff_sleeve_1", "cuff_1", "arm_1", "hand_1"]
    ),
    tail: hingeAt(
      model,
      [0, 0.36, 1.6],
      [
        "whale_tail",
        "tail_1",
        "tail_2",
        "tail_3",
        "tail_fluke",
        "tail_fin",
        "back_bow_-1",
        "back_bow_1",
        "back_bow_knot",
      ]
    ),
  };

  return rig;
};

/** The moving parts of the model, each on a pivot at its root joint. */
interface ModelRig {
  root: Group;
  legLeft: Group;
  legRight: Group;
  armLeft: Group;
  armRight: Group;
  tail: Group;
}

/**
 * Pull a named set of nodes out of the model and hang them from a pivot at
 * the joint they move around. The GLB stores every vertex in model space, so
 * the geometry is shifted back by the pivot to keep each part where it was.
 */
const hingeAt = (
  model: Object3D,
  pivot: readonly [number, number, number],
  names: readonly string[]
): Group => {
  const hinge = new Group();
  hinge.position.set(...pivot);

  for (const name of names) {
    const node = findNamed(model, name);

    if (!node) {
      continue;
    }

    node.removeFromParent();
    node.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.translate(-pivot[0], -pivot[1], -pivot[2]);
      }
    });
    hinge.add(node);
  }

  if (hinge.children.length > 0) {
    model.add(hinge);
  }

  return hinge;
};

/** A fresh empty group, for a rig part before the model has loaded. */
const emptyGroup = (): Group => new Group();

/** A rig with no model behind it, used until the GLB finishes loading. */
const emptyRig = (): ModelRig => ({
  root: emptyGroup(),
  legLeft: emptyGroup(),
  legRight: emptyGroup(),
  armLeft: emptyGroup(),
  armRight: emptyGroup(),
  tail: emptyGroup(),
});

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
 * Sat down as a whale sits: the round body resting low on the ground. The
 * body leans back a little and comes down so the belly nearly touches the
 * ground. The head is held level.
 */
const SAT_PITCH = 0.4;
const SAT_HEAD = -0.3;
const SAT_LIFT = -0.12;

const SAT: Partial<Pose> = {
  headPitch: SAT_HEAD,
  lift: SAT_LIFT,
  pitch: SAT_PITCH,
  sit: 1,
};

const CURLED: Pose = {
  ...STANDING,
  breath: 0.03,
  eyes: 0,
  headPitch: -0.34,
  headYaw: 0.26,
  lift: -0.24,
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
  dress: (material: MeshLambertMaterial) => MeshLambertMaterial = (material) =>
    material
): Bigfish => {
  const group = new Group();
  group.scale.setScalar(PIKKU_SIZE);

  /** Everything that leans, bobs and lies down together. */
  const frame = new Group();
  group.add(frame);

  // The model is fetched and parsed, then dressed and settled. Until it has
  // loaded the frame is left empty, and the creature stands unseen for the
  // first moment. Loading runs in the background and settles itself in place.
  const body = new Group();
  frame.add(body);

  let rig = emptyRig();

  const settleIn = async (): Promise<void> => {
    const loaded = await loadModel();

    if (!loaded) {
      return;
    }

    rig = settleModel(loaded.group);
    loaded.group.traverse((object) => {
      if (object instanceof Mesh) {
        object.material = dress(object.material);
      }
    });

    body.add(rig.root);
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

    // The model's own axes are X across, Y forward and Z up, so a nod is a
    // turn about Z, a shake about Y, and a tilt about X once it stands up.
    body.rotation.set(pose.headTilt, pose.headYaw, pose.headPitch);

    // Walk with the legs and arms, rather than sliding the whole body along.
    // Each limb hangs from a pivot at its shoulder or hip.
    const stride = gait * Math.sin(seconds * STEPS_PER_SECOND * TAU) * 0.45;
    const sitting = pose.sit;

    rig.legLeft.rotation.x = stride + sitting * 0.9;
    rig.legRight.rotation.x = -stride + sitting * 0.9;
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
