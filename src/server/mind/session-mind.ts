import type OpenAI from "openai";
import { APIError, APIUserAbortError } from "openai";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import type { Action, ActionResult } from "../../world/actions.ts";
import { formatClock } from "../../world/clock.ts";
import type { WorldEvent, WorldEventKind } from "../../world/world.ts";
import { tellBigfish } from "../../world/world.ts";
import type { Schema } from "../json.ts";
import type { Abilities, Growth } from "./brief.ts";
import {
  ANSWER_SCHEMA,
  INSTRUCTIONS,
  NO_ABILITIES,
  NO_GROWTH,
  answerSchemaFor,
  describeFound,
  describeLasting,
  describeObservation,
  describeWaiting,
  describeWonders,
  instructionsWith,
  parseAnswer,
} from "./brief.ts";
import type { Price, Usage } from "./cost.ts";
import { costOf } from "./cost.ts";
import type { Act, Mind, Settled, Spend, Turn } from "./mind.ts";
import { TurnError } from "./mind.ts";
import type { Moderate } from "./moderation.ts";
import type { Observation } from "./observation.ts";
import type { ToolReply, ToolResult, TurnOutcome } from "./turn.ts";
import { followTurn, usageOf } from "./turn.ts";

/**
 * Bigfish's mind as a long session on OpenAI's Agents API. Each heartbeat is one
 * turn of the session: a message saying how things are, and an answer with
 * the one thing Bigfish does next and the thought behind it.
 *
 * A session remembers its own turns, so the model sees its recent life
 * without being told it again. A new session is started each morning, when
 * one has grown too big to be cheap, and after anything has gone wrong with
 * one.
 */

export const EFFORTS = ["none", "minimal", "low", "medium", "high"] as const;

export type Effort = (typeof EFFORTS)[number];

/** A turn whose cost was not known when it ended. */
interface Owed {
  heartbeat: number;
  sessionId: string;
  turnId: string;
}

/** A choice the model has made, kept from before it is carried out. */
interface Decided {
  heartbeat: number;
  action: Action;
  /** Null for a turn taken in silence. */
  thought: string | null;
}

/**
 * What the mind has to remember between turns, and across a restart of the
 * server it runs on.
 */
/** Something that happened earlier in the day, as Bigfish was told it. */
export interface Earlier {
  at: number;
  text: string;
  /**
   * What it is the newest telling of, for something only Bigfish saw: a second
   * look round a place takes the place of the first. Null for a thing that
   * is kept for itself.
   */
  latestOf: string | null;
}

export interface SessionState {
  /** The session in use, if there is one. */
  sessionId: string | null;
  /** The day of Bigfish's the session was started on. */
  day: number | null;
  /** A short name for the settings the session was started with. */
  settings: string | null;
  /**
   * Whether the session is not to be used again. It is set before every turn
   * and cleared when the turn ends well, so a turn that is cut short, however
   * that happens, leaves it set.
   */
  stale: boolean;
  /** How much input the session's last few turns read, newest last. */
  inputs: number[];
  /** Bigfish's last few thoughts, to hand on to a new session. */
  thoughts: string[];
  /** What the day has held so far, to hand on to a new session. */
  today: Earlier[];
  /** How the last move went, to be told at the start of the next turn. */
  lastMove: string | null;
  owed: Owed[];
  /**
   * What earlier turns cost, found and not yet passed on. A turn that runs
   * out of time has nobody listening for them, so they wait here for the
   * next turn that ends in time.
   */
  unheard: Settled[];
  decided: Decided | null;
}

const NEW_STATE: SessionState = {
  day: null,
  decided: null,
  inputs: [],
  lastMove: null,
  owed: [],
  sessionId: null,
  settings: null,
  stale: false,
  thoughts: [],
  today: [],
  unheard: [],
};

/** Where the mind keeps its state. */
export interface MindMemory {
  load: () => Partial<SessionState> | null;
  save: (state: SessionState) => void;
}

export interface SessionMindOptions {
  client: OpenAI;
  model: string;
  effort: Effort;
  price: Price;
  /**
   * A name for this world, put on every session it opens, so that it can
   * find its own sessions among any others the same key has made.
   */
  world: string;
  memory: MindMemory;
  /**
   * What Bigfish has become and worked out so far, which goes into the
   * instructions. It is asked for every turn, and a change starts a new
   * session.
   */
  growth?: () => Growth;
  /**
   * What this Bigfish can do that not every Bigfish can, which goes into the
   * instructions and the answer it may give. It is asked for every turn
   * too, and a change starts a new session.
   */
  abilities?: () => Abilities;
  moderate: Moderate;
  /**
   * Start a new session once each of the last few turns has read more input
   * than this.
   */
  rotateAtTokens?: number;
  log?: (line: string) => void;
}

/** A turn reading more than this is costing more than it needs to. */
const ROTATE_AT_TOKENS = 20_000;

/**
 * How many turns' input to judge a session's size by. Now and then the API
 * counts a turn's input twice over, so the smallest of a few is the one that
 * shows how big the session really is.
 */
const INPUTS_KEPT = 3;

/** How many thoughts a new session is told about. */
const CARRIED_THOUGHTS = 3;

/** The most one session may spend, in cents. One normally costs about a cent. */
const SESSION_LIMIT_CENTS = 100;

/** How long to wait for a turn's cost when its session is about to go. */
const LAST_CALL_MS = 5000;

/** How often to ask for it in that time. */
const ASK_EVERY_MS = 300;

/** A cost that has not turned up after this many turns is given up on. */
const OWED_FOR_TURNS = 20;

/** A session nobody has a use for is left this long before it is removed. */
const STRAY_AFTER_SECONDS = 120;

/** The status the API gives for something that is not there. */
const NOT_FOUND = 404;

/** How much of an answer that could not be read to quote in the log. */
const QUOTED_CHARACTERS = 200;

/**
 * Why a turn's answer could not be used, with what there was of it. A turn
 * can end with no answer at all, and then there is nothing to quote, so it
 * says what the turn produced in its place: how many items of each type,
 * and the last thing the agent said while it worked, if it said anything.
 */
export const unreadable = (
  reason: string,
  outcome: Pick<TurnOutcome, "commentary" | "items" | "text">
): string => {
  if (outcome.text.trim() !== "") {
    return `${reason} It was: ${outcome.text.slice(0, QUOTED_CHARACTERS)}`;
  }

  const items = Object.entries(outcome.items)
    .map(([type, count]) => `${count} ${type}`)
    .join(", ");

  const produced = `The turn ended with no answer. It produced: ${items === "" ? "nothing" : items}.`;

  return outcome.commentary === null
    ? produced
    : `${produced} The last thing said while working was: ${outcome.commentary.slice(0, QUOTED_CHARACTERS)}`;
};

export const describeError = (cause: unknown): string => {
  // The only thing that aborts a request here is a turn running out of time.
  if (cause instanceof APIUserAbortError) {
    return "Timed out.";
  }

  // The message of an API error already begins with its status.
  if (cause instanceof APIError) {
    return `${cause.code ?? cause.type ?? "error"}: ${cause.message}`;
  }

  if (cause instanceof Error) {
    return cause.name === "TimeoutError"
      ? "Timed out."
      : `${cause.name}: ${cause.message}`;
  }

  return String(cause);
};

/** The setting that stops a session writing programs to call tools with. */
export const NO_PROGRAMS = {
  enabled: false,
  type: "programmatic_tool_calling",
} as const;

type SessionsApi = OpenAI["beta"]["agents"]["sessions"];

/** Stops whatever a session is doing and deletes it. It never throws. */
export const removeSession = async (
  api: SessionsApi,
  id: string,
  log: (line: string) => void
): Promise<void> => {
  try {
    const found = await api.retrieve(id);

    if (found.status !== "idle" && found.status !== "failed") {
      await api.events.create(id, {
        events: [{ type: "agent.session.input.cancel" }],
      });
    }

    await api.delete(id);
  } catch (error) {
    // One that has already gone is as removed as it can be.
    if (!(error instanceof APIError && error.status === NOT_FOUND)) {
      log(`Could not remove session ${id}: ${describeError(error)}`);
    }
  }
};

/**
 * Removes the sessions that carry these labels and were opened longer ago
 * than a number of seconds. A request to open a session can fail on our side
 * and still open one, and a session whose owner was stopped half-way is still
 * there. It never throws.
 */
export const removeStrays = async (
  api: SessionsApi,
  metadata: Record<string, string>,
  olderThanSeconds: number,
  log: (line: string) => void
): Promise<void> => {
  try {
    const before = Date.now() / 1000 - olderThanSeconds;
    const strays: string[] = [];

    for await (const session of api.list({ limit: 100, metadata })) {
      if (session.created_at < before) {
        strays.push(session.id);
      }
    }

    await Promise.all(strays.map((id) => removeSession(api, id, log)));
  } catch (error) {
    log(`Could not look for stray sessions: ${describeError(error)}`);
  }
};

/** The mind's settings: no tools, no subagents, no code, and few words. */
export const agentFor = (
  model: string,
  effort: Effort,
  instructions: string = INSTRUCTIONS,
  schema: Schema = ANSWER_SCHEMA
): SessionCreateParams.Agent => ({
  instructions,
  model,
  multi_agent: { enabled: false },
  reasoning: { effort },
  text: {
    format: { schema, type: "json_schema" },
    verbosity: "low",
  },
  tools: [NO_PROGRAMS],
});

const HASH_START = 7;
const HASH_STEP = 31;
const HASH_SIZE = 2_147_483_647;
const HEX = 16;

/**
 * A short name for some settings, which is a different one whenever they
 * change. A session keeps the instructions it was started with, so a change
 * to Bigfish's persona only takes hold in a new one.
 */
export const nameSettings = (settings: SessionCreateParams.Agent): string => {
  let hash = HASH_START;

  for (const character of JSON.stringify(settings)) {
    hash = (hash * HASH_STEP + (character.codePointAt(0) ?? 0)) % HASH_SIZE;
  }

  return hash.toString(HEX);
};

/** The ID an action goes by: one for each heartbeat, however often it is tried. */
export const callIdFor = (heartbeat: number): string => `beat-${heartbeat}`;

/** A session has no tools, so any call it makes is turned down. */
export const noTools = (): ToolReply => ({
  error: "There are no tools here.",
  ok: false,
});

/** The news that is kept whole, each for itself, for the rest of the day. */
const KEPT_WHOLE: ReadonlySet<WorldEventKind> = new Set([
  "gift",
  "happened",
  "made",
  "posted",
  "read",
]);

/** The most of a day that is handed on to a new session. */
const EARLIER_KEPT = 30;

/**
 * What the day has held so far, with the news of one more turn. What Bigfish
 * read, made, was given and had happen is kept, and so is the last of each
 * thing only Bigfish saw: what a look round a place showed, what was come
 * across off the track, what the animals were up to.
 */
export const earlierWith = (
  earlier: readonly Earlier[],
  news: readonly WorldEvent[]
): Earlier[] => {
  let kept = [...earlier];

  for (const event of news) {
    const whole = KEPT_WHOLE.has(event.kind);

    // News that a failed turn did not take in is told again, and kept once.
    const already = kept.some(
      (one) => one.at === event.at && one.text === event.text
    );

    if (whole && !already) {
      kept.push({ at: event.at, latestOf: null, text: event.text });
    }

    if (!whole && event.aside !== undefined) {
      kept = kept.filter((one) => one.latestOf !== event.text);
      kept.push({
        at: event.at,
        latestOf: event.text,
        text: tellBigfish(event),
      });
    }
  }

  return kept.slice(-EARLIER_KEPT);
};

/**
 * What the day held before a turn's own news. News that a failed turn did
 * not take in was kept from that turn, and comes again with the next. It is
 * left out here, so that it is told once, as news.
 */
const notNews = (
  earlier: readonly Earlier[],
  news: readonly WorldEvent[]
): Earlier[] =>
  earlier.filter(
    (one) =>
      !news.some((event) => event.at === one.at && event.text === one.text)
  );

const isFull = (inputs: readonly number[], limit: number): boolean =>
  inputs.length >= INPUTS_KEPT && Math.min(...inputs) > limit;

/** The message for a turn, with anything the session has not been told. */
const messageFor = (
  state: SessionState,
  observation: Observation,
  fresh: boolean,
  earlier: readonly Earlier[]
): string => {
  const lines: string[] = [];

  if (fresh && observation.known.length > 0) {
    lines.push(`What you remember best: ${observation.known.join(" ")}`);
  }

  const found = fresh ? describeFound(observation) : null;

  if (found !== null) {
    lines.push(found);
  }

  const lasting = fresh ? describeLasting(observation) : null;

  if (lasting !== null) {
    lines.push(lasting);
  }

  const wonders = fresh ? describeWonders(observation) : null;

  if (wonders !== null) {
    lines.push(wonders);
  }

  const waiting = fresh ? describeWaiting(observation) : null;

  if (waiting !== null) {
    lines.push(waiting);
  }

  if (fresh && earlier.length > 0) {
    lines.push(
      "Earlier today:",
      ...earlier.map((one) => `- ${formatClock(one.at)}: ${one.text}`)
    );
  }

  if (fresh && state.thoughts.length > 0) {
    lines.push(`Earlier, you were thinking: ${state.thoughts.join(" ")}`);
  }

  if (state.lastMove !== null) {
    lines.push(state.lastMove);
  }

  lines.push(describeObservation(observation));

  return lines.join("\n");
};

/** What to remember once a move has been made. */
const afterMove = (
  state: SessionState,
  thought: string | null,
  result: ActionResult
): Partial<SessionState> => ({
  // The model hears how its move went at the start of its next turn.
  lastMove: result.ok
    ? `Your last move worked: ${result.summary}`
    : `Your last move did not work: ${result.reason}`,
  thoughts:
    thought === null || state.thoughts.at(-1) === thought
      ? state.thoughts
      : [...state.thoughts, thought].slice(-CARRIED_THOUGHTS),
});

/** Waits for some work to be over, whether or not it went well. */
const quietly = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // Whoever asked for the work hears how it went.
  }
};

/** What a turn tells of itself as it starts. */
interface Started {
  onSession: (id: string) => void;
  onTurn: (id: string) => void;
}

/** What became of the turns whose cost was owed. */
interface Paid {
  settled: Settled[];
  /** The input each of those turns read. */
  inputs: number[];
  /** The ones whose cost is still not known. */
  still: Owed[];
}

export const createSessionMind = (options: SessionMindOptions): Mind => {
  const { client, memory, model } = options;
  const { sessions: api } = client.beta.agents;
  const rotateAt = options.rotateAtTokens ?? ROTATE_AT_TOKENS;
  const metadata = { purpose: "pikku-mind", world: options.world };

  const log =
    options.log ??
    ((line: string): void => {
      console.warn(line);
    });

  const spendOf = (usage: Usage): Spend => ({
    dollars: costOf(usage, options.price),
    model,
    usage,
  });

  /**
   * Finds out what earlier turns cost. The API adds a turn's cost about a
   * second after the turn ends, so it is asked for during the turn after.
   */
  const settle = async (
    owed: readonly Owed[],
    heartbeat: number,
    forMs: number
  ): Promise<Paid> => {
    const found = await Promise.all(
      owed.map((turn) =>
        usageOf(api.turns, turn, { everyMs: ASK_EVERY_MS, forMs })
      )
    );

    const paid: Paid = { inputs: [], settled: [], still: [] };

    for (const [index, turn] of owed.entries()) {
      const usage = found[index] ?? null;

      if (usage !== null) {
        paid.inputs.push(usage.input);
        paid.settled.push({
          heartbeat: turn.heartbeat,
          spend: spendOf(usage),
        });
      } else if (heartbeat - turn.heartbeat < OWED_FOR_TURNS) {
        paid.still.push(turn);
      }
    }

    return paid;
  };

  const remove = (id: string): Promise<void> => removeSession(api, id, log);

  /**
   * Removes any of this world's sessions that are no longer wanted. One just
   * opened is left, as it may be the one this mind is about to use.
   */
  const sweep = (): Promise<void> =>
    removeStrays(api, metadata, STRAY_AFTER_SECONDS, log);

  /**
   * Clears away the session that is being left, once its turns' costs have
   * been read, and at the start of each day anything else left lying about.
   */
  const tidy = async (
    old: string | null,
    paying: Promise<Paid>,
    newDay: boolean
  ): Promise<void> => {
    await paying;

    if (old !== null) {
      await remove(old);
    }

    if (newDay) {
      await sweep();
    }
  };

  const reply = async (id: string, result: ToolResult): Promise<void> => {
    await api.events.create(id, { events: [result] });
  };

  /** Sends one message and follows the turn it starts to the end. */
  const runTurn = async (
    agent: SessionCreateParams.Agent,
    sessionId: string | null,
    text: string,
    signal: AbortSignal | undefined,
    { onSession, onTurn }: Started
  ): Promise<TurnOutcome> => {
    const sentAt = performance.now();
    const elapsed = (): number => performance.now() - sentAt;

    if (sessionId === null) {
      const events = await api.create(
        {
          agent,
          environment: { type: "none" },
          input: text,
          metadata,
          spend_control: { limit: SESSION_LIMIT_CENTS },
          stream: true,
          stream_options: { include_obfuscation: false },
        },
        { signal }
      );

      return await followTurn({
        elapsed,
        events,
        onCall: noTools,
        onSession,
        onTurn,
        reply,
        sessionId: null,
      });
    }

    // The stream has to be open before the message goes, or the start of the
    // turn could be missed.
    const events = await api.events.stream(
      sessionId,
      { include_obfuscation: false },
      { signal }
    );

    await api.events.create(
      sessionId,
      {
        events: [
          {
            input: [{ content: [{ text, type: "input_text" }], role: "user" }],
            type: "agent.session.input.message",
          },
        ],
      },
      { signal }
    );

    return await followTurn({
      elapsed,
      events,
      onCall: noTools,
      onTurn,
      reply,
      sessionId,
    });
  };

  const takeTurn = async (
    observation: Observation,
    act: Act,
    signal?: AbortSignal
  ): Promise<Turn> => {
    const { heartbeat } = observation;
    let state: SessionState = { ...NEW_STATE, ...memory.load() };

    const keep = (changes: Partial<SessionState>): void => {
      state = { ...state, ...changes };
      memory.save(state);
    };

    // The choice for this heartbeat was made before a restart. It is carried
    // out as it was made: the world's record of actions makes sure that
    // happens only once.
    const { decided } = state;

    if (decided !== null && decided.heartbeat === heartbeat) {
      const result = await act({
        action: decided.action,
        id: callIdFor(heartbeat),
      });

      keep(afterMove(state, decided.thought, result));

      return { thought: decided.thought };
    }

    // What Bigfish can do is asked each turn, since it can change in a day:
    // a Bigfish signed in to X is offered what is done there, and a session
    // begun before that is replaced, as one is whenever its settings change.
    const abilities = options.abilities?.() ?? NO_ABILITIES;

    const agent = agentFor(
      model,
      options.effort,
      instructionsWith(options.growth?.() ?? NO_GROWTH, abilities),
      answerSchemaFor(abilities)
    );

    const settings = nameSettings(agent);
    const newDay = state.day !== observation.day;

    const fresh =
      state.sessionId === null ||
      state.stale ||
      newDay ||
      state.settings !== settings ||
      isFull(state.inputs, rotateAt);

    const old = fresh ? state.sessionId : null;
    // A new day begins with nothing earlier in it.
    const earlier = newDay ? [] : state.today;

    const text = messageFor(
      state,
      observation,
      fresh,
      notNews(earlier, observation.news)
    );

    const today = earlierWith(earlier, observation.news);

    // Costs are read, and the old session cleared away, while this turn runs,
    // so neither holds it up.
    const paying = settle(state.owed, heartbeat, fresh ? LAST_CALL_MS : 0);
    const tidying = fresh ? tidy(old, paying, newDay) : Promise.resolve();

    keep(
      fresh
        ? {
            day: observation.day,
            inputs: [],
            sessionId: null,
            settings,
            stale: true,
            today,
          }
        : { stale: true, today }
    );

    /** The turn this message started, once the session has said which. */
    let begun: string | null = null;

    /**
     * This turn's own cost, to be asked for later. A turn that was cut short
     * is still paid for, so it is owed from the moment it is known to have
     * started.
     */
    const own = (outcome: TurnOutcome | null): Owed[] => {
      const sessionId = outcome?.sessionId ?? state.sessionId;
      const turnId = outcome?.turnId ?? begun;

      return sessionId === null || turnId === null
        ? []
        : [{ heartbeat, sessionId, turnId }];
    };

    /** Finishes the bookkeeping for a turn, however it went. */
    const close = async (outcome: TurnOutcome | null): Promise<void> => {
      const paid = await paying;
      await tidying;
      keep({
        inputs: fresh
          ? []
          : [...state.inputs, ...paid.inputs].slice(-INPUTS_KEPT),
        owed: [...paid.still, ...own(outcome)],
        unheard: [...state.unheard, ...paid.settled],
      });
    };

    /**
     * What earlier turns cost, to go with this turn's end. A turn that has
     * run out of time has nobody listening, so it passes nothing on and the
     * costs are kept for the turn after.
     */
    const passOn = (): Settled[] => {
      if (signal?.aborted) {
        return [];
      }

      const settled = state.unheard;
      keep({ unheard: [] });

      return settled;
    };

    let outcome: TurnOutcome | null = null;

    try {
      outcome = await runTurn(agent, state.sessionId, text, signal, {
        onSession: (id) => {
          keep({ sessionId: id });
        },
        onTurn: (id) => {
          begun = id;
        },
      });
    } catch (error) {
      await close(null);
      throw new TurnError(describeError(error), null, passOn());
    }

    await close(outcome);

    if (outcome.status !== "completed") {
      throw new TurnError(
        outcome.error ?? `The turn was ${outcome.status}.`,
        null,
        passOn()
      );
    }

    const answer = parseAnswer(outcome.text);

    if (!answer.ok) {
      throw new TurnError(unreadable(answer.reason, outcome), null, passOn());
    }

    // Kept before it is carried out, so that a restart at this point repeats
    // this choice and does not ask for another.
    const { action, thought } = answer.value;
    // The model has now heard how its last move went.
    keep({
      decided: { action, heartbeat, thought },
      lastMove: null,
      stale: false,
    });
    const result = await act({ action, id: callIdFor(heartbeat) });
    keep(afterMove(state, thought, result));

    return { settled: passOn(), thought };
  };

  // A turn that ran out of time may still be tidying up when the next one is
  // asked for. They share what is remembered, so the next waits its turn.
  let previous: Promise<void> = Promise.resolve();

  const inOrder = (
    observation: Observation,
    act: Act,
    signal?: AbortSignal
  ): Promise<Turn> => {
    const before = previous;

    const turn = (async (): Promise<Turn> => {
      await before;

      return await takeTurn(observation, act, signal);
    })();

    previous = quietly(turn);

    return turn;
  };

  return { moderate: options.moderate, takeTurn: inOrder };
};
