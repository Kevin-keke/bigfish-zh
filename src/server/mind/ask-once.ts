import type OpenAI from "openai";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import { askOnceChat } from "./ask-once-chat.ts";
import { isDeepSeek } from "./chat-client.ts";
import { noTools, removeSession, removeStrays } from "./session-mind.ts";
import type { ToolResult, TurnOutcome } from "./turn.ts";
import { followTurn, usageOf } from "./turn.ts";

/**
 * Asks a model one question in a session of its own, and removes the session
 * once it has answered. It is for jobs beside the mind, such as the one that
 * goes over the day while Bigfish sleeps.
 */

export interface AskOptions {
  client: OpenAI;
  agent: SessionCreateParams.Agent;
  /** The question: plain text, or messages that may carry a picture. */
  input: NonNullable<SessionCreateParams["input"]>;
  /** Says what the session is for, so that a stray one can be found. */
  metadata: Record<string, string>;
  /** The most the session may spend, in cents. */
  limitCents: number;
  signal?: AbortSignal;
  log: (line: string) => void;
}

/**
 * A session with the same labels that is older than this was left behind by
 * an earlier question, and is removed. It is far longer than a question is
 * given, so one that is still being answered is never taken for a stray.
 */
const STRAY_AFTER_SECONDS = 600;

/** How long to wait for the answer's cost, which the API adds afterwards. */
const COST_WAIT = { everyMs: 300, forMs: 8000 };

/**
 * The model's answer, with what it cost if that could be found out. It throws
 * if the question could not be asked at all.
 */
export const askOnce = async (options: AskOptions): Promise<TurnOutcome> => {
  const { client } = options;

  // DeepSeek speaks Chat Completions, not Agents Sessions.
  if (isDeepSeek(client)) {
    return await askOnceChat({
      agent: options.agent,
      client,
      input: options.input,
      signal: options.signal,
    });
  }

  const { log, signal } = options;
  const { sessions: api } = client.beta.agents;
  const sentAt = performance.now();
  let opened: string | null = null;

  try {
    const events = await api.create(
      {
        agent: options.agent,
        environment: { type: "none" },
        input: options.input,
        metadata: options.metadata,
        spend_control: { limit: options.limitCents },
        stream: true,
        stream_options: { include_obfuscation: false },
      },
      { signal }
    );

    const outcome = await followTurn({
      elapsed: () => performance.now() - sentAt,
      events,
      onCall: noTools,
      onSession: (id) => {
        opened = id;
      },
      reply: async (id: string, result: ToolResult) => {
        await api.events.create(id, { events: [result] });
      },
      sessionId: null,
    });

    if (outcome.turnId === null) {
      return outcome;
    }

    // The cost has to be read before the session goes, and its turns with it.
    const usage = await usageOf(
      api.turns,
      { sessionId: outcome.sessionId, turnId: outcome.turnId },
      COST_WAIT
    );

    return { ...outcome, usage };
  } finally {
    if (opened !== null) {
      await removeSession(api, opened, log);
    }

    await removeStrays(api, options.metadata, STRAY_AFTER_SECONDS, log);
  }
};
