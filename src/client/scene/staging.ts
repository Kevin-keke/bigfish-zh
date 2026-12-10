import type { ActivityKind } from "../../world/activities.ts";
import type { Creature } from "../../world/creature.ts";
import { walkLine } from "../../world/landmarks.ts";
import type { PlaceId, Point } from "../../world/map.ts";
import { PLACES, WALK_SPEED, lineLength, pointAlong } from "../../world/map.ts";
import { LANDMARK_STANDS, OUTLOOK, shelterFor, standFor } from "./layout.ts";
import type { Stance } from "./pikku.ts";

/**
 * Where to put Bigfish, and which way round. The world only knows which place
 * Bigfish is at; the scene adds a little staging on top, so Bigfish walks over
 * to the water to drink, curls up on the bed to sleep and comes in under
 * cover when it rains. None of this changes the world.
 */

export interface Staged {
  /** Where Bigfish is, on the world's flat map. */
  at: Point;
  /** The way Bigfish faces, as an angle on the map: 0 is east, and it turns south. */
  heading: number;
  stance: Stance;
  kind: ActivityKind;
}

const MS_PER_SECOND = 1000;

/** A walk over to a spot takes no more than this share of the activity. */
const LONGEST_SHARE = 1 / 3;

/** How far along a walk to look to tell which way Bigfish is heading. */
const LOOK_AHEAD = 2;

const RESTFUL: ReadonlySet<ActivityKind> = new Set(["nap", "sleeping"]);

/** How Bigfish holds itself once it has got to where a thing is done. */
const stanceAt = (kind: ActivityKind, sheltering: boolean): Stance => {
  if (RESTFUL.has(kind)) {
    return "curled";
  }

  return sheltering ? "sat" : "standing";
};

const headingTo = (from: Point, to: Point): number =>
  Math.atan2(to.y - from.y, to.x - from.x);

const placeOf = (creature: Creature): PlaceId =>
  creature.activity.route?.at(-1) ?? creature.activity.placeId;

const walkingAlong = (creature: Creature, at: number): Staged | null => {
  const { activity } = creature;

  if (
    activity.kind !== "walking" ||
    !activity.route ||
    activity.endsAt === null ||
    at >= activity.endsAt
  ) {
    return null;
  }

  const line = walkLine(activity);
  const length = Math.max(1, lineLength(line));
  const duration = Math.max(1, activity.endsAt - activity.startedAt);
  const fraction = Math.max(0, (at - activity.startedAt) / duration);
  const here = pointAlong(line, fraction);
  const behind = pointAlong(line, fraction - LOOK_AHEAD / length);
  const ahead = pointAlong(line, fraction + LOOK_AHEAD / length);

  return {
    at: here,
    heading: headingTo(behind, ahead),
    kind: "walking",
    stance: "walking",
  };
};

/** How long Bigfish takes to walk between two points, in world milliseconds. */
const walkTime = (from: Point, to: Point): number =>
  (Math.hypot(to.x - from.x, to.y - from.y) / WALK_SPEED) * MS_PER_SECOND;

/**
 * Where Bigfish is and which way round, at a moment. When it rains Bigfish
 * comes in under cover, where the place has any, and sits down there for
 * what can be done sat down. `tide` is how high the sea stands, from -1 to
 * 1, which is how far up the sand Bigfish has to go to paddle in it.
 */
export const stage = (
  creature: Creature,
  at: number,
  raining = false,
  tide = 0
): Staged => {
  const walking = walkingAlong(creature, at);

  if (walking) {
    return walking;
  }

  const { activity } = creature;
  const { kind } = activity;

  // Out at a landmark there is one spot to stand at, and nothing overhead.
  if (activity.landmark !== undefined) {
    const stand = LANDMARK_STANDS[activity.landmark];

    return {
      at: stand.at,
      heading: headingTo(stand.at, stand.facing),
      kind,
      stance: kind === "waiting" || kind === "thinking" ? "sat" : "standing",
    };
  }

  const place = placeOf(creature);
  const home = PLACES[place];
  const shelter = raining ? shelterFor(kind, place) : null;
  const spot = shelter ?? standFor(kind, place, tide);

  if (!spot) {
    return {
      at: home,
      heading: headingTo(home, OUTLOOK[place]),
      kind,
      stance: "standing",
    };
  }

  const sinceStart = at - activity.startedAt;
  const untilEnd = activity.endsAt === null ? Infinity : activity.endsAt - at;

  const whole =
    activity.endsAt === null ? Infinity : activity.endsAt - activity.startedAt;

  const travel = Math.max(
    1,
    Math.min(walkTime(home, spot.at), whole * LONGEST_SHARE)
  );

  const leaving = untilEnd < sinceStart;

  const there = Math.min(
    1,
    Math.max(0, Math.min(sinceStart, untilEnd) / travel)
  );

  if (there >= 1) {
    return {
      at: spot.at,
      heading: headingTo(spot.at, spot.facing),
      kind,
      stance: stanceAt(kind, shelter !== null),
    };
  }

  return {
    at: {
      x: home.x + (spot.at.x - home.x) * there,
      y: home.y + (spot.at.y - home.y) * there,
    },
    heading: leaving ? headingTo(spot.at, home) : headingTo(home, spot.at),
    kind,
    stance: "walking",
  };
};
