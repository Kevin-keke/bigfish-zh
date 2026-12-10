import type OpenAI from "openai";

import type { Schema } from "../json.ts";

/**
 * DeepSeek speaks the Chat Completions dialect, not the Agents Sessions
 * dialect the rest of the mind was built on. Everything specific to that
 * difference lives here and in `chat-mind.ts`, so the original mind stays
 * untouched for anyone using an OpenAI key.
 */

/** The base URL DeepSeek documents for the OpenAI-compatible endpoint. */
export const DEEPSEEK_BASE_URL = "https://api.deepseek.com";

/** How to tell a client pointed at DeepSeek from one pointed at OpenAI. */
export const isDeepSeek = (client: OpenAI): boolean =>
  (client.baseURL ?? "").includes("deepseek");

/** Makes a client that talks to DeepSeek through the OpenAI SDK. */
export const deepSeekClient = (
  OpenAIClass: typeof OpenAI,
  apiKey: string,
  baseURL: string = DEEPSEEK_BASE_URL
): OpenAI =>
  new OpenAIClass({ apiKey, baseURL, maxRetries: 0, timeout: 20_000 });

/** How a schema names the kind of value a field holds. */
const kindOf = (node: Schema): string =>
  Array.isArray(node.type) ? node.type.join(" or ") : (node.type ?? "value");

/** Renders a JSON Schema as plain rules a model can follow in JSON mode. */
export const schemaRules = (schema: Schema): string => {
  const lines: string[] = [];

  const render = (node: Schema, name: string, depth: number): void => {
    const pad = "  ".repeat(depth);

    const description =
      node.description === undefined ? "" : ` — ${node.description}`;

    if (node.anyOf !== undefined) {
      lines.push(`${pad}${name}: exactly one of these shapes${description}:`);

      for (const choice of node.anyOf) {
        render(choice, "-", depth + 1);
      }

      return;
    }

    if (node.enum !== undefined) {
      lines.push(
        `${pad}${name}: one of ${node.enum.map((value) => JSON.stringify(value)).join(", ")}${description}.`
      );

      return;
    }

    if (kindOf(node) === "object") {
      lines.push(`${pad}${name}: an object${description} with:`);

      for (const [field, child] of Object.entries(node.properties ?? {})) {
        render(
          child,
          node.required?.includes(field) ? field : `${field} (optional)`,
          depth + 1
        );
      }

      return;
    }

    if (kindOf(node) === "array") {
      lines.push(`${pad}${name}: a list${description} of items like:`);

      if (node.items !== undefined) {
        render(node.items, "-", depth + 1);
      }

      return;
    }

    lines.push(`${pad}${name}: a ${kindOf(node)}${description}.`);
  };

  render(schema, "answer", 0);

  return lines.join("\n");
};

/**
 * The closing instruction that turns a schema into a JSON-only answer.
 * DeepSeek's json_object mode needs the shape spelled out in the prompt.
 */
export const jsonInstruction = (schema: Schema): string =>
  [
    "Answer with a single JSON object and nothing else.",
    "No prose, no markdown fences, no comments outside the object.",
    schemaRules(schema),
  ].join("\n");
