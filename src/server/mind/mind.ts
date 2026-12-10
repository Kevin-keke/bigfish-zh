import type { Action, ActionResult } from "../../world/actions.ts";
import type { Usage } from "./cost.ts";
import type { Moderate } from "./moderation.ts";
import type { Observation } from "./observation.ts";

/** One request from the mind to do something, with an ID unique to the call. */
export interface ActionCall {
  id: string;
  action: Action;
}

/** Asks the world to carry out an action. The world may refuse. */
export type Act = (call: ActionCall) => ActionResult | Promise<ActionResult>;

/** What a turn cost, for a mind that runs on a model someone pays for. */
export interface Spend {
  model: string;
  usage: Usage;
  dollars: number;
}

/**
 * What an earlier turn cost, learned after that turn was over. A model may
 * not say what a turn cost until a moment after it ends, and the next turn
 * does not wait for it.
 */
export interface Settled {
  heartbeat: number;
  spend: Spend;
}

export interface Turn {
  /** Why Bigfish did what Bigfish did, in a few of Bigfish's own words. */
  thought: string | null;
  /**
   * What the turn cost, if that is known by the time it ends. A mind that
   * costs nothing leaves this out.
   */
  spend?: Spend | null;
  /** What earlier turns cost, where that has only now become known. */
  settled?: readonly Settled[];
}

/**
 * A turn that went wrong. A mind throws this, rather than any other error,
 * when there is a cost to count: this turn's, or an earlier one's that has
 * only now become known.
 */
export class TurnError extends Error {
  readonly spend: Spend | null;
  readonly settled: readonly Settled[];

  constructor(
    message: string,
    spend: Spend | null = null,
    settled: readonly Settled[] = []
  ) {
    super(message);
    this.name = "TurnError";
    this.spend = spend;
    this.settled = settled;
  }
}

/**
 * Bigfish's brain. Once per heartbeat it is shown an observation, may act once,
 * and says what it was thinking. The world knows nothing about how a mind
 * decides, so one mind can be swapped for another.
 */
export interface Mind {
  /**
   * Takes one turn. The signal aborts when the turn has run out of time: a
   * mind that waits on anything should stop waiting when it does.
   */
  takeTurn: (
    observation: Observation,
    act: Act,
    signal?: AbortSignal
  ) => Promise<Turn>;
  /**
   * Checks this mind's words before anyone sees them. Every mind has to say
   * how its words are checked, so that none can be shown unchecked by default.
   */
  moderate: Moderate;
}
