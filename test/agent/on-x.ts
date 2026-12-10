import type { CreatureAgent } from "../../src/server/creature-agent.ts";
import type { Judge, Judged, Offering } from "../../src/server/jobs/gifts.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { Action, ActionResult } from "../../src/world/actions.ts";
import type { XOutcome } from "../../src/world/admin.ts";
import { nextDayAt } from "../../src/world/clock.ts";
import type { Account, FakeX, FakeXOptions } from "../fake-x-api.ts";
import { createFakeX } from "../fake-x-api.ts";

/**
 * What the tests of Bigfish on X share: a pretend X that takes the app the
 * tests' configuration makes up, a mind that does as it is told, a judge
 * that keeps what it is shown, and the steps that sign Bigfish in. No test
 * reaches X: a world that is given no pretend one is refused the network.
 */

export const ORIGIN = "http://pikku.test";

/** The app at X that the tests' configuration sets, which is no app at all. */
const APP = {
  clientId: "pikkus-app",
  clientSecret: "not-a-secret-the-tests-made-it-up",
};

/** Two people who write to Bigfish. */
export const SAM: Account = { id: "301", username: "sam" };
export const MO: Account = { id: "302", username: "Mo_2" };

/** A pretend X that knows the tests' app. */
export const pretendX = (options: Partial<FakeXOptions> = {}): FakeX =>
  createFakeX({ ...APP, ...options });

/** A mind of the tests' own, and what it was shown and told. */
export interface Played {
  mind: Mind;
  /** What it was shown each turn. */
  seen: Observation[];
  /** How each thing it did went. */
  results: ActionResult[];
  /** Each line of words it was asked to check. */
  checked: string[];
}

/**
 * A mind that does the next thing it has been told to each turn, and waits
 * a minute once it has done them all. Its check on words passes everything
 * but words with "foul" in them.
 */
export const playing = (script: readonly Action[] = []): Played => {
  const todo = [...script];

  const played: Played = {
    checked: [],
    mind: {
      moderate: (words) => {
        played.checked.push(words);

        return Promise.resolve(!words.includes("foul"));
      },
      takeTurn: async (observation, act) => {
        played.seen.push(observation);

        played.results.push(
          await act({
            action: todo.shift() ?? { minutes: 1, type: "wait" },
            id: `played-${observation.heartbeat}`,
          })
        );

        return { thought: null };
      },
    },
    results: [],
    seen: [],
  };

  return played;
};

export const SPEND = {
  dollars: 0.001,
  model: "judge-model",
  usage: { cached: 0, input: 7000, output: 30, reasoning: 0 },
};

export const KEEPS: Judged = { caption: null, outcome: "kept" };

/** A judge that makes the same thing of everything, and keeps what it saw. */
export const judging =
  (judged: Judged = KEEPS, shown: Offering[] = []): Judge =>
  (offering) => {
    shown.push(offering);

    return Promise.resolve({ judged, spend: SPEND });
  };

/**
 * Signs Bigfish in to a pretend X, as an admin and the person at X would
 * between them, and says how it went.
 */
export const signIn = async (
  agent: CreatureAgent,
  x: FakeX
): Promise<XOutcome> => {
  agent.useX(x.ask);
  const begun = await agent.connectX(ORIGIN);

  if (!begun.ok) {
    throw new Error("These tests are of a world with an app at X.");
  }

  const { code, state } = x.allow(begun.url);

  return await agent.finishX(state, code);
};

/**
 * Starts a world with a mind and a judge of the tests' own, and signs Bigfish
 * in to a pretend X. It answers with the next morning on the island, when
 * the mind may be given its first turn.
 */
export const wakeOnX = async (
  agent: CreatureAgent,
  x: FakeX,
  played: Played,
  judge: Judge | null = judging()
): Promise<number> => {
  await agent.onStart();
  agent.useMind(played.mind);

  if (judge !== null) {
    agent.useJudge(judge);
  }

  await signIn(agent, x);

  return nextDayAt(Date.now());
};

/** What is on record of each thing written to Bigfish, oldest first. */
export const mentionsIn = (sql: SqlStorage) =>
  sql
    .exec(
      `SELECT id, handle, text, status, why FROM x_mentions
       ORDER BY length(id), id`
    )
    .toArray();

/** What is on record of each thing Bigfish wrote for X, oldest first. */
export const postsIn = (sql: SqlStorage) =>
  sql
    .exec(
      "SELECT text, mention, handle, status, post, error FROM x_posts ORDER BY id"
    )
    .toArray();

/** What the island was told of X, oldest first. */
export const newsIn = (sql: SqlStorage) =>
  sql
    .exec(
      `SELECT kind, text, link FROM events
       WHERE kind IN ('posted', 'mention') ORDER BY id`
    )
    .toArray();
