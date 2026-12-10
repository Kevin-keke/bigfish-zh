import { describe, expect, it } from "bun:test";

import type { TurnKind } from "../../scripts/spike/brief.ts";
import { createBudget } from "../../scripts/spike/budget.ts";
import { rehearse } from "../../scripts/spike/rehearsal.ts";
import { WAIT_MAX_MINUTES } from "../../src/world/actions.ts";
import { AWAKE_MS, MINUTE, SLEEPS_A_DAY } from "../../src/world/clock.ts";
import type { Answer, Asked, Call, FakeOptions } from "../fake-agents-api.ts";
import { createFakeApi } from "../fake-agents-api.ts";

const PRICE = { cached: 0.05, input: 1, output: 5 };

/** Where the message says Bigfish is. */
const placeIn = (text: string): string =>
  /You are at (?<place>[a-z-]+),/u.exec(text)?.groups?.place ?? "";

/** A pretend Bigfish who eats, then goes home, then eats again. */
const wanderer = (asked: Asked): Call => {
  const here = placeIn(asked.text);

  if (here === "patch" && asked.text.includes("(eat, for belly): ready now")) {
    return { args: {}, name: "use_place" };
  }

  return {
    args: { place: here === "patch" ? "hollow" : "patch" },
    name: "go_to",
  };
};

const asTool = (asked: Asked): Answer => ({
  call: wanderer(asked),
  text: JSON.stringify({ thought: `Thought ${asked.turn + 1}.` }),
});

const asStructured = (asked: Asked): Answer => {
  const { args, name } = wanderer(asked);

  return {
    text: JSON.stringify({
      do: { action: name, ...args },
      thought: `Thought ${asked.turn + 1}.`,
    }),
  };
};

const run = (
  kind: TurnKind,
  turns: number,
  fake: Partial<FakeOptions> = {},
  dollars = 100
) => {
  const api = createFakeApi({
    respond: kind === "tool" ? asTool : asStructured,
    ...fake,
  });

  const lines: string[] = [];

  const rehearsal = rehearse({
    budget: createBudget(dollars),
    client: api.client,
    effort: "low",
    keepSessions: false,
    log: (line) => {
      lines.push(line);
    },
    model: "gpt-6.1-terra",
    price: PRICE,
    rotateAtTokens: 20_000,
    kind,
    timeoutMs: 5000,
    turns,
  });

  return { api, lines, rehearsal };
};

describe("a rehearsal of the tool kind", () => {
  it("runs every turn through the real world", async () => {
    const { api, rehearsal } = run("tool", 6);
    const { samples, stopped } = await rehearsal;

    expect(stopped).toBeNull();
    // Back at the patch so soon, the leaves have not grown back, so Bigfish
    // turns round again rather than eat.
    expect(samples.map((sample) => sample.action)).toStrictEqual([
      "go_to patch",
      "use_place",
      "go_to hollow",
      "go_to patch",
      "go_to hollow",
      "go_to patch",
    ]);
    expect(
      samples.every((sample) => sample.ok && sample.accepted)
    ).toBeTruthy();
    expect(samples[0]?.thought).toBe("Thought 1.");
    expect(api.results).toHaveLength(6);
  });

  it("tells the model what came of its action", async () => {
    const { api, rehearsal } = run("tool", 2);
    await rehearsal;

    expect(api.results[0]).toMatchObject({
      output: "正往绿荫地走去.",
      success: true,
    });
    expect(api.messages[1]).toContain("Bigfish 到达了绿荫地。");
  });

  it("reports a refused action as a failed call, and carries on", async () => {
    const { api, rehearsal } = run("tool", 2, {
      respond: (asked) => ({
        call: { args: { place: "hollow" }, name: "go_to" },
        text: JSON.stringify({ thought: `Thought ${asked.turn + 1}.` }),
      }),
    });

    const { samples } = await rehearsal;

    expect(api.results[0]).toMatchObject({
      error: "You are already at 洼地.",
      success: false,
    });
    expect(samples[0]).toMatchObject({ accepted: false, ok: true });
    expect(samples).toHaveLength(2);
  });

  it("tells the model when it asks for something that cannot be done", async () => {
    const { api, rehearsal } = run("tool", 1, {
      respond: () => ({
        call: { args: {}, name: "dance" },
        text: JSON.stringify({ thought: "A little dance." }),
      }),
    });

    const { samples } = await rehearsal;

    expect(api.results[0]).toMatchObject({
      error: '"dance" is not something you can do.',
      success: false,
    });
    // The world was asked for nothing, so there is nothing it let or refused.
    expect(samples[0]).toMatchObject({
      accepted: null,
      action: null,
      calls: 1,
      ok: true,
      thought: "A little dance.",
    });
  });

  it("gives the session the mind's settings and a spending limit", async () => {
    const { api, rehearsal } = run("tool", 1, {}, 2);
    await rehearsal;
    const [params] = api.created.values();

    expect(params).toMatchObject({
      agent: {
        model: "gpt-6.1-terra",
        multi_agent: { enabled: false },
        reasoning: { effort: "low" },
        text: { format: { type: "json_schema" }, verbosity: "low" },
      },
      environment: { type: "none" },
      spend_control: { limit: 200 },
      stream: true,
    });
    expect(params?.agent?.tools?.map((tool) => tool.type)).toStrictEqual([
      "function",
      "function",
      "function",
      "function",
      "function",
      "programmatic_tool_calling",
    ]);
  });

  it("counts tokens and cost for every turn", async () => {
    const { rehearsal } = run("tool", 2, {
      baseTokens: 1000,
      tokensPerTurn: 500,
    });

    const { samples } = await rehearsal;

    // Two model calls a turn: 2 x 1,000 tokens, then 2 x 1,500 with 90% cached.
    expect(samples.map((sample) => sample.usage)).toStrictEqual([
      { cached: 0, input: 2000, output: 40, reasoning: 0 },
      { cached: 2700, input: 3000, output: 40, reasoning: 0 },
    ]);
    expect(samples[0]?.dollars).toBeCloseTo(0.0022, 10);
    expect(samples[1]?.dollars).toBeCloseTo(0.000635, 10);
  });

  it("still counts them when the stream leaves the usage out", async () => {
    // The real API only adds the usage to a turn after the turn has ended.
    const { rehearsal } = run("tool", 2, {
      baseTokens: 1000,
      tokensPerTurn: 500,
      usageAfterReads: 1,
    });

    const { samples, sessions } = await rehearsal;

    expect(samples.map((sample) => sample.usage?.input)).toStrictEqual([
      2000, 3000,
    ]);
    expect(sessions[0]?.dollars).toBeCloseTo(0.002835, 10);
  });
});

/** How many quarters of an hour Bigfish is up for between one sleep and the next. */
const SITS_TO_A_SLEEP = AWAKE_MS / (WAIT_MAX_MINUTES * MINUTE);

/**
 * A rehearsal of a pretend Bigfish who only ever sits, a quarter of an hour
 * at a time, with sessions that are never too full to go on with.
 */
const sat = (turns: number) => {
  const api = createFakeApi({
    respond: (asked) => ({
      call: { args: { minutes: WAIT_MAX_MINUTES }, name: "wait" },
      text: JSON.stringify({ thought: `Thought ${asked.turn + 1}.` }),
    }),
  });

  const rehearsal = rehearse({
    budget: createBudget(100),
    client: api.client,
    effort: "low",
    keepSessions: false,
    log: () => null,
    model: "gpt-6.1-terra",
    price: PRICE,
    rotateAtTokens: 5_000_000,
    kind: "tool",
    timeoutMs: 5000,
    turns,
  });

  return { api, rehearsal };
};

describe("a rehearsal's sessions", () => {
  it("starts a new one when a model call reads too much", async () => {
    // A call reads 16k, 19k, then 22k, which is over the 20k line.
    const { api, rehearsal } = run("tool", 7, {
      baseTokens: 16_000,
      tokensPerTurn: 3000,
    });

    const { samples, sessions } = await rehearsal;

    expect(samples.map((sample) => sample.session)).toStrictEqual([
      1, 1, 1, 2, 2, 2, 3,
    ]);
    expect(sessions.map((session) => session.turns)).toStrictEqual([3, 3, 1]);
    expect(api.deleted).toStrictEqual(["sess_1", "sess_2", "sess_3"]);
  });

  it("tells a new session what Bigfish was thinking", async () => {
    const { api, rehearsal } = run("tool", 4, {
      baseTokens: 16_000,
      tokensPerTurn: 3000,
    });

    await rehearsal;

    expect(api.messages[0]).not.toContain("Earlier, you were thinking");
    expect(api.messages[3]).toContain(
      "Earlier, you were thinking: Thought 1. Thought 2. Thought 3."
    );
  });

  it("begins as Bigfish wakes, with the first sleep of the day hours off", async () => {
    const { api, rehearsal } = run("tool", 1);
    await rehearsal;

    expect(api.messages[0]).toContain("Day 1, 6:00 am (dawn).");
    expect(api.messages[0]).toContain("Next sleep in 5.5 小时.");
  });

  it("goes on in the same one through the shorter sleeps of a day", async () => {
    // Twenty-two quarters of an hour take Bigfish to the first sleep.
    const { api, rehearsal } = sat(SITS_TO_A_SLEEP + 4);
    const { samples, sessions } = await rehearsal;

    expect(api.messages[SITS_TO_A_SLEEP]).toContain("Day 1, 12:00 pm");
    expect(api.messages[SITS_TO_A_SLEEP]).toContain("Bigfish 醒了过来。");
    expect(sessions).toHaveLength(1);
    expect(samples.every((sample) => sample.session === 1)).toBeTruthy();
  });

  it("starts a new one when the next day begins", async () => {
    const day = SITS_TO_A_SLEEP * SLEEPS_A_DAY;
    const { api, rehearsal } = sat(day + 2);
    const { samples, sessions } = await rehearsal;

    expect(sessions.map((session) => session.turns)).toStrictEqual([day, 2]);
    expect(samples[day]?.session).toBe(2);
    expect(api.messages[day]).toContain("Day 2, 6:00 am (dawn).");
    expect(api.messages[day]).toContain(
      `Earlier, you were thinking: Thought ${day - 2}. Thought ${day - 1}. Thought ${day}.`
    );
  });

  it("compares its own count of tokens with the API's", async () => {
    const { rehearsal } = run("tool", 3);
    const { sessions } = await rehearsal;

    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.reportedUsage).toStrictEqual(sessions[0]?.usage);
    expect(sessions[0]?.limitCents).toBe(10_000);
  });

  it("leaves them in place when asked to", async () => {
    const api = createFakeApi({ respond: asTool });
    await rehearse({
      budget: createBudget(1),
      client: api.client,
      effort: "low",
      keepSessions: true,
      log: () => null,
      model: "gpt-6.1-terra",
      price: PRICE,
      rotateAtTokens: 20_000,
      kind: "tool",
      timeoutMs: 5000,
      turns: 1,
    });

    expect(api.deleted).toStrictEqual([]);
  });
});

describe("a rehearsal of the structured kind", () => {
  it("takes the action from the answer, with no tool calls", async () => {
    const { api, rehearsal } = run("structured", 3);
    const { samples } = await rehearsal;

    expect(samples.map((sample) => sample.action)).toStrictEqual([
      "go_to patch",
      "use_place",
      "go_to hollow",
    ]);
    expect(samples.every((sample) => sample.calls === 0)).toBeTruthy();
    expect(api.results).toStrictEqual([]);
  });

  it("gives the session no tools to call", async () => {
    const { api, rehearsal } = run("structured", 1);
    await rehearsal;
    const [params] = api.created.values();

    expect(params?.agent?.tools).toStrictEqual([
      { enabled: false, type: "programmatic_tool_calling" },
    ]);
  });

  it("says how the last move went at the start of the next turn", async () => {
    const { api, rehearsal } = run("structured", 2);
    await rehearsal;

    expect(api.messages[0]).not.toContain("Your last move");
    expect(api.messages[1]).toContain("Your last move worked: 正往绿荫地走去.");
  });

  it("says so when the last move did not work, as well", async () => {
    const { api, rehearsal } = run("structured", 2, {
      respond: () => ({
        text: JSON.stringify({
          do: { action: "go_to", place: "hollow" },
          thought: "Home.",
        }),
      }),
    });

    await rehearsal;

    expect(api.messages[1]).toContain(
      "Your last move did not work: You are already at 洼地."
    );
  });

  it("turns down a tool call, and still takes the action from the answer", async () => {
    const { api, rehearsal } = run("structured", 1, {
      respond: (asked) => ({
        ...asStructured(asked),
        call: { args: { place: "cove" }, name: "go_to" },
      }),
    });

    const { samples } = await rehearsal;

    expect(api.results[0]).toMatchObject({
      error: "There are no tools here.",
      success: false,
    });
    expect(samples[0]).toMatchObject({
      accepted: true,
      action: "go_to patch",
      calls: 1,
      ok: true,
    });
  });

  it("counts a turn the API fails as a failed turn, with nothing done", async () => {
    const { rehearsal } = run("structured", 1, {
      respond: () => ({ fail: "server_error", text: "" }),
    });

    const { samples } = await rehearsal;

    expect(samples[0]).toMatchObject({
      accepted: null,
      action: null,
      error: "server_error: It went wrong.",
      ok: false,
      thought: null,
    });
  });

  it("counts an answer it cannot read as a failed turn", async () => {
    const { rehearsal } = run("structured", 1, {
      respond: () => ({ text: "Off to the patch!" }),
    });

    const { samples } = await rehearsal;

    expect(samples[0]).toMatchObject({ ok: false });
    expect(samples[0]?.error).toContain("The answer was not a JSON object.");
    // It was still a turn the model ran, so it still counts towards the cost.
    expect(samples[0]?.usage?.input).toBe(3000);
    expect(samples[0]?.dollars).toBeGreaterThan(0);
  });
});

describe("a rehearsal that goes wrong", () => {
  it("stops when the budget runs out", async () => {
    // Each turn costs about 0.6 cents here, and there is one cent to spend.
    const { rehearsal } = run("tool", 50, {}, 0.01);
    const { samples, stopped } = await rehearsal;

    expect(stopped).toBe("The budget ran out.");
    expect(samples.length).toBeLessThan(5);
  });

  it("stops after three failed turns in a row", async () => {
    const { rehearsal } = run("tool", 50, {
      respond: () => ({ fail: "server_overloaded", text: "" }),
    });

    const { samples, stopped } = await rehearsal;

    expect(stopped).toBe("3 turns in a row went wrong.");
    expect(samples).toHaveLength(3);
    expect(samples[0]).toMatchObject({
      error: "server_overloaded: It went wrong.",
      ok: false,
    });
  });

  it("gets over one bad turn by starting a new session", async () => {
    const { api, rehearsal } = run("tool", 4, {
      respond: (asked) =>
        asked.turn === 1 ? { fail: "server_error", text: "" } : asTool(asked),
    });

    const { samples, stopped } = await rehearsal;

    expect(stopped).toBeNull();
    expect(samples.map((sample) => sample.ok)).toStrictEqual([
      true,
      false,
      true,
      true,
    ]);
    expect(samples.map((sample) => sample.session)).toStrictEqual([1, 1, 2, 2]);
    expect(api.deleted).toStrictEqual(["sess_1", "sess_2"]);
  });

  it("stops at once when the model is not accepted", async () => {
    const { rehearsal } = run("tool", 5, { rejects: ["gpt-6.1-terra"] });
    const { samples, stopped } = await rehearsal;

    expect(stopped).toBe("3 turns in a row went wrong.");
    expect(samples[0]?.error).toBe(
      "model_not_found: 404 The model gpt-6.1-terra does not exist."
    );
  });
});
