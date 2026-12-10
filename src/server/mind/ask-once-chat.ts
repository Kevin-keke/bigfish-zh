import type OpenAI from "openai";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import type { Schema } from "../json.ts";
import { isText } from "../json.ts";
import { jsonInstruction } from "./chat-client.ts";
import { usageFrom } from "./chat-mind.ts";
import type { TurnOutcome } from "./turn.ts";

/**
 * A one-off question on a Chat Completions API such as DeepSeek. It takes the
 * same options and gives back the same shape as the Agents-based `askOnce`,
 * so the jobs that ask a model a question do not need to know which API is
 * behind them.
 */

/** The shape of a message part the jobs hand in. */
interface Part {
  text?: string;
  type?: string;
  image_url?: string;
}

/** Decodes the text shape of the Agents input at the boundary. */
const isPromptText = <Value>(value: Value): value is Value & string =>
  typeof value === "string";

/** Turns the Agents-style input into one Chat user message. */
export const chatInput = (
  input: NonNullable<SessionCreateParams["input"]>
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] => {
  if (isPromptText(input)) {
    return [{ content: input, role: "user" }];
  }

  // SAFETY: the jobs hand in either a string or a list of content parts, the
  // two shapes the Agents input type allows.
  const parts = input as readonly Part[];
  const content: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [];

  for (const part of parts) {
    if (part.type === "input_image" && isText(part.image_url)) {
      content.push({
        image_url: { url: part.image_url },
        type: "image_url",
      });
    } else if (isText(part.text)) {
      content.push({ text: part.text, type: "text" });
    }
  }

  return [{ content, role: "user" }];
};

/** The schema a job's agent was told to answer with. */
const schemaOf = (agent: SessionCreateParams.Agent): Schema | null => {
  const format = agent.text?.format;

  return format?.type === "json_schema" ? format.schema : null;
};

export interface ChatAskOptions {
  agent: SessionCreateParams.Agent;
  client: OpenAI;
  input: NonNullable<SessionCreateParams["input"]>;
  signal?: AbortSignal;
}

/** Asks one question and reads the whole answer, with no tools or sessions. */
export const askOnceChat = async (
  options: ChatAskOptions
): Promise<TurnOutcome> => {
  const { agent, client, signal } = options;
  const schema = schemaOf(agent);
  const instructions = agent.instructions ?? "";

  const system = [
    instructions,
    "用中文写所有给大肥鱼看的文字（日记、记忆、想法、描述、评论），字段名和布尔/枚举值照格式保留英文。",
    schema === null ? "" : jsonInstruction(schema),
  ]
    .filter((part) => part !== "")
    .join("\n\n");

  const started = performance.now();

  const response = await client.chat.completions.create(
    {
      messages: [
        { content: system, role: "system" },
        ...chatInput(options.input),
      ],
      model: agent.model ?? "deepseek-flash",
      reasoning_effort: "low",
      response_format: { type: "json_object" },
      stream: false,
    },
    { signal }
  );

  const text = response.choices[0]?.message?.content ?? "";
  const usage = usageFrom(response.usage ?? null);
  const finished = performance.now();

  return {
    calls: 0,
    commentary: null,
    error: null,
    items: {},
    marks: {
      answer: finished - started,
      created: 0,
      ended: finished - started,
      firstCall: null,
      idle: finished - started,
    },
    sessionId: "chat",
    status: text.trim() === "" ? "failed" : "completed",
    text,
    turnId: response.id,
    usage,
  };
};
