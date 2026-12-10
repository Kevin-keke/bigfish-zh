import type { Creature } from "./creature.ts";
import type { GiftOnMap } from "./gifts.ts";
import type { Said, WorldEvent } from "./world.ts";

/**
 * Everything the viewer is sent. It is small on purpose: the whole thing is
 * re-sent to every viewer on each change. The viewer works out where Bigfish is
 * and how Bigfish feels between updates from the snapshot and the shared rules.
 */
export interface ViewerState {
  /** World milliseconds per real millisecond. 1 unless the clock is sped up. */
  clockScale: number;
  seed: number;
  creature: Creature;
  /**
   * Why Bigfish is doing what Bigfish is doing, in Bigfish's own words. Null when
   * the turn that began it had nothing to say.
   */
  thought: string | null;
  /**
   * What Bigfish said out loud on the turn that began it, if anything. It is
   * up for as long as the thought of that turn is.
   */
  said: Said | null;
  /** The most recent things that happened, newest first. */
  events: WorldEvent[];
  /**
   * What visitors have left that is still to be found, and the last few
   * things Bigfish kept. A world from before there were gifts has none.
   */
  gifts?: GiftOnMap[];
}

/** The name of the one world there is. Viewers connect to it by this name. */
export const CREATURE_NAME = "pikku";

/** How many recent events the viewer is sent. */
export const VIEWER_EVENTS = 8;

/** Sent to a viewer as it connects, so it can line its clock up with ours. */
export interface ClockMessage {
  type: "pikku:clock";
  /** The world time on the server at the moment of sending. */
  now: number;
}

export const CLOCK_MESSAGE = "pikku:clock";
