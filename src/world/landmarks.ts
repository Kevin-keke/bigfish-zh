import type { PlaceId, Point } from "./map.ts";
import { PLACES, WALK_SPEED, isPlaceId, lineLength, routeLine } from "./map.ts";
import { belowFor, tideAt } from "./tide.ts";

/**
 * The landmarks: things that stand on the island away from the tracks. No
 * track leads to one and none is for anything. Each is a short walk over
 * open ground from one of the places, and Bigfish knows of none of them until
 * a wander off the track from that place comes across it.
 *
 * One of them is under the sea for most of the day. It can only be come
 * across, or walked back out to, while the tide is low.
 */

export const LANDMARK_IDS = [
  "orchard",
  "hives",
  "cairn",
  "boat",
  "wall",
  "bench",
  "pools",
] as const;

export type LandmarkId = (typeof LANDMARK_IDS)[number];

const KNOWN_LANDMARKS = new Set<string>(LANDMARK_IDS);

/** Whether a word is the id of a landmark. */
export const isLandmarkId = (value: string): value is LandmarkId =>
  KNOWN_LANDMARKS.has(value);

/** A landmark. Its point on the map is where Bigfish stands at it. */
export interface Landmark extends Point {
  id: LandmarkId;
  name: string;
  /** What it is, in a sentence, as Bigfish is told on first coming across it. */
  blurb: string;
  /** The place it is a wander from. */
  near: PlaceId;
  /** Points the way out to it bends through, from the place. */
  via: readonly Point[];
  /**
   * How low the tide has to be for it to be out of the sea, from -1 to 1,
   * where the sea covers it at all.
   */
  uncoveredBelow?: number;
  /** What is seen of it from its place while it is out of the sea. */
  showing?: string;
}

/**
 * How low the tide has to be to leave the rock pools dry. The smallest
 * tides only just get there, and the biggest leave them out for some hours.
 */
const POOLS_BELOW = -0.6;

export const LANDMARKS: Readonly<Record<LandmarkId, Landmark>> = {
  bench: {
    blurb: "岸边上方的一张长椅，孤零零地朝海而望。",
    id: "bench",
    name: "岸边的长椅",
    near: "jetty",
    via: [],
    x: 870.5,
    y: 523.5,
  },
  boat: {
    blurb: "一条蓝色的旧船，被拖上沙滩，留在那里。",
    id: "boat",
    name: "搁浅的船",
    near: "cove",
    via: [],
    x: 252,
    y: 558,
  },
  cairn: {
    blurb: "一座石堆：石块层层堆叠，立在山顶。",
    id: "cairn",
    name: "石堆",
    near: "lookout",
    // Round the north side of the flag, and not through it.
    via: [{ x: 608, y: 100 }],
    x: 626,
    y: 93,
  },
  hives: {
    blurb: "三个蜂箱，并排立在草丛里。",
    id: "hives",
    name: "蜂箱",
    near: "soak",
    via: [],
    x: 552,
    y: 369,
  },
  pools: {
    blurb:
      "岩石池：水边的低矮岩石，海水留在它们的凹坑里。除非潮水退得很远，否则它们一直泡在水下。",
    id: "pools",
    name: "岩石池",
    near: "cove",
    showing: "低矮的岩石露了出来，就在水边。",
    uncoveredBelow: POOLS_BELOW,
    via: [],
    x: 320,
    y: 582,
  },
  orchard: {
    blurb: "一片老果园：成排的橙子树，还有采摘停歇后散落其间的果实。",
    id: "orchard",
    name: "老果园",
    near: "patch",
    via: [],
    x: 392,
    y: 284,
  },
  wall: {
    blurb: "一段古老的石墙，孤零零地立在草丛里。",
    id: "wall",
    name: "旧石墙",
    near: "hollow",
    via: [],
    x: 277,
    y: 285,
  },
};

/** Whether the sea is ever over a landmark. */
export const isTidal = (id: LandmarkId): boolean =>
  LANDMARKS[id].uncoveredBelow !== undefined;

/**
 * The landmarks that are a wander from a place. Most places have one or
 * none. Where the sea covers one of them, it comes first: it is the one
 * there is not always the chance to go to.
 */
export const landmarksNear = (place: PlaceId): LandmarkId[] =>
  LANDMARK_IDS.filter((id) => LANDMARKS[id].near === place).toSorted(
    (one, other) => Number(isTidal(other)) - Number(isTidal(one))
  );

/** Whether a landmark is out of the sea at a moment. Most always are. */
export const isUncovered = (
  id: LandmarkId,
  at: number,
  seed: number
): boolean => {
  const below = LANDMARKS[id].uncoveredBelow;

  return below === undefined || tideAt(at, seed).level < below;
};

/**
 * How long a landmark the sea covers stays out of it from a moment on, in
 * milliseconds: 0 while it is under the water.
 */
export const dryFor = (id: LandmarkId, at: number, seed: number): number =>
  belowFor(at, seed, LANDMARKS[id].uncoveredBelow ?? Number.NEGATIVE_INFINITY);

/** The way out to a landmark from its place, as map points. */
export const wayOut = (id: LandmarkId): Point[] => {
  const landmark = LANDMARKS[id];

  return [PLACES[landmark.near], ...landmark.via, landmark];
};

/** A walk: the places it passes through, and any landmark at either end. */
export interface Walk {
  /** Every place passed through, first to last. */
  route?: readonly PlaceId[];
  /** The landmark it sets out from, off the track from the first place. */
  leaving?: LandmarkId;
  /** The landmark it ends at, off the track from the last place. */
  landmark?: LandmarkId;
}

/** The line Bigfish walks along on a walk, as map points. */
export const walkLine = (walk: Walk): Point[] => {
  const back =
    walk.leaving === undefined
      ? []
      : wayOut(walk.leaving).toReversed().slice(0, -1);

  const out = walk.landmark === undefined ? [] : wayOut(walk.landmark).slice(1);

  return [...back, ...routeLine(walk.route ?? []), ...out];
};

const MS_PER_SECOND = 1000;

/** How long a walk takes, in milliseconds. */
export const walkDuration = (walk: Walk): number =>
  Math.round((lineLength(walkLine(walk)) / WALK_SPEED) * MS_PER_SECOND);

/** The name of a place or a landmark, by its id. Anything else is itself. */
export const nameOf = (id: string): string => {
  if (isLandmarkId(id)) {
    return LANDMARKS[id].name;
  }

  return isPlaceId(id) ? PLACES[id].name : id;
};
