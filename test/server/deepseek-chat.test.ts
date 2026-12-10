import { describe, expect, it, spyOn } from "bun:test";

import type OpenAI from "openai";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import type { Schema } from "../../src/server/json.ts";
import { chatInput, askOnceChat } from "../../src/server/mind/ask-once-chat.ts";
import { askOnce } from "../../src/server/mind/ask-once.ts";
import type { Growth } from "../../src/server/mind/brief.ts";
import { NO_ABILITIES, NO_GROWTH } from "../../src/server/mind/brief.ts";
import {
  DEEPSEEK_BASE_URL,
  deepSeekClient,
  isDeepSeek,
  jsonInstruction,
  schemaRules,
} from "../../src/server/mind/chat-client.ts";
import {
  createChatMind,
  messageFor,
  systemPrompt,
  usageFrom,
} from "../../src/server/mind/chat-mind.ts";
import type { ChatState } from "../../src/server/mind/chat-mind.ts";
import {
  loadChatState,
  saveChatState,
} from "../../src/server/mind/chat-state.ts";
import {
  CHINESE_PERSONA,
  chineseInstructionsWith,
} from "../../src/server/mind/chinese-persona.ts";
import type { ActionCall } from "../../src/server/mind/mind.ts";
import { TurnError } from "../../src/server/mind/mind.ts";
import { observe } from "../../src/server/mind/observation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { ActionResult } from "../../src/world/actions.ts";
import { DAY_MS, HOUR, SECOND } from "../../src/world/clock.ts";
import type { LandmarkId } from "../../src/world/landmarks.ts";
import { createWorld } from "../../src/world/world.ts";

const START = 200 * DAY_MS;
const PRICE = { cached: 0.01, input: 0.1, output: 0.5 };
const CHAT_USAGE: FakeUsage = { completion_tokens: 40, prompt_tokens: 3000 };

/** What the pretend OpenAI class is constructed with. */
interface ClientOptions {
  apiKey: string;
  baseURL: string;
  maxRetries: number;
  timeout: number;
}

/** A value kept in one place so the tests can see what a callback wrote. */
interface Box<Value> {
  value: Value | null;
}

/** The last options the pretend class received, for the factory's tests. */
const constructed: Box<ClientOptions> = { value: null };

/** Reads the last construction outside the flow of the tests' assignments. */
const lastConstructed = (): ClientOptions | null => constructed.value;

/** A stand-in for the OpenAI class, which only records its options. */
class PretendClient {
  readonly baseURL: string;

  constructor(options: ClientOptions) {
    constructed.value = options;
    this.baseURL = options.baseURL;
  }
}

/** Decodes the string shape of a binding before keeping it. */
const isString = <Value>(value: Value): value is Value & string =>
  typeof value === "string";

/** Turns test parts into the SDK's part type at the test boundary. */
const asInput = (parts: Part[]): NonNullable<SessionCreateParams["input"]> =>
  // SAFETY: these are the fields of the Agents SDK's message parts.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the SDK's part union has no common type with a plain test part.
  parts as unknown as NonNullable<SessionCreateParams["input"]>;

interface Part {
  image_url?: string;
  text?: string;
  type?: string;
}

interface FakeUsage {
  completion_tokens?: number | null;
  prompt_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
}

interface ChatRequest {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  model: string;
  reasoning_effort?: string;
  response_format?: { type: string };
  stream?: boolean;
}

/** A client that answers Chat Completions without going anywhere. */
const fakeChat = (
  reply: (request: ChatRequest, index: number) => string | Promise<string>,
  usage: FakeUsage | null = CHAT_USAGE
) => {
  const requests: ChatRequest[] = [];

  const completions = {
    create: async (body: ChatRequest) => {
      requests.push(body);
      const content = await reply(body, requests.length - 1);

      return {
        choices: [{ message: { content, role: "assistant" } }],
        id: `chat_${requests.length}`,
        usage,
      };
    },
  };

  const pretend = {
    baseURL: "https://api.deepseek.com",
    chat: { completions },
  };

  // SAFETY: the code under test only reads `baseURL` and uses
  // `chat.completions.create`, both of which this pretend client provides.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a pretend client has no type in common with the real class.
  const client = pretend as unknown as OpenAI;

  return { client, requests };
};

/** An answer in the shape a heartbeat expects. */
const answer = (thought: string) =>
  JSON.stringify({
    do: { action: "go_to", place: "patch" },
    thought,
  });

describe("speaking the Chat Completions dialect", () => {
  it("knows a DeepSeek client from any other", () => {
    const { client } = fakeChat(() => answer("Hello."));
    const other = { baseURL: "https://api.openai.com/v1" };

    // SAFETY: only `baseURL` is read here.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a URL holder is not an OpenAI client.
    expect(isDeepSeek(other as unknown as OpenAI)).toBe(false);
    expect(isDeepSeek(client)).toBe(true);
  });

  it("makes a client with DeepSeek's own address by default", () => {
    constructed.value = null;

    const made = deepSeekClient(
      // SAFETY: the factory only constructs the class with an options object.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a stand-in class is not the OpenAI class.
      PretendClient as never,
      "secret"
    );

    expect(isDeepSeek(made)).toBe(true);
    expect(lastConstructed()).toStrictEqual({
      apiKey: "secret",
      baseURL: DEEPSEEK_BASE_URL,
      maxRetries: 0,
      timeout: 20_000,
    });
  });

  it("allows another base address, for a compatible service", () => {
    constructed.value = null;

    deepSeekClient(
      // SAFETY: the factory only constructs the class with an options object.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a stand-in class is not the OpenAI class.
      PretendClient as never,
      "secret",
      "https://example.test/v1"
    );

    expect(lastConstructed()).toMatchObject({
      baseURL: "https://example.test/v1",
    });
  });

  it("spells out every shape of the answer in plain rules", () => {
    const schema: Schema = {
      properties: {
        choice: { anyOf: [{ enum: ["a", "b"] }, { type: "boolean" }] },
        list: {
          items: { description: "one item", type: "string" },
          type: "array",
        },
        loose: { type: ["string", "null"] },
        note: { description: "a note", type: "string" },
        plain: { type: "boolean" },
        requiredOne: { type: "integer" },
      },
      required: ["requiredOne"],
      type: "object",
    };

    const rules = schemaRules(schema);

    expect(rules).toContain("answer: an object");
    expect(rules).toContain("choice (optional): exactly one of these shapes");
    expect(rules).toContain('one of "a", "b"');
    expect(rules).toContain("a boolean");
    expect(rules).toContain("a list");
    expect(rules).toContain("-: a string — one item.");
    expect(rules).toContain("loose (optional): a string or null");
    expect(rules).toContain("note (optional): a string — a note.");
    expect(rules).toContain("plain (optional): a boolean");
    expect(rules).toContain("requiredOne: a integer");
    expect(jsonInstruction(schema)).toContain("single JSON object");
  });

  it("can render a schema with neither items nor properties", () => {
    const rules = schemaRules({
      properties: { empty: { type: "array" }, thing: {} },
      type: "object",
    });

    expect(rules).toContain("empty (optional): a list");
    expect(rules).toContain("thing (optional): a value");
  });
});

describe("Bigfish in Chinese", () => {
  it("knows who she is and what she may do", () => {
    const signedIn = chineseInstructionsWith(
      { skills: ["游泳"], traits: ["勇敢"], views: ["海很大"] },
      { x: "keke" }
    );

    expect(signedIn).toContain(CHINESE_PERSONA);
    expect(signedIn).toContain("自从来到岛上，你还变成了：");
    expect(signedIn).toContain("勇敢");
    expect(signedIn).toContain("海很大");
    expect(signedIn).toContain("你疑惑过、并且想明白了的事：");
    expect(signedIn).toContain("你想通了的事：");
    expect(signedIn).toContain("@keke");
    expect(signedIn).toContain("post：");
    expect(signedIn).toContain("reply：");
    expect(chineseInstructionsWith(NO_GROWTH, NO_ABILITIES)).not.toContain(
      "@keke"
    );
  });
});

describe("keeping a conversation in the island's own store", () => {
  interface Row {
    state: string;
  }

  const table = () => {
    const rows: string[] = [];

    const sql = {
      exec: <R extends Row>(query: string, ...bindings: unknown[]) => {
        if (query.startsWith("SELECT")) {
          // SAFETY: the only row this table holds is the `{ state }` written
          // by saveChatState, which is the shape loadChatState asks for.
          // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the query's generic row has no common type with the test's row.
          const found = (
            rows.length === 0 ? [] : [{ state: rows[0] ?? "" }]
          ) as R[];

          return { toArray: () => found };
        }

        const [saved] = bindings;

        if (isString(saved)) {
          rows[0] = saved;
        }

        const empty: R[] = [];

        return { toArray: () => empty };
      },
    };

    return { rows, sql };
  };

  it("writes one row and reads it back", () => {
    const { rows, sql } = table();

    const state: ChatState = {
      answer: null,
      day: 3,
      decided: null,
      earlier: [],
      heartbeat: 4,
      history: [],
      lastMove: null,
      settings: null,
      thoughts: [],
      unheard: [],
    };

    expect(loadChatState(sql)).toBeNull();
    saveChatState(sql, state);
    expect(rows).toHaveLength(1);
    expect(loadChatState(sql)).toStrictEqual(state);
  });
});

describe("one-off questions on Chat Completions", () => {
  it("turns text and content parts into one user message", () => {
    const parts = [
      { text: "Look at this:" },
      { image_url: "https://example.test/a.png", type: "input_image" },
      { text: "What is it?" },
      { text: "ignored" },
    ];

    expect(chatInput("Hello.")).toStrictEqual([
      { content: "Hello.", role: "user" },
    ]);
    expect(chatInput(asInput(parts))).toStrictEqual([
      {
        content: [
          { text: "Look at this:", type: "text" },
          {
            image_url: { url: "https://example.test/a.png" },
            type: "image_url",
          },
          { text: "What is it?", type: "text" },
          { text: "ignored", type: "text" },
        ],
        role: "user",
      },
    ]);
  });

  it("asks once in Chinese JSON, and reads the answer and its cost", async () => {
    const { client, requests } = fakeChat(() =>
      JSON.stringify({ made: true, title: "贝壳船", shows: "一只贝壳做的小船" })
    );

    const outcome = await askOnceChat({
      agent: {
        model: "deepseek-flash",
        text: {
          format: {
            schema: {
              properties: { made: { type: "boolean" } },
              type: "object",
            },
            type: "json_schema",
          },
        },
      },
      client,
      input: "做一只船。",
    });

    expect(outcome).toMatchObject({
      calls: 0,
      commentary: null,
      error: null,
      items: {},
      status: "completed",
      text: '{"made":true,"title":"贝壳船","shows":"一只贝壳做的小船"}',
      usage: { cached: 0, input: 3000, output: 40, reasoning: 0 },
    });
    expect(requests[0]).toMatchObject({
      model: "deepseek-flash",
      reasoning_effort: "low",
      response_format: { type: "json_object" },
      stream: false,
    });
    expect(requests[0]?.messages[0]).toMatchObject({ role: "system" });
    expect(JSON.stringify(requests[0]?.messages[0])).toContain("用中文写");
    expect(JSON.stringify(requests[0]?.messages[0])).toContain("made");
  });

  it("says so when the model answers with nothing", async () => {
    const { client } = fakeChat(() => "");

    const outcome = await askOnceChat({ agent: {}, client, input: "Hello." });

    expect(outcome.status).toBe("failed");
    expect(outcome.usage).toStrictEqual({
      cached: 0,
      input: 3000,
      output: 40,
      reasoning: 0,
    });
  });

  it("sends a question through the Chat path when the client is DeepSeek", async () => {
    const { client, requests } = fakeChat(() => '{"answer":"你好"}');

    const outcome = await askOnce({
      agent: { model: "deepseek-flash" },
      client,
      input: "你好吗？",
      limitCents: 5,
      log: () => {},
      metadata: { purpose: "pikku-test", world: "world-1" },
    });

    expect(outcome.text).toBe('{"answer":"你好"}');
    expect(requests).toHaveLength(1);
  });
});

/** Six in the morning on the island, on the day the tests begin. */
const SIX = START + 13 * HOUR;

const WORKED: ActionResult = { ok: true, summary: "Walking to the Patch." };

const FOUND: LandmarkId[] = ["orchard"];

interface TurnOptions {
  day?: number;
  known?: string[];
  found?: LandmarkId[];
  wonders?: string[];
  lasting?: string[];
  news?: Parameters<typeof observe>[3];
  x?: Observation["x"];
  heartbeat?: number;
  result?: ActionResult;
}

/** A mind on a pretend Chat API, with what it remembers kept where it can be seen. */
const setUp = (
  reply: (request: ChatRequest, index: number) => string | Promise<string>,
  stored: ChatState | null = null,
  growth: () => Growth = () => NO_GROWTH,
  abilities: () => { x: string | null } = () => NO_ABILITIES
) => {
  const { client, requests } = fakeChat(reply);
  let state: ChatState | null = stored;
  const lines: string[] = [];

  const mind = createChatMind({
    abilities,
    client,
    effort: "low",
    growth,
    log: (line) => {
      lines.push(line);
    },
    memory: {
      load: () => state,
      save: (next) => {
        state = next;
      },
    },
    model: "deepseek-flash",
    moderate: () => Promise.resolve(true),
    price: PRICE,
  });

  const world = createWorld(1, START);
  const calls: ActionCall[] = [];
  let beats = 0;

  const look = (options: TurnOptions = {}): Observation => {
    beats = options.heartbeat ?? beats + 1;
    const at = START + (options.day ?? 0) * DAY_MS + beats * SECOND;

    return {
      ...observe(world, at, beats, options.news ?? []),
      found: options.found ?? [],
      known: options.known ?? [],
      lasting: options.lasting ?? [],
      wonders: options.wonders ?? [],
      x: options.x ?? null,
    };
  };

  const turn = async (options: TurnOptions = {}) =>
    await mind.takeTurn(look(options), (call) => {
      calls.push(call);

      return options.result ?? WORKED;
    });

  return { calls, lines, look, mind, requests, remembered: () => state, turn };
};

describe("a mind that talks on Chat Completions", () => {
  it("reads what usage the API gives it, and tolerates none", () => {
    expect(usageFrom(null)).toBeNull();
    expect(usageFrom(undefined)).toBeNull();
    expect(
      usageFrom({
        completion_tokens: 12,
        completion_tokens_details: { reasoning_tokens: 3 },
        prompt_tokens: 100,
        prompt_tokens_details: { cached_tokens: 40 },
      })
    ).toStrictEqual({ cached: 40, input: 100, output: 12, reasoning: 3 });
    expect(usageFrom({})).toStrictEqual({
      cached: 0,
      input: 0,
      output: 0,
      reasoning: 0,
    });
  });

  it("writes the island and the day into the message", () => {
    const { look } = setUp(() => answer("Hello."));

    const observation = look({
      found: FOUND,
      known: ["潮汐"],
      lasting: ["海边的味道"],
      wonders: ["海有多深"],
      x: {
        postsLeft: 1,
        postReadyInSeconds: 0,
        repliesLeft: 1,
        waiting: [{ from: "keke", text: "你好吗？" }],
      },
    });

    const fresh = messageFor(
      {
        answer: null,
        day: null,
        decided: null,
        earlier: [{ at: SIX, latestOf: null, text: "找到了老果园。" }],
        heartbeat: null,
        history: [],
        lastMove: "上次走得很顺利。",
        settings: null,
        thoughts: ["还想再去一次。"],
        unheard: [],
      },
      observation,
      true
    );

    expect(fresh).toContain("你记得最牢的是：潮汐");
    expect(fresh).toContain("Off the tracks");
    expect(fresh).toContain("You keep coming back to");
    expect(fresh).toContain("Lately you have been wondering");
    expect(fresh).toContain("Written to you on X");
    expect(fresh).toContain("今天早些时候：");
    expect(fresh).toContain("找到了老果园。");
    expect(fresh).toContain("你之前一直在想");
    expect(fresh).toContain("上次走得很顺利。");
    expect(
      messageFor(
        {
          answer: null,
          day: null,
          decided: null,
          earlier: [{ at: SIX, latestOf: null, text: "找到了老果园。" }],
          heartbeat: 1,
          history: [],
          lastMove: null,
          settings: null,
          thoughts: ["还想再去一次。"],
          unheard: [],
        },
        observation,
        false
      )
    ).not.toContain("今天早些时候");
  });

  it("uses the Chinese persona and the schema's rules as its system", () => {
    const system = systemPrompt(
      { skills: [], traits: [], views: [] },
      NO_ABILITIES,
      { properties: { thought: { type: "string" } }, type: "object" }
    );

    expect(system).toContain("你叫大肥鱼");
    expect(system).toContain("一律用中文");
    expect(system).toContain("Answer with a single JSON object");
    expect(system).toContain("thought (optional): a string.");
  });

  it("asks one JSON question per turn, and carries a fresh conversation", async () => {
    const { calls, remembered, requests, turn } = setUp(() =>
      answer("想去看看。")
    );

    const first = await turn();

    const second = await turn({
      result: { ok: false, reason: "路被挡住了。" },
    });

    expect(first.thought).toBe("想去看看。");
    expect(first.settled?.map((one) => one.heartbeat)).toStrictEqual([1]);
    expect(second.settled?.map((one) => one.heartbeat)).toStrictEqual([2]);
    expect(first.settled?.[0]?.spend).toMatchObject({
      dollars: 0.00032,
      model: "deepseek-flash",
      usage: { cached: 0, input: 3000, output: 40, reasoning: 0 },
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.messages[0]).toMatchObject({ role: "system" });
    expect(requests[1]?.messages).toHaveLength(4);
    expect(JSON.stringify(requests[1]?.messages[2])).toContain("想去看看。");
    expect(calls.map((call) => call.id)).toStrictEqual(["beat-1", "beat-2"]);
    expect(calls[0]?.action).toStrictEqual({ place: "patch", type: "go_to" });
    expect(remembered()?.lastMove).toContain("路被挡住了");
  });

  it("starts over when the day or the settings change", async () => {
    let grown = false;

    const { requests, turn } = setUp(
      () => answer("又一天。"),
      null,
      () => (grown ? { skills: [], traits: ["勇敢"] } : NO_GROWTH)
    );

    await turn();
    grown = true;
    await turn({ day: 1 });

    expect(requests[1]?.messages).toHaveLength(2);
  });

  it("carries out a decision saved before a restart, without asking again", async () => {
    const { calls, requests, turn } = setUp(
      () => answer("不该被调用。"),
      {
        answer: null,
        day: 1,
        decided: {
          action: { place: "patch", type: "go_to" },
          heartbeat: 1,
          thought: "记得要做的事。",
        },
        earlier: [],
        heartbeat: 1,
        history: [],
        lastMove: null,
        settings: null,
        thoughts: [],
        unheard: [],
      },
      undefined,
      undefined
    );

    const outcome = await turn({ heartbeat: 1 });

    expect(outcome.thought).toBe("记得要做的事。");
    expect(requests).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  it("tells the next turn when an action failed, and keeps the same thought once", async () => {
    const { requests, turn } = setUp(() => answer("同一件事。"));

    await turn();
    await turn();
    const third = await turn({ result: { ok: false, reason: "走不动。" } });

    expect(third.thought).toBe("同一件事。");
    expect(requests).toHaveLength(3);
  });

  it("counts a turn that had no answer, and one the model could not read", async () => {
    const empty = setUp(() => "");

    await expect(empty.turn()).rejects.toMatchObject({
      message: "模型没有给出回答。",
      spend: { usage: { input: 3000 } },
    });

    const unreadable = setUp(() => "not json");

    await expect(unreadable.turn()).rejects.toMatchObject({
      message: "The answer was not a JSON object. It was: not json",
    });
  });

  it("counts a failed request and says what went wrong", async () => {
    const { lines, turn } = setUp(() => Promise.reject(new Error("No route.")));

    let thrown: TurnError | null = null;

    try {
      await turn();
    } catch (error) {
      if (error instanceof TurnError) {
        thrown = error;
      }
    }

    expect(thrown).toBeInstanceOf(TurnError);
    expect(thrown?.message).toBe("Error: No route.");
    expect(thrown?.spend).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("No route.");
  });

  it("passes the word check through unchanged", async () => {
    const { mind } = setUp(() => answer("Hello."));

    expect(await mind.moderate("Hello.")).toBe(true);
  });

  it("lets the next turn go on after an earlier one failed", async () => {
    let index = 0;

    const { turn } = setUp(() => {
      index += 1;

      return index === 1
        ? Promise.reject(new Error("Gone."))
        : answer("好了。");
    });

    const first = turn();
    const second = turn({ heartbeat: 2 });

    await expect(first).rejects.toThrow("Gone.");
    const finished = await second;

    expect(finished.thought).toBe("好了。");
  });

  it("warns on its own when nothing was given a logger", async () => {
    const { client } = fakeChat(() => Promise.reject(new Error("Lost.")));
    let state: ChatState | null = null;
    const warn = spyOn(console, "warn").mockImplementation(() => {});

    try {
      const mind = createChatMind({
        client,
        effort: "low",
        memory: {
          load: () => state,
          save: (next) => {
            state = next;
          },
        },
        model: "deepseek-flash",
        moderate: () => Promise.resolve(true),
        price: PRICE,
      });

      const world = createWorld(1, START);

      await expect(
        mind.takeTurn(observe(world, START + SECOND, 1, []), () => WORKED)
      ).rejects.toThrow("Lost.");
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("carries a saved decision's thought forward just once", async () => {
    const stored: ChatState = {
      answer: null,
      day: 1,
      decided: {
        action: { place: "patch", type: "go_to" },
        heartbeat: 1,
        thought: "新的念头。",
      },
      earlier: [],
      heartbeat: 1,
      history: [],
      lastMove: null,
      settings: null,
      thoughts: ["旧的念头。"],
      unheard: [],
    };

    const { remembered, turn } = setUp(() => answer("不该被调用。"), stored);

    await turn({
      heartbeat: 1,
      result: { ok: false, reason: "路被挡住了。" },
    });

    expect(remembered()?.thoughts).toStrictEqual(["旧的念头。", "新的念头。"]);
    expect(remembered()?.lastMove).toContain("路被挡住了");
  });

  it("leaves the thoughts alone when a saved decision had none", async () => {
    const stored: ChatState = {
      answer: null,
      day: 1,
      decided: {
        action: { place: "patch", type: "go_to" },
        heartbeat: 1,
        thought: null,
      },
      earlier: [],
      heartbeat: 1,
      history: [],
      lastMove: null,
      settings: null,
      thoughts: ["旧的念头。"],
      unheard: [],
    };

    const { remembered, turn } = setUp(() => answer("不该被调用。"), stored);

    await turn({ heartbeat: 1 });

    expect(remembered()?.thoughts).toStrictEqual(["旧的念头。"]);
  });

  it("has no cost to settle when the API did not say what it used", async () => {
    const { client, requests } = fakeChat(() => answer("免费。"), null);
    const memory: Box<ChatState> = { value: null };

    const mind = createChatMind({
      client,
      effort: "low",
      memory: {
        load: () => memory.value,
        save: (next) => {
          memory.value = next;
        },
      },
      model: "deepseek-flash",
      moderate: () => Promise.resolve(true),
      price: PRICE,
    });

    const world = createWorld(1, START);

    const outcome = await mind.takeTurn(
      observe(world, START + SECOND, 1, []),
      () => WORKED
    );

    expect(outcome.spend).toBeNull();
    expect(outcome.settled).toStrictEqual([]);
    expect(memory.value?.unheard).toStrictEqual([]);
    expect(requests).toHaveLength(1);
  });
});
