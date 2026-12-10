import { isText, readRecord } from "../../src/server/json.ts";
import type { Schema, SchemaFields } from "../../src/server/json.ts";
import {
  INSTRUCTIONS,
  PERSONA,
  PLACE_LIST,
} from "../../src/server/mind/brief.ts";
import type { ACTION_NAMES } from "../../src/server/mind/brief.ts";
import { SAY_MAX_LENGTH, WAIT_MAX_MINUTES } from "../../src/world/actions.ts";
import { PLACE_IDS } from "../../src/world/map.ts";

/**
 * The two kinds of turn the test compares. In the `structured` kind the
 * model answers once with an action and a thought together, which is how
 * Bigfish's mind works. In the `tool` kind, kept here to measure against, the
 * model calls a tool, sees how it went and ends with a thought, so a turn is
 * two model calls.
 */

export type TurnKind = "tool" | "structured";

export const TURN_KINDS: readonly TurnKind[] = ["tool", "structured"];

const TOOL_RULES =
  "Every turn, do exactly one thing by calling one tool. Once you see how it went, answer with one short thought in your own voice, under 20 words: what you are up to and why, as you would think it to yourself.";

/** The instructions for a session, which never change while it lasts. */
export const instructionsFor = (kind: TurnKind): string =>
  kind === "tool"
    ? [PERSONA, PLACE_LIST, TOOL_RULES].join("\n\n")
    : INSTRUCTIONS;

/** A function tool as the Agents API expects it declared. */
export interface FunctionTool {
  type: "function";
  name: string;
  description: string;
  parameters: Schema;
}

const tool = (
  name: (typeof ACTION_NAMES)[number],
  description: string,
  properties: SchemaFields = {}
): FunctionTool => ({
  description,
  name,
  parameters: {
    additionalProperties: false,
    properties,
    required: Object.keys(properties),
    type: "object",
  },
  type: "function",
});

/** The five things the world can already do, as tools. */
export const TOOLS: readonly FunctionTool[] = [
  tool("go_to", "Walk to another place on the island.", {
    place: {
      description: "The id of the place to walk to.",
      enum: [...PLACE_IDS],
      type: "string",
    },
  }),
  tool("use_place", "Do the one thing the place you are at is for."),
  tool("inspect", "Have a good look around the place you are at."),
  tool(
    "say",
    `Say something out loud, in ${SAY_MAX_LENGTH} characters or fewer.`,
    { text: { description: "What to say.", type: "string" } }
  ),
  tool("wait", "Stay where you are for a while.", {
    minutes: {
      description: `How long to stay, from 1 to ${WAIT_MAX_MINUTES} minutes.`,
      type: "integer",
    },
  }),
];

/** What a `tool` turn's closing answer must look like. */
export const THOUGHT_SCHEMA: Schema = {
  additionalProperties: false,
  properties: { thought: { type: "string" } },
  required: ["thought"],
  type: "object",
};

/** Reads a `tool` turn's closing answer, or null if it is not one. */
export const parseThought = (text: string): string | null => {
  const fields = readRecord(text);

  return isText(fields?.thought) ? fields.thought : null;
};
