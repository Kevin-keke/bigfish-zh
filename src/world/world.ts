import type { Activity } from "./activities.ts";
import type { Creature } from "./creature.ts";
import { advanceCreature } from "./creature.ts";
import { describeDone, describeSeen } from "./describe.ts";
import type { LandmarkId } from "./landmarks.ts";

/**
 * Everything that is true about the world at one moment. The server keeps
 * exactly one of these and replaces it whenever something happens.
 */
export interface World {
  /**
   * Fixed when the world is made. It decides the weather, the tide and what
   * a wander takes in.
   */
  seed: number;
  creature: Creature;
  /** When each thing with a cooldown may next be done, by key. */
  cooldowns: Record<string, number>;
  /** Keys of the last few actions, newest last, to spot repetition. */
  recentActions: string[];
  /**
   * What Bigfish said out loud on its latest turn, if it said anything. Like
   * the thought of that turn, it goes when the next turn begins or the world
   * moves Bigfish on.
   */
  said: Said | null;
  /** The landmarks Bigfish has come across, in the order they were found. */
  found: LandmarkId[];
  /** The day, by the clock, that Bigfish last came across one. Null before the first. */
  foundOn: number | null;
}

/** What a world has that one saved before there were landmarks does not. */
export const NOTHING_FOUND: Pick<World, "found" | "foundOn"> = {
  found: [],
  foundOn: null,
};

export interface Said {
  at: number;
  text: string;
}

export type WorldEventKind =
  | "arrived"
  | "finished"
  | "gift"
  | "happened"
  | "made"
  | "mention"
  | "posted"
  | "read"
  | "refused"
  | "said"
  | "slept"
  | "woke";

/** Something that happened, written for people watching. */
export interface WorldEvent {
  at: number;
  kind: WorldEventKind;
  text: string;
  /**
   * The page it is about, for something Bigfish read on the web, the page of
   * this site that shows it, for something Bigfish made, or the post itself,
   * for something Bigfish wrote on X.
   */
  link?: string;
  /**
   * More of it that only Bigfish was there for, such as what the animals were
   * up to. Bigfish is told it after the text. It is not kept with the event,
   * so nobody watching ever reads it.
   */
  aside?: string;
}

/** A thing that happened as Bigfish is told it, with what only Bigfish saw. */
export const tellBigfish = (event: WorldEvent): string =>
  event.aside === undefined ? event.text : `${event.text} ${event.aside}`;

/** How content Bigfish starts out on each need. */
const STARTING_NEED = 0.8;

export const createWorld = (seed: number, at: number): World => ({
  cooldowns: {},
  creature: {
    activity: { endsAt: null, kind: "idle", placeId: "hollow", startedAt: at },
    at,
    bornAt: at,
    moodBump: 0,
    needs: {
      belly: STARTING_NEED,
      comfort: STARTING_NEED,
      social: STARTING_NEED,
      curiosity: STARTING_NEED,
      rest: STARTING_NEED,
    },
  },
  ...NOTHING_FOUND,
  recentActions: [],
  said: null,
  seed,
});

const eventKindFor = (activity: Activity): WorldEventKind => {
  if (activity.kind === "walking") {
    return "arrived";
  }

  return activity.kind === "sleeping" ? "woke" : "finished";
};

/** The world a moment later, and what happened in getting there. */
export interface AdvancedWorld {
  world: World;
  events: WorldEvent[];
}

/** The world as it is at a later moment, with what happened on the way. */
export const advanceWorld = (world: World, to: number): AdvancedWorld => {
  const { creature, finished } = advanceCreature(
    world.creature,
    to,
    world.seed
  );

  const events: WorldEvent[] = [];

  for (const activity of finished) {
    const text = describeDone(activity);

    if (text !== null && activity.endsAt !== null) {
      const event = {
        at: activity.endsAt,
        kind: eventKindFor(activity),
        text,
      };

      const aside = describeSeen(activity, world.seed);
      events.push(aside === null ? event : { ...event, aside });
    }
  }

  return { events, world: { ...world, creature } };
};
