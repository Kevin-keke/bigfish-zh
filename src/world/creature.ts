import type { Activity } from "./activities.ts";
import { needRates, outAt } from "./activities.ts";
import { dayIndex, dayStartOf } from "./clock.ts";
import { LANDMARKS, walkLine } from "./landmarks.ts";
import type { Point } from "./map.ts";
import { PLACES, pointAlong } from "./map.ts";
import type { Needs } from "./needs.ts";
import { driftNeeds } from "./needs.ts";
import { nextWeatherChangeAt, weatherAt } from "./weather.ts";

/**
 * Bigfish at one moment in time. Nothing here ticks: a snapshot says what was
 * true at `at`, and `advanceCreature` works out what is true at any later
 * moment. The server and the viewer both use it, so they always agree.
 */
export interface Creature {
  /** The moment this snapshot is exact for. */
  at: number;
  bornAt: number;
  activity: Activity;
  needs: Needs;
  /**
   * A short-lived push on mood from recent events: up a little when things go
   * well, down a lot when they don't. It fades back to zero.
   */
  moodBump: number;
}

const MS_PER_SECOND = 1000;

/** How much finishing something worthwhile lifts the mood bump. */
export const SUCCESS_LIFT = 0.04;

/** How much a refused action knocks it down: seven times a success. */
export const REFUSAL_HIT = SUCCESS_LIFT * 7;
export const MOOD_BUMP_MAX = 0.3;
export const MOOD_BUMP_MIN = -0.8;

/** How much of the mood bump fades each second. A refusal stings for about 20 minutes. */
const MOOD_BUMP_FADE = 0.00025;

export const clampMoodBump = (value: number): number =>
  Math.min(MOOD_BUMP_MAX, Math.max(MOOD_BUMP_MIN, value));

const fadeMoodBump = (bump: number, ms: number): number => {
  const fade = (MOOD_BUMP_FADE * ms) / MS_PER_SECOND;

  return bump > 0 ? Math.max(0, bump - fade) : Math.min(0, bump + fade);
};

/** Where an activity leaves Bigfish standing once it is over. */
const placeAfter = (activity: Activity) =>
  activity.route?.at(-1) ?? activity.placeId;

interface Advanced {
  creature: Creature;
  /** Activities that ended on the way, oldest first. */
  finished: Activity[];
}

/**
 * The creature as it is at a later moment: needs drifted, mood faded, and any
 * activity that ended along the way replaced by idling where it ended.
 */
export const advanceCreature = (
  creature: Creature,
  to: number,
  seed: number
): Advanced => {
  let { at, activity, needs, moodBump } = creature;
  const finished: Activity[] = [];

  for (;;) {
    const activityEnd = activity.endsAt ?? Infinity;

    if (at >= activityEnd) {
      finished.push(activity);

      if (activity.rewarding) {
        moodBump = clampMoodBump(moodBump + SUCCESS_LIFT);
      }

      // Whatever was done out at a landmark leaves Bigfish out at it.
      activity = outAt(
        {
          endsAt: null,
          kind: "idle",
          placeId: placeAfter(activity),
          startedAt: at,
        },
        activity.landmark
      );
      continue;
    }

    if (at >= to) {
      break;
    }

    const until = Math.min(to, activityEnd, nextWeatherChangeAt(at));
    const rates = needRates(activity, weatherAt(at, seed));
    needs = driftNeeds(needs, rates, until - at);
    moodBump = fadeMoodBump(moodBump, until - at);
    at = until;
  }

  return {
    creature: { ...creature, activity, at, moodBump, needs },
    finished,
  };
};

export interface Pose extends Point {
  /** Which way Bigfish faces: 1 is right, -1 is left. */
  facing: 1 | -1;
  moving: boolean;
}

/** A little way further along a walk, to tell which way Bigfish is heading. */
const LOOK_AHEAD = 0.02;

/** Where Bigfish is on the map at a moment during the current activity. */
export const poseAt = (creature: Creature, at: number): Pose => {
  const { activity } = creature;

  const walking =
    activity.kind === "walking" &&
    activity.route !== undefined &&
    activity.endsAt !== null &&
    at < activity.endsAt;

  if (!(walking && activity.route && activity.endsAt !== null)) {
    const { x, y } =
      activity.landmark === undefined
        ? PLACES[placeAfter(activity)]
        : LANDMARKS[activity.landmark];

    return { facing: 1, moving: false, x, y };
  }

  const line = walkLine(activity);
  const duration = Math.max(1, activity.endsAt - activity.startedAt);
  const fraction = Math.max(0, (at - activity.startedAt) / duration);
  const here = pointAlong(line, fraction);
  const ahead = pointAlong(line, fraction + LOOK_AHEAD);

  return {
    facing: ahead.x >= here.x ? 1 : -1,
    moving: true,
    x: here.x,
    y: here.y,
  };
};

/** Which day of Bigfish's life it is, starting from 1. */
export const dayNumber = (creature: Creature, at: number): number =>
  dayIndex(at) - dayIndex(creature.bornAt) + 1;

/**
 * When a day of Bigfish's life began, by its number. The first is the day
 * Bigfish was born on, which began before Bigfish did.
 */
export const dayBeganAt = (creature: Creature, day: number): number =>
  dayStartOf(dayIndex(creature.bornAt) + day - 1);
