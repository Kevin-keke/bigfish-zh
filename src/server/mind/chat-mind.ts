import type OpenAI from "openai";

import { formatClock } from "../../world/clock.ts";
import {
  NO_ABILITIES,
  NO_GROWTH,
  answerSchemaFor,
  describeFound,
  describeLasting,
  describeObservation,
  describeWaiting,
  describeWonders,
  parseAnswer,
} from "./brief.ts";
import type { Abilities, Growth } from "./brief.ts";
import { jsonInstruction } from "./chat-client.ts";
import type { ChatMessage, ChatMindState } from "./chat-state.ts";
import { chineseInstructionsWith } from "./chinese-persona.ts";
import type { Price } from "./cost.ts";
import { costOf } from "./cost.ts";
import type { Act, Mind, Settled, Spend, Turn } from "./mind.ts";
import { TurnError } from "./mind.ts";
import type { Moderate } from "./moderation.ts";
import type { Observation } from "./observation.ts";
import {
  callIdFor,
  describeError,
  earlierWith,
  unreadable,
} from "./session-mind.ts";

/**
 * Bigfish's mind on a Chat Completions API such as DeepSeek. It keeps the
 * conversation in the world's own storage rather than on a remote session,
 * and asks for one JSON answer per heartbeat. Everything about how Bigfish is
 * described, and how an answer becomes an action, is shared with the original
 * mind so the two behave the same way.
 */

/** How many past turns to keep in the conversation sent to the model. */
const HISTORY_TURNS = 12;

/** How many earlier thoughts to carry when a conversation is restarted. */
const CARRIED_THOUGHTS = 3;

/** How much of a day is handed to a conversation started part-way through. */
const EARLIER_KEPT = 30;

/** A message in the conversation, as stored. */
type Message = ChatMessage;

/** What this mind keeps between turns; storage owns the shape. */
export type ChatState = ChatMindState;

/** A mind with nothing remembered yet. */
export const NEW_CHAT_STATE: ChatState = {
  answer: null,
  day: null,
  decided: null,
  earlier: [],
  heartbeat: null,
  history: [],
  lastMove: null,
  settings: null,
  thoughts: [],
  unheard: [],
};

/** Where this mind keeps what it must remember. */
export interface ChatMemory {
  load: () => ChatState | null;
  save: (state: ChatState) => void;
}

export interface ChatMindOptions {
  client: OpenAI;
  model: string;
  effort: "high" | "low" | "max" | "minimal" | "medium" | "none";
  price: Price;
  growth?: () => Growth;
  abilities?: () => Abilities;
  memory: ChatMemory;
  moderate: Moderate;
  log?: (line: string) => void;
}

/** The parts of a chat response's usage that the cost ledger needs. */
interface ChatUsage {
  completion_tokens?: number | null;
  prompt_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
}

/** Turns a usage report from a chat response into the shape costs expect. */
export const usageFrom = (usage: ChatUsage | null | undefined) =>
  usage === null || usage === undefined
    ? null
    : {
        cached: usage.prompt_tokens_details?.cached_tokens ?? 0,
        input: usage.prompt_tokens ?? 0,
        output: usage.completion_tokens ?? 0,
        reasoning: usage.completion_tokens_details?.reasoning_tokens ?? 0,
      };

/** Waits for some work to be over, whether or not it went well. */
const quietly = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // Whoever asked for the turn hears how it went.
  }
};

/** The message asking for one decision. */
export const messageFor = (
  state: ChatState,
  observation: Observation,
  fresh: boolean
): string => {
  const lines: string[] = [];

  if (fresh && observation.known.length > 0) {
    lines.push(`你记得最牢的是：${observation.known.join(" ")}`);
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

  if (fresh && state.earlier.length > 0) {
    lines.push(
      "今天早些时候：",
      ...state.earlier.map((one) => `- ${formatClock(one.at)}：${one.text}`)
    );
  }

  if (fresh && state.thoughts.length > 0) {
    lines.push(`你之前一直在想：${state.thoughts.join(" ")}`);
  }

  if (state.lastMove !== null) {
    lines.push(state.lastMove);
  }

  // The factual state of the island, in the world's own plain words.
  lines.push(describeObservation(observation));

  return lines.join("\n");
};

/** The system prompt: persona, rules, and the shape of the answer. */
export const systemPrompt = (
  growth: Growth,
  abilities: Abilities,
  schema: ReturnType<typeof answerSchemaFor>
): string =>
  [
    chineseInstructionsWith(growth, abilities),
    "你说话、写日记、想事情，一律用中文。字段名和动作名照给定的 JSON 格式写英文，其余文字都用中文。",
    jsonInstruction(schema),
  ].join("\n\n");

/** A short name for the settings, so a change starts a fresh conversation. */
const settingsName = (text: string): string => {
  let hash = 7;

  for (const character of text) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 2_147_483_647;
  }

  return hash.toString(16);
};

/** Carry the last few turns, with the system prompt first and whole. */
const withHistory = (
  system: string,
  history: readonly Message[],
  next: string
): Message[] => [
  { content: system, role: "system" },
  ...history.slice(-HISTORY_TURNS),
  { content: next, role: "user" },
];

export const createChatMind = (options: ChatMindOptions): Mind => {
  const {
    abilities = () => NO_ABILITIES,
    client,
    effort,
    growth = () => NO_GROWTH,
    log = (line: string) => {
      console.warn(line);
    },
    memory,
    model,
    moderate,
    price,
  } = options;

  const spendOf = (usage: ReturnType<typeof usageFrom>): Spend | null =>
    usage === null ? null : { dollars: costOf(usage, price), model, usage };

  // One turn is one small state machine: recover, ask, parse, decide, act.
  // Keeping it together is what makes the saved state safe across restarts.
  // oxlint-disable-next-line complexity -- the turn's steps belong together.
  const takeTurn = async (
    observation: Observation,
    act: Act,
    signal?: AbortSignal
  ): Promise<Turn> => {
    const { heartbeat } = observation;
    let state: ChatState = { ...NEW_CHAT_STATE, ...memory.load() };

    const keep = (changes: Partial<ChatState>): void => {
      state = { ...state, ...changes };
      memory.save(state);
    };

    // A choice saved before a restart is carried out once, not made again.
    if (state.decided !== null && state.decided.heartbeat === heartbeat) {
      const result = await act({
        action: state.decided.action,
        id: callIdFor(heartbeat),
      });

      const { thought } = state.decided;
      keep({
        decided: null,
        lastMove: result.ok
          ? `你的上一步成功了：${result.summary}`
          : `你的上一步没成功：${result.reason}`,
        thoughts:
          thought === null || state.thoughts.at(-1) === thought
            ? state.thoughts
            : [...state.thoughts, thought].slice(-CARRIED_THOUGHTS),
      });

      return { thought };
    }

    const currentAbilities = abilities();
    const schema = answerSchemaFor(currentAbilities);
    const system = systemPrompt(growth(), currentAbilities, schema);
    const settings = settingsName(system);
    const newDay = state.day !== observation.day;

    const fresh =
      state.heartbeat === null ||
      newDay ||
      state.settings !== settings ||
      state.history.length === 0;

    const earlier = newDay ? [] : state.earlier;
    const text = messageFor(state, observation, fresh);

    const messages = fresh
      ? withHistory(system, [], text)
      : withHistory(system, state.history, text);

    let answerText = "";
    let usage: ReturnType<typeof usageFrom> = null;

    try {
      const response = await client.chat.completions.create(
        {
          messages,
          model,
          reasoning_effort: effort,
          response_format: { type: "json_object" },
          stream: false,
        },
        { signal }
      );

      answerText = response.choices[0]?.message?.content ?? "";
      usage = usageFrom(response.usage ?? null);
    } catch (error) {
      throw new TurnError(describeError(error), spendOf(usage), state.unheard);
    }

    const spend = spendOf(usage);

    const passOn = (): Settled[] => {
      const settled = state.unheard;
      keep({ unheard: [] });

      return settled;
    };

    if (answerText.trim() === "") {
      throw new TurnError("模型没有给出回答。", spend, passOn());
    }

    const answer = parseAnswer(answerText);

    if (!answer.ok) {
      throw new TurnError(
        unreadable(answer.reason, {
          commentary: null,
          items: {},
          text: answerText,
        }),
        spend,
        passOn()
      );
    }

    const { action, thought } = answer.value;
    keep({
      answer: answerText,
      day: observation.day,
      decided: { action, heartbeat, thought },
      earlier: earlierWith(earlier, observation.news).slice(-EARLIER_KEPT),
      heartbeat,
      history: [
        ...messages.slice(1),
        { content: answerText, role: "assistant" as const },
      ].slice(-HISTORY_TURNS),
      lastMove: null,
      settings,
      thoughts:
        thought === null || state.thoughts.at(-1) === thought
          ? state.thoughts
          : [...state.thoughts, thought].slice(-CARRIED_THOUGHTS),
      unheard: spend === null ? state.unheard : [],
    });

    const result = await act({ action, id: callIdFor(heartbeat) });
    keep({
      decided: null,
      lastMove: result.ok
        ? `你的上一步成功了：${result.summary}`
        : `你的上一步没成功：${result.reason}`,
      unheard:
        spend === null
          ? state.unheard
          : [...state.unheard, { heartbeat, spend }],
    });

    return { spend, settled: passOn(), thought };
  };

  // One turn at a time: they all read and write the same stored state.
  let previous: Promise<void> = Promise.resolve();

  return {
    moderate,
    takeTurn: (observation, act, signal) => {
      const before = previous;

      const turn = (async () => {
        await before;

        try {
          return await takeTurn(observation, act, signal);
        } catch (error) {
          log(describeError(error));
          throw error;
        }
      })();

      previous = quietly(turn);

      return turn;
    },
  };
};
