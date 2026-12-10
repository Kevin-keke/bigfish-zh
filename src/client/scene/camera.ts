import type { PlaceId, Point } from "../../world/map.ts";
import { PLACES, PLACE_IDS } from "../../world/map.ts";
import { approach, clamp, mix, smoothstep, turnBetween } from "./maths.ts";

/**
 * Where the camera stands. It keeps close to Bigfish and near Bigfish's eye
 * level, and at each place it stands where that place looks its best. A
 * visitor can swing it round and pull it back to see the whole island.
 */

const DEGREES = Math.PI / 180;

/**
 * Which side of Bigfish the camera likes to stand on at each place, as an
 * angle on the map from Bigfish to the camera: 0 is east of Bigfish, 90 is
 * south. Each is picked so that what the place is for shows behind Bigfish.
 */
const SIDE: Readonly<Record<PlaceId, number>> = {
  cove: -20 * DEGREES,
  hollow: 82 * DEGREES,
  jetty: 222 * DEGREES,
  lookout: -125 * DEGREES,
  cafe: 80 * DEGREES,
  patch: 116 * DEGREES,
  shed: 140 * DEGREES,
  soak: 180 * DEGREES,
};

/**
 * Which side the camera stands on anywhere on the map: each place pulls it
 * towards its own side, the nearer the stronger, so it swings round
 * smoothly as Bigfish walks from one place to the next.
 */
const likedSideAt = (point: Point): number => {
  let x = 0;
  let y = 0;

  for (const id of PLACE_IDS) {
    const place = PLACES[id];
    const distance = Math.hypot(point.x - place.x, point.y - place.y);
    const pull = 1 / (distance * distance + 1);
    x += Math.cos(SIDE[id]) * pull;
    y += Math.sin(SIDE[id]) * pull;
  }

  return Math.atan2(y, x);
};

/** How far round from the way Bigfish faces the camera stands. */
const BESIDE_STANDING = 106 * DEGREES;
const BESIDE_WALKING = 100 * DEGREES;

/**
 * Which side of Bigfish the camera stands on: side-on and a little behind, so
 * that Bigfish shows in profile and what Bigfish is looking at shows beyond. Of
 * the two sides that leaves, it takes the one nearer to the side the place
 * likes.
 */
export const sideAt = (
  point: Point,
  heading: number,
  walking: boolean
): number => {
  const liked = likedSideAt(point);
  const beside = walking ? BESIDE_WALKING : BESIDE_STANDING;
  const left = heading - beside;
  const right = heading + beside;

  return Math.abs(turnBetween(liked, left)) <
    Math.abs(turnBetween(liked, right))
    ? left
    : right;
};

/** How near and how far the camera can be from Bigfish, in metres. */
export const NEAREST = 3.2;
export const FURTHEST = 215;

/** How far from Bigfish it stands when nobody has moved it. */
export const USUAL = 6.5;

/** How high the camera looks down from, close in and far out. */
const TILT_NEAR = 6 * DEGREES;
const TILT_FAR = 50 * DEGREES;

/** How far a visitor can tip it either way from there. */
const TILT_DOWN = -4 * DEGREES;
const TILT_UP = 40 * DEGREES;

/** How far above the ground Bigfish is looked at, in metres. */
const EYE_LEVEL = 0.52;

/**
 * How far ahead of Bigfish the camera looks, as a share of how far back it
 * is, so that Bigfish has room in the picture to look into. And the most that
 * can come to, in metres.
 */
const LEAD = 0.2;
const LONGEST_LEAD = 2.4;

/**
 * How much of the way to something near that Bigfish is looking at the camera
 * looks: a little past half, so that the two of them share the picture.
 */
const SHARED = 0.55;

/** How far ahead of Bigfish the camera looks from so far back, in metres. */
export const leadFrom = (distance: number): number =>
  Math.min(LONGEST_LEAD, distance * LEAD);

/** How far back along the ground the camera is, left alone, in metres. */
export const USUAL_REACH = USUAL * Math.cos(TILT_NEAR);

/** How wide the camera sees up and down, in degrees, in a wide picture. */
const FIELD_WIDE = 32;

/** A picture narrower than this for its height counts as a tall one. */
const WIDE_FROM = 1.2;

/** How wide the camera sees across in a tall picture, where there is room. */
const FIELD_ACROSS = 38;

/** The least and the most it sees up and down in a tall picture. */
const FIELD_TALL = 44;
const FIELD_TALLEST = 62;

/**
 * How wide the camera sees up and down, in degrees, for a picture so many
 * times wider than it is high. A tall picture, such as a phone held upright,
 * is given more, so that there is still some island either side of Bigfish.
 */
export const fieldFor = (aspect: number): number => {
  if (aspect >= WIDE_FROM) {
    return FIELD_WIDE;
  }

  const across = Math.tan((FIELD_ACROSS / 2) * DEGREES) / aspect;

  return clamp((2 * Math.atan(across)) / DEGREES, FIELD_TALL, FIELD_TALLEST);
};

/** How far back the camera is before it looks at the island, not at Bigfish. */
const WHOLE_ISLAND_FROM = 45;

/** How far above the ground or the sea the camera keeps. */
const CLEARANCE = 0.4;

/**
 * The steepest the camera looks down, a degree short of straight down. From
 * right overhead there is no way round the island for it to be, so a swing
 * turns the picture in jerks.
 */
const STEEPEST = 89 * DEGREES;

/** How far south of the map's middle the far camera looks, in metres. */
const ISLAND_MIDDLE = 14;

/** The side the camera stands on to see the island with north at the top. */
const FROM_SOUTH = 90 * DEGREES;

/** How long a visitor's swing of the camera holds before it drifts back. */
const HOLD_SECONDS = 6;

/**
 * How quickly the camera goes round to where it should be once the short
 * way to the south has changed sides: this much of what is left, a second.
 */
const BACK_ROUND = 0.6;

export interface Framing {
  /** Where the camera is, and what it looks at, in metres. */
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  /** How far the camera is from what it looks at. */
  distance: number;
}

export interface Subject {
  /** Where Bigfish stands, in metres. */
  x: number;
  y: number;
  z: number;
  /** Which side the camera should stand on, from `sideAt`. */
  side: number;
  /** The way Bigfish faces, as an angle on the map. Left out, it is ignored. */
  heading?: number;
  /**
   * How far ahead of Bigfish what Bigfish is looking at is, in metres, where
   * it is something near. The camera looks far enough ahead to take it in.
   */
  ahead?: number;
  /**
   * Whether the camera stays where a visitor swung it and does not drift
   * back by itself, which is the whole picture going round unasked.
   */
  kept?: boolean;
}

export interface Rig {
  /** A visitor swings the camera: radians round, and radians up. */
  swing: (round: number, up: number) => void;
  /** A visitor pulls the camera back (above 1) or in (below 1). */
  zoom: (by: number) => void;
  /** Keeps the camera where a visitor swung it, for good. */
  hold: () => void;
  /**
   * Where the camera is now. `heightAt` is how high the ground is at a spot,
   * and `sea` how high the tide has the sea, so the camera never dips under
   * either.
   */
  frame: (
    subject: Subject,
    elapsed: number,
    heightAt: (x: number, z: number) => number,
    sea?: number
  ) => Framing;
}

export const createRig = (): Rig => {
  let swung = 0;
  let tipped = 0;
  let wanted = USUAL;
  let idle = HOLD_SECONDS;
  let held = false;

  let side: number | null = null;
  let distance = USUAL;
  let focus: [number, number, number] | null = null;

  // The shortest way round to the south as it last was, and how far the
  // camera is still off where that way would put it (see `frame`).
  let southward: number | null = null;
  let astray = 0;

  return {
    frame: (subject, elapsed, heightAt, sea = 0) => {
      idle += elapsed;

      if (idle > HOLD_SECONDS && !held && subject.kept !== true) {
        const drift = approach(0.7, elapsed);
        swung = mix(swung, 0, drift);
        tipped = mix(tipped, 0, drift);
      }

      const far = smoothstep(
        (distance - WHOLE_ISLAND_FROM) / (FURTHEST - WHOLE_ISLAND_FROM)
      );

      const lead =
        subject.heading === undefined
          ? 0
          : Math.max(leadFrom(distance), (subject.ahead ?? 0) * SHARED);

      const facing = subject.heading ?? 0;

      const aim: [number, number, number] = [
        mix(subject.x + Math.cos(facing) * lead, 0, far),
        mix(subject.y + EYE_LEVEL, 2, far),
        mix(subject.z + Math.sin(facing) * lead, ISLAND_MIDDLE, far),
      ];

      const settle = focus === null ? 1 : approach(5, elapsed);
      focus ??= aim;
      focus = [
        mix(focus[0], aim[0], settle),
        mix(focus[1], aim[1], settle),
        mix(focus[2], aim[2], settle),
      ];

      side =
        side === null
          ? subject.side
          : side + turnBetween(side, subject.side) * approach(1.1, elapsed);
      distance = mix(distance, wanted, approach(6, elapsed));

      // Pulled right back, the camera goes round to the south, so that the
      // island is seen the way a map of it would be drawn.
      const share = smoothstep(far * 1.4);
      const shortest = turnBetween(side, FROM_SOUTH);

      // The shortest way round changes sides as the camera's own side passes
      // due north. Part of the way back, that would throw the camera across
      // the island in one frame. So what the change of sides would move it
      // by is kept, and let go little by little: the camera stays where it
      // was and goes round to where it should be the short way.
      const crossed =
        southward === null
          ? 0
          : shortest - southward - turnBetween(southward, shortest);

      southward = shortest;
      astray =
        turnBetween(0, astray - crossed * share) *
        (1 - approach(BACK_ROUND, elapsed));

      const round = side + shortest * share + astray + swung;

      const tilt = clamp(
        mix(TILT_NEAR, TILT_FAR, smoothstep((distance - 5) / 170)) + tipped,
        TILT_DOWN,
        STEEPEST
      );

      const x = focus[0] + Math.cos(tilt) * Math.cos(round) * distance;
      const z = focus[2] + Math.cos(tilt) * Math.sin(round) * distance;

      const y = Math.max(
        focus[1] + Math.sin(tilt) * distance,
        Math.max(heightAt(x, z), sea) + CLEARANCE
      );

      return { distance, position: [x, y, z], target: focus };
    },
    hold: () => {
      held = true;
    },
    swing: (round, up) => {
      // Kept to within half a turn. Once round is where it began, so the
      // drift back never unwinds the turns it was spun: it goes the short way.
      swung = turnBetween(0, swung + round);
      tipped = clamp(tipped + up, TILT_DOWN - TILT_NEAR, TILT_UP);
      idle = 0;
    },
    zoom: (by) => {
      wanted = clamp(wanted * by, NEAREST, FURTHEST);
      idle = 0;
    },
  };
};
