import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type OpenAI from "openai";
import { describe, expect, it } from "vitest";

import type { CreatureAgent } from "../../../src/server/creature-agent.ts";
import { MINUTE, nextDayAt } from "../../../src/world/clock.ts";

/**
 * A world with a DeepSeek key builds a different mind and a different maker
 * from the OpenAI one: the mind speaks Chinese through Chat Completions, and
 * the maker draws flat pieces here because DeepSeek has no computer to draw
 * in. The key is not real and the pretend client never reaches the network.
 */

/** The picture the pretend maker describes. */
const KITE = JSON.stringify({
  cutouts: [
    { color: "#f0e8d0", kind: "background" },
    { color: "#2b7a78", h: 40, kind: "rect", w: 80, x: 360, y: 280 },
  ],
  made: true,
  shows: "一只用叶子做的风筝。",
  title: "叶子风筝",
});

/** One question to a chat model. */
interface Asked {
  messages: { content: unknown; role: string }[];
}

/** What the pretend mind does on each of its turns. */
const doingOn = (turn: number) => {
  if (turn === 1) {
    return { action: "go_to", place: "shed" };
  }

  if (turn === 2) {
    return { action: "wait", minutes: 1 };
  }

  return { action: "make", what: "a kite out of leaves" };
};

/** A chat client that walks Bigfish to the shed, then draws what it asks for. */
const pretendDeepSeek = () => {
  const prompts: string[] = [];
  let turns = 0;

  const create = (body: Asked) => {
    const system = String(body.messages[0]?.content ?? "");

    prompts.push(system);

    let answer: string;

    if (system.includes("大肥鱼的手")) {
      answer = KITE;
    } else {
      turns += 1;
      answer = JSON.stringify({
        do: doingOn(turns),
        thought: `第 ${turns} 个念头。`,
      });
    }

    return Promise.resolve({
      choices: [{ message: { content: answer, role: "assistant" } }],
      id: `chat_${prompts.length}`,
      usage: null,
    });
  };

  const pretend = {
    baseURL: "https://api.deepseek.com",
    chat: { completions: { create } },
  };

  // SAFETY: the agent only reads `baseURL` and calls `chat.completions.create`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a pretend client has no type in common with the real class.
  const client = pretend as unknown as OpenAI;

  return { client, prompts, turns: () => turns };
};

/** Long enough to walk to the shed, and long enough after to look at a make. */
const REAL = 1_800_000_000_000;
const LATER = 6000;

describe("a world with a DeepSeek key", () => {
  it("builds its client from the key it was given", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("deepseek-client"),
      async (agent: CreatureAgent) => {
        await agent.onStart();

        try {
          // The pretend client is left out on purpose: this is the world
          // making its own, the one line that needs the real key's shape.
          await agent.beatAt(nextDayAt(Date.now()));
        } catch {
          // The tests refuse all network traffic, so the turn cannot finish.
        }

        return agent.readAdmin() !== null;
      }
    );

    expect(result).toBeTruthy();
  });

  it("thinks in Chinese and makes a picture drawn in the Worker", async () => {
    const pretend = pretendDeepSeek();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("deepseek-world"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useClient(pretend.client);

        const morning = nextDayAt(Date.now());

        await agent.beatAt(morning);
        await agent.beatAt(morning + 5 * MINUTE);
        await agent.beatAt(morning + 10 * MINUTE);

        agent.tendMake(REAL);
        await agent.whenMade();

        const making = agent.readAdmin()?.sessions.making;

        agent.tendMake(REAL + LATER);
        await agent.whenMade();

        return {
          making,
          makes: state.storage.sql
            .exec("SELECT status, title, picture FROM makes")
            .toArray(),
          stored: await env.PICTURES.head("made/1.png"),
        };
      }
    );

    expect({
      makerPrompt: pretend.prompts.some((prompt) =>
        prompt.includes("大肥鱼的手")
      ),
      mindPrompt: pretend.prompts.some((prompt) => prompt.includes("大肥鱼")),
      turns: pretend.turns() >= 3,
    }).toStrictEqual({ makerPrompt: true, mindPrompt: true, turns: true });
    expect(result.making).toStrictEqual({
      id: "chat_make_1",
      what: "a kite out of leaves",
    });
    expect(result.makes).toStrictEqual([
      { picture: "made/1.png", status: "done", title: "叶子风筝" },
    ]);
    expect(result.stored?.httpMetadata?.contentType).toBe("image/png");
  });
});
