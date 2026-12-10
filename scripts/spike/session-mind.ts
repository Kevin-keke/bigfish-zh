import type OpenAI from "openai";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import {
  ANSWER_SCHEMA,
  describeObservation,
  parseAction,
  parseAnswer,
} from "../../src/server/mind/brief.ts";
import type { Price, Usage } from "../../src/server/mind/cost.ts";
import { NO_USAGE, addUsage, costOf } from "../../src/server/mind/cost.ts";
import type { Act, Mind, Turn } from "../../src/server/mind/mind.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { Effort } from "../../src/server/mind/session-mind.ts";
import { describeError } from "../../src/server/mind/session-mind.ts";
import type {
  ToolCall,
  ToolReply,
  ToolResult,
  TurnOutcome,
} from "../../src/server/mind/turn.ts";
import { followTurn, toUsage, withUsage } from "../../src/server/mind/turn.ts";
import type { Action, ActionResult } from "../../src/world/actions.ts";
import { labelAction } from "../../src/world/actions.ts";
import type { TurnKind } from "./brief.ts";
import {
  THOUGHT_SCHEMA,
  TOOLS,
  instructionsFor,
  parseThought,
} from "./brief.ts";
import type { Budget } from "./budget.ts";

/**
 * Bigfish's mind as one long session on the Agents API, taking either kind of
 * turn, with a stopwatch on every one. It is the thing being tested, and was
 * the first draft of the mind in `src/server/mind/`.
 */

export interface MindOptions {
  client: OpenAI;
  model: string;
  kind: TurnKind;
  effort: Effort;
  price: Price;
  budget: Budget;
  /**
   * Start a new session once one model call reads more input than this. A
   * turn of the `tool` kind is two calls, so its input is counted per call.
   */
  rotateAtTokens: number;
  /** Give up on a turn that takes longer than this. */
  timeoutMs: number;
  /** Leave sessions in place afterwards, to look at in the dashboard. */
  keepSessions: boolean;
  log: (line: string) => void;
}

/** What one turn took and what came of it. */
export interface TurnSample {
  turn: number;
  session: number;
  turnInSession: number;
  ok: boolean;
  error: string | null;
  /** Milliseconds from sending the turn until the turn was created. */
  createdMs: number | null;
  /** Until the action was known and could be applied to the world. */
  actionMs: number | null;
  /** Until the turn ended. */
  endedMs: number | null;
  /** Until the session could take another turn. */
  idleMs: number | null;
  usage: Usage | null;
  dollars: number;
  /** How many tool calls the model made. */
  calls: number;
  /** How many items of each type the turn produced. */
  items: Record<string, number>;
  action: string | null;
  /** Whether the world let Bigfish do it. */
  accepted: boolean | null;
  thought: string | null;
}

/** One session's totals: ours, and the API's own for comparison. */
export interface SessionRecord {
  id: string;
  turns: number;
  usage: Usage;
  dollars: number;
  reportedUsage: Usage | null;
  limitCents: number | null;
  consumedCents: number | null;
}

export interface SessionMind extends Mind {
  readonly samples: TurnSample[];
  readonly sessions: SessionRecord[];
  /** Makes the next turn begin a new session, as a new day does for Bigfish. */
  startAfresh: () => void;
  /** Closes the last session. Call once when the run is over. */
  close: () => Promise<void>;
}

export class BudgetSpentError extends Error {
  constructor() {
    super("The budget for this run is spent.");
    this.name = "BudgetSpentError";
  }
}

const NO_PROGRAMS = {
  enabled: false,
  type: "programmatic_tool_calling",
} as const;

/** The settings the plan gives the mind: no subagents, no code, few words. */
export const agentFor = (
  model: string,
  kind: TurnKind,
  effort: Effort
): SessionCreateParams.Agent => ({
  instructions: instructionsFor(kind),
  model,
  multi_agent: { enabled: false },
  reasoning: { effort },
  text: {
    format: {
      schema: kind === "tool" ? THOUGHT_SCHEMA : ANSWER_SCHEMA,
      type: "json_schema",
    },
    verbosity: "low",
  },
  tools: kind === "tool" ? [...TOOLS, NO_PROGRAMS] : [NO_PROGRAMS],
});

interface OpenSession {
  id: string;
  turns: number;
  usage: Usage;
  dollars: number;
}

interface Acted {
  action: Action;
  result: ActionResult;
}

/** What came of a turn, whichever kind it was. */
interface Taken {
  outcome: TurnOutcome;
  /** What Bigfish did, if anything. */
  acted: Acted | null;
  thought: string;
  /** Why the answer could not be used, if it could not. */
  problem: string | null;
}

const CARRIED_THOUGHTS = 3;

const round = (value: number | null): number | null =>
  value === null ? null : Math.round(value);

export const createSessionMind = (options: MindOptions): SessionMind => {
  const { budget, client, log, kind } = options;
  const { sessions: api } = client.beta.agents;
  const agent = agentFor(options.model, kind, options.effort);

  const samples: TurnSample[] = [];
  const sessions: SessionRecord[] = [];
  const thoughts: string[] = [];
  let session: OpenSession | null = null;
  let sessionCount = 0;
  let rotate = false;
  let lastMove: string | null = null;

  /** Reads the session's own totals, then removes it unless asked not to. */
  const retire = async (open: OpenSession): Promise<void> => {
    const record: SessionRecord = {
      consumedCents: null,
      dollars: open.dollars,
      id: open.id,
      limitCents: null,
      reportedUsage: null,
      turns: open.turns,
      usage: open.usage,
    };

    try {
      const found = await api.retrieve(open.id);
      record.reportedUsage = toUsage(found.usage);
      record.limitCents = found.spend_control.limit;
      record.consumedCents = found.spend_control.consumed;

      if (found.status !== "idle" && found.status !== "failed") {
        await api.events.create(open.id, {
          events: [{ type: "agent.session.input.cancel" }],
        });
      }

      if (!options.keepSessions) {
        await api.delete(open.id);
      }
    } catch (error) {
      log(`  could not tidy session ${open.id}: ${describeError(error)}`);
    }

    sessions.push(record);
  };

  const reply = async (id: string, result: ToolResult): Promise<void> => {
    await api.events.create(id, { events: [result] });
  };

  /** Sends one message and follows the turn it starts to the end. */
  const runTurn = async (
    text: string,
    onCall: (call: ToolCall) => ToolReply | Promise<ToolReply>
  ): Promise<TurnOutcome> => {
    const signal = AbortSignal.timeout(options.timeoutMs);
    const sentAt = performance.now();
    const elapsed = (): number => performance.now() - sentAt;

    if (session === null) {
      sessionCount += 1;

      const events = await api.create(
        {
          agent,
          environment: { type: "none" },
          input: text,
          metadata: { purpose: "pikku-spike", kind },
          spend_control: { limit: budget.sessionLimitCents() },
          stream: true,
          stream_options: { include_obfuscation: false },
        },
        { headers: { "Idempotency-Key": crypto.randomUUID() }, signal }
      );

      return await followTurn({
        elapsed,
        events,
        onCall,
        onSession: (id) => {
          session = { dollars: 0, id, turns: 0, usage: NO_USAGE };
        },
        reply,
        sessionId: null,
      });
    }

    const { id } = session;

    const events = await api.events.stream(
      id,
      { include_obfuscation: false },
      { signal }
    );

    await api.events.create(
      id,
      {
        events: [
          {
            input: [{ content: [{ text, type: "input_text" }], role: "user" }],
            type: "agent.session.input.message",
          },
        ],
        "Idempotency-Key": crypto.randomUUID(),
      },
      { signal }
    );

    return await followTurn({ elapsed, events, onCall, reply, sessionId: id });
  };

  /** The message for this turn, with anything the session has not seen. */
  const messageFor = (observation: Observation): string => {
    const lines: string[] = [];

    if (session === null && thoughts.length > 0) {
      lines.push(`Earlier, you were thinking: ${thoughts.join(" ")}`);
    }

    if (lastMove !== null) {
      lines.push(lastMove);
    }

    lines.push(describeObservation(observation));

    return lines.join("\n");
  };

  /** A turn of the `tool` kind: the model acts through a tool call. */
  const takeToolTurn = async (text: string, act: Act): Promise<Taken> => {
    let acted: Acted | null = null;

    const outcome = await runTurn(text, async (call) => {
      const parsed = parseAction(call.name, call.args);

      if (!parsed.ok) {
        return { error: parsed.reason, ok: false };
      }

      const result = await act({ action: parsed.value, id: call.callId });
      acted ??= { action: parsed.value, result };

      return result.ok
        ? { ok: true, output: result.summary }
        : { error: result.reason, ok: false };
    });

    const thought = parseThought(outcome.text) ?? outcome.text.trim();

    return { acted, outcome, problem: null, thought };
  };

  /** A turn of the `structured` kind: the answer itself is the action. */
  const takeStructuredTurn = async (text: string, act: Act): Promise<Taken> => {
    const outcome = await runTurn(text, () => ({
      error: "There are no tools here.",
      ok: false,
    }));

    if (outcome.status !== "completed") {
      return { acted: null, outcome, problem: null, thought: "" };
    }

    const decision = parseAnswer(outcome.text);

    if (!decision.ok) {
      const problem = `${decision.reason} It was: ${outcome.text}`;

      return { acted: null, outcome, problem, thought: "" };
    }

    const { action, thought } = decision.value;

    const result = await act({
      action,
      id: outcome.turnId ?? crypto.randomUUID(),
    });

    // This kind of turn hears how its move went at the start of the next.
    lastMove = result.ok
      ? `Your last move worked: ${result.summary}`
      : `Your last move did not work: ${result.reason}`;

    return {
      acted: { action, result },
      outcome,
      problem: null,
      thought: thought ?? "",
    };
  };

  const record = (sample: TurnSample): void => {
    samples.push(sample);

    const seconds =
      sample.endedMs === null ? "?" : (sample.endedMs / 1000).toFixed(1);

    const tokens =
      sample.usage === null
        ? "no usage"
        : `${sample.usage.input} in, ${sample.usage.cached} cached, ${sample.usage.output} out`;

    const what = sample.ok
      ? `${sample.action ?? "nothing"} | ${sample.thought ?? ""}`
      : `FAILED ${sample.error ?? ""}`;

    log(
      `  ${String(sample.turn).padStart(3)}  ${seconds.padStart(5)}s  ${tokens}  ${what}`
    );
  };

  const blank = (turn: number): TurnSample => ({
    accepted: null,
    action: null,
    actionMs: null,
    calls: 0,
    createdMs: null,
    dollars: 0,
    endedMs: null,
    error: null,
    idleMs: null,
    items: {},
    ok: false,
    session: sessionCount,
    thought: null,
    turn,
    turnInSession: (session?.turns ?? 0) + 1,
    usage: null,
  });

  /** Writes up a turn that ran to its end, whether or not it went well. */
  const sampleOf = (
    turn: number,
    taken: Taken,
    usage: Usage | null,
    dollars: number
  ): TurnSample => {
    const { acted, outcome, problem, thought } = taken;
    const { marks } = outcome;

    return {
      ...blank(turn),
      accepted: acted?.result.ok ?? null,
      action: acted === null ? null : labelAction(acted.action),
      actionMs: round(kind === "tool" ? marks.firstCall : marks.answer),
      calls: outcome.calls,
      createdMs: round(marks.created),
      dollars,
      endedMs: round(marks.ended),
      error: outcome.error ?? problem,
      idleMs: round(marks.idle),
      items: outcome.items,
      ok: outcome.status === "completed" && problem === null,
      thought: thought === "" ? null : thought,
      usage,
    };
  };

  /** Adds a turn to the open session's running totals. */
  const tally = (usage: Usage | null, dollars: number): void => {
    if (session !== null) {
      session = {
        ...session,
        dollars: session.dollars + dollars,
        turns: session.turns + 1,
        usage: addUsage(session.usage, usage ?? NO_USAGE),
      };
    }
  };

  const takeTurn = async (
    observation: Observation,
    act: Act
  ): Promise<Turn> => {
    if (budget.isSpent()) {
      throw new BudgetSpentError();
    }

    if (rotate && session !== null) {
      await retire(session);
      session = null;
    }

    rotate = false;

    const turn = samples.length + 1;
    const text = messageFor(observation);
    lastMove = null;

    try {
      const taken =
        kind === "tool"
          ? await takeToolTurn(text, act)
          : await takeStructuredTurn(text, act);

      const { outcome } = taken;
      const { usage } = await withUsage(api.turns, outcome);
      const dollars = usage === null ? 0 : costOf(usage, options.price);
      budget.spend(dollars);

      const sample = sampleOf(turn, taken, usage, dollars);
      record(sample);
      tally(usage, dollars);

      if (!sample.ok) {
        throw new Error(sample.error ?? `The turn was ${outcome.status}.`);
      }

      if (sample.thought !== null) {
        thoughts.push(sample.thought);
        thoughts.splice(0, thoughts.length - CARRIED_THOUGHTS);
      }

      const perCall = usage === null ? 0 : usage.input / (outcome.calls + 1);
      rotate = perCall > options.rotateAtTokens;

      return { thought: sample.thought };
    } catch (error) {
      if (samples.length < turn) {
        record({ ...blank(turn), error: describeError(error) });
      }

      // A session that has gone wrong is not worth untangling. Start again.
      rotate = true;
      throw error;
    }
  };

  return {
    close: async () => {
      if (session !== null) {
        await retire(session);
        session = null;
      }
    },
    // Nothing a rehearsal says is shown to anyone but the person running it.
    moderate: () => Promise.resolve(true),
    samples,
    sessions,
    startAfresh: () => {
      rotate = true;
    },
    takeTurn,
  };
};
