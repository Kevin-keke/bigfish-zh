import type { Action } from "../../world/actions.ts";
import type { Settled } from "./mind.ts";
import type { Earlier } from "./session-mind.ts";

/**
 * Bigfish's Chat Completions mind keeps its conversation in the Durable Object's
 * SQLite database. This module lives beside the mind, rather than in the
 * database layer, so the mind can be read and tested in Node without pulling
 * in Workers-only types.
 */

/** The part of the Durable Object SQL API this state needs. */
export interface ChatSql {
  exec: <Row extends { state: string }>(
    query: string,
    ...bindings: unknown[]
  ) => { toArray: () => Row[] };
}

/** One message in a Chat Completions conversation. */
export interface ChatMessage {
  content: string;
  role: "assistant" | "system" | "user";
}

/** What a Chat Completions mind keeps between turns and across restarts. */
export interface ChatMindState {
  answer: string | null;
  day: number | null;
  decided: {
    action: Action;
    heartbeat: number;
    thought: string | null;
  } | null;
  earlier: Earlier[];
  heartbeat: number | null;
  history: ChatMessage[];
  lastMove: string | null;
  settings: string | null;
  thoughts: string[];
  unheard: Settled[];
}

/** Reads the one row of saved conversation, if there is one. */
export const loadChatState = (sql: ChatSql): ChatMindState | null => {
  const [row] = sql
    .exec<{ state: string }>(`SELECT state FROM chat_mind WHERE id = 1`)
    .toArray();

  if (!row) {
    return null;
  }

  // SAFETY: saveChatState is all that writes this row. A row written before a
  // field was added lacks that field, so createChatMind lays defaults over it.
  return JSON.parse(row.state) as ChatMindState;
};

/** Writes the one row of saved conversation. */
export const saveChatState = (sql: ChatSql, state: ChatMindState): void => {
  sql.exec(
    `INSERT INTO chat_mind (id, state) VALUES (1, ?)
     ON CONFLICT (id) DO UPDATE SET state = excluded.state`,
    JSON.stringify(state)
  );
};
