import type OpenAI from "openai";

import { beat, createLoop } from "../../src/server/heartbeat.ts";
import { dayIndex, dayStartOf } from "../../src/world/clock.ts";
import { createWorld } from "../../src/world/world.ts";
import type { MindOptions, SessionRecord, TurnSample } from "./session-mind.ts";
import { createSessionMind } from "./session-mind.ts";

/**
 * A rehearsal: the real heartbeat and the real world, with a session on the
 * Agents API as the mind, run for a set number of turns. The world's clock
 * jumps straight to each next heartbeat instead of waiting for it, so a
 * hundred turns take minutes and no turn is skipped.
 */

export interface RehearsalOptions extends Omit<MindOptions, "client"> {
  client: OpenAI;
  turns: number;
}

export interface Rehearsal {
  model: string;
  kind: MindOptions["kind"];
  effort: MindOptions["effort"];
  samples: TurnSample[];
  sessions: SessionRecord[];
  /** Why it stopped short, or null if it ran every turn. */
  stopped: string | null;
}

const SEED = 20_261_203;

/** The start of a day, which is when Bigfish wakes. */
const START = dayStartOf(200);

/** Stop when this many turns in a row go wrong. */
const FAILURES_ALLOWED = 3;

export const rehearse = async (
  options: RehearsalOptions
): Promise<Rehearsal> => {
  const { budget, turns } = options;
  const mind = createSessionMind(options);
  let at = START;
  let day = dayIndex(at);
  let world = createWorld(SEED, at);
  let loop = createLoop(at);
  let stopped: string | null = null;

  try {
    while (mind.samples.length < turns) {
      if (budget.isSpent()) {
        stopped = "The budget ran out.";
        break;
      }

      // oxlint-disable-next-line no-await-in-loop -- heartbeats run in order.
      const next = await beat(world, loop, mind, at);
      ({ loop, world } = next);

      if (loop.failures >= FAILURES_ALLOWED) {
        stopped = `${FAILURES_ALLOWED} turns in a row went wrong.`;
        break;
      }

      at = Math.max(at + 1, loop.nextBeatAt);

      // Each day gets a session of its own, as it will for real. Only the
      // last of a day's four sleeps ends it.
      if (dayIndex(at) !== day) {
        day = dayIndex(at);
        mind.startAfresh();
      }
    }
  } finally {
    await mind.close();
  }

  return {
    effort: options.effort,
    model: options.model,
    samples: mind.samples,
    sessions: mind.sessions,
    kind: options.kind,
    stopped,
  };
};
