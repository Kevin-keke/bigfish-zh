import { describe, expect, it, spyOn } from "bun:test";

import { APIError, APIUserAbortError } from "openai";

import type { ActionCall, Turn } from "../../src/server/mind/mind.ts";
import { observe } from "../../src/server/mind/observation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { SessionState } from "../../src/server/mind/session-mind.ts";
import {
  callIdFor,
  createSessionMind,
  describeError,
  earlierWith,
  unreadable,
} from "../../src/server/mind/session-mind.ts";
import type { ActionResult } from "../../src/world/actions.ts";
import { DAY_MS, HOUR, SECOND } from "../../src/world/clock.ts";
import type { LandmarkId } from "../../src/world/landmarks.ts";
import type { WorldEvent } from "../../src/world/world.ts";
import { createWorld } from "../../src/world/world.ts";
import type { Answer, Asked, FakeOptions } from "../fake-agents-api.ts";
import { createFakeApi } from "../fake-agents-api.ts";
import { failureOf } from "./failure.ts";

const START = 200 * DAY_MS;
const PRICE = { cached: 0.01, input: 0.1, output: 0.5 };

const WORKED: ActionResult = {
  ok: true,
  summary: "Walking to the Leafy Patch.",
};

const WORLD = "world-1";

/** A pretend Bigfish who walks to the patch and says which turn it is. */
const toThePatch = (asked: Asked): Answer => ({
  text: JSON.stringify({
    do: { action: "go_to", place: "patch" },
    thought: `Thought ${asked.turn + 1}.`,
  }),
});

interface TurnOptions {
  /** How many of Bigfish's days after the start this turn is. */
  day?: number;
  /** What Bigfish remembers best, as memory would have it. */
  known?: string[];
  /** The landmarks Bigfish has come across by this turn. */
  found?: LandmarkId[];
  /** The questions Bigfish carries, as they would be told to a new session. */
  wonders?: string[];
  /** What Bigfish keeps coming back to. */
  lasting?: string[];
  /** What has happened since the mind last looked. */
  news?: WorldEvent[];
  /** What there is to do on X, for a Bigfish with a name there. */
  x?: Observation["x"];
  heartbeat?: number;
  signal?: AbortSignal;
  result?: ActionResult;
  /** Something that happens just as Bigfish's move is made. */
  onAct?: () => void;
}

/** A mind on a pretend API, with what it remembers kept where it can be seen. */
const setUp = (
  fake: Partial<FakeOptions> = {},
  stored: Partial<SessionState> | null = null
) => {
  const api = createFakeApi({
    respond: toThePatch,
    usageAfterReads: 1,
    ...fake,
  });

  let state = stored;
  let traits: string[] = [];
  let name: string | null = null;
  const lines: string[] = [];

  const mind = createSessionMind({
    abilities: () => ({ x: name }),
    client: api.client,
    effort: "low",
    growth: () => ({ skills: [], traits }),
    log: (line) => {
      lines.push(line);
    },
    memory: {
      load: () => state,
      save: (next) => {
        state = next;
      },
    },
    model: "gpt-6-luna",
    moderate: () => Promise.resolve(true),
    price: PRICE,
    world: WORLD,
  });

  const world = createWorld(1, START);
  const calls: ActionCall[] = [];
  let beats = 0;

  const turn = async (options: TurnOptions = {}): Promise<Turn> => {
    beats = options.heartbeat ?? beats + 1;
    const at = START + (options.day ?? 0) * DAY_MS + beats * SECOND;

    return await mind.takeTurn(
      {
        ...observe(world, at, beats, options.news ?? []),
        found: options.found ?? [],
        known: options.known ?? [],
        lasting: options.lasting ?? [],
        wonders: options.wonders ?? [],
        x: options.x ?? null,
      },
      (call) => {
        calls.push(call);
        options.onAct?.();

        return options.result ?? WORKED;
      },
      options.signal
    );
  };

  /** Changes what the mind remembers, as if it had come to remember it. */
  const alter = (changes: Partial<SessionState>): void => {
    state = { ...state, ...changes };
  };

  /** Changes Bigfish, as a night's sleep might. */
  const become = (trait: string): void => {
    traits = [trait];
  };

  /** Gives Bigfish a name on X, as an admin signing it in does. */
  const signIn = (handle: string): void => {
    name = handle;
  };

  return {
    alter,
    api,
    become,
    calls,
    lines,
    remembered: () => state,
    signIn,
    turn,
  };
};

/** Opens a session on the pretend API as some other program might have. */
const openStray = async (
  api: ReturnType<typeof createFakeApi>,
  world: string
): Promise<void> => {
  const events = await api.client.beta.agents.sessions.create({
    agent: { model: "gpt-6-luna" },
    environment: { type: "none" },
    input: "Hello.",
    metadata: { purpose: "pikku-mind", world },
    stream: true,
  });

  for await (const event of events) {
    if (event.type === "agent.session.idle") {
      break;
    }
  }
};

/** A pretend Bigfish who reaches for a tool before saying where to go. */
const reaching = (asked: Asked): Answer => ({
  ...toThePatch(asked),
  call: { args: { place: "patch" }, name: "go_to" },
});

/** A pretend Bigfish whose second turn runs out of time just as it starts. */
const cutShort =
  (stop: AbortController) =>
  (asked: Asked): Answer => {
    if (asked.turn === 1) {
      stop.abort();
    }

    return toThePatch(asked);
  };

/** A pretend Bigfish who thinks the same thing every turn. */
const ofOneMind = (): Answer => ({
  text: JSON.stringify({
    do: { action: "go_to", place: "patch" },
    thought: "Grass again.",
  }),
});

/** A request to the pretend API that fails as one would with no network. */
const unreachable = (): Promise<never> =>
  Promise.reject(new Error("No route."));

/** A list of sessions that cannot be had, for the same reason. */
const unlistable = (): AsyncIterable<never> => ({
  [Symbol.asyncIterator]: () => ({ next: unreachable }),
});

/**
 * Does some work with the console's warnings kept, not printed. The console
 * is put back as it was whether or not the work ends well.
 */
const overhearing = async <Done>(
  work: () => Promise<Done>
): Promise<{ done: Done; warned: string[] }> => {
  const warned: string[] = [];

  const warn = spyOn(console, "warn").mockImplementation((line: string) => {
    warned.push(line);
  });

  try {
    return { done: await work(), warned };
  } finally {
    warn.mockRestore();
  }
};

describe("a mind that is a session", () => {
  it("opens one session and gives it every turn", async () => {
    const { api, calls, turn } = setUp();
    const first = await turn();
    await turn();
    await turn();

    expect(api.created.size).toBe(1);
    expect(api.messages).toHaveLength(3);
    expect(first.thought).toBe("Thought 1.");
    expect(calls.map((call) => call.id)).toStrictEqual([
      "beat-1",
      "beat-2",
      "beat-3",
    ]);
    expect(calls[0]?.action).toStrictEqual({ place: "patch", type: "go_to" });
  });

  it("gives the session the mind's settings and a spending limit", async () => {
    const { api, turn } = setUp();
    await turn();
    const [params] = api.created.values();

    expect(params).toMatchObject({
      agent: {
        model: "gpt-6-luna",
        multi_agent: { enabled: false },
        reasoning: { effort: "low" },
        text: { format: { type: "json_schema" }, verbosity: "low" },
        tools: [{ enabled: false, type: "programmatic_tool_calling" }],
      },
      environment: { type: "none" },
      metadata: { purpose: "pikku-mind", world: WORLD },
      spend_control: { limit: 100 },
      stream: true,
    });
  });

  it("tells the model how its last move went", async () => {
    const { api, turn } = setUp();
    await turn();
    await turn({ result: { ok: false, reason: "You are already there." } });
    await turn();

    expect(api.messages[0]).not.toContain("Your last move");
    expect(api.messages[1]).toContain(
      "Your last move worked: Walking to the Leafy Patch."
    );
    expect(api.messages[2]).toContain(
      "Your last move did not work: You are already there."
    );
  });

  it("says what a turn cost during the turn after it", async () => {
    const { turn } = setUp({ baseTokens: 8000, tokensPerTurn: 200 });
    const first = await turn();
    const second = await turn();
    const third = await turn();

    expect(first.settled).toStrictEqual([]);
    expect(second.settled).toStrictEqual([
      {
        heartbeat: 1,
        spend: {
          dollars: 0.00082,
          model: "gpt-6-luna",
          usage: { cached: 0, input: 8000, output: 40, reasoning: 0 },
        },
      },
    ]);
    expect(third.settled?.[0]).toMatchObject({
      heartbeat: 2,
      spend: { usage: { cached: 7380, input: 8200 } },
    });
  });

  it("keeps asking for a cost that is slow to turn up", async () => {
    const { turn } = setUp({ usageAfterReads: 2 });
    await turn();
    const second = await turn();
    const third = await turn();

    expect(second.settled).toStrictEqual([]);
    expect(third.settled?.map((settled) => settled.heartbeat)).toStrictEqual([
      1,
    ]);
  });

  it("turns down any tool the model reaches for, and still takes its answer", async () => {
    const { api, calls, turn } = setUp({ respond: reaching });
    const first = await turn();

    expect(api.results).toStrictEqual([
      {
        call_id: "call_turn_sess_1_1",
        error: "There are no tools here.",
        success: false,
        turn_id: "turn_sess_1_1",
        type: "agent.session.input.tool_result",
      },
    ]);
    expect(first.thought).toBe("Thought 1.");
    expect(calls.map((call) => call.id)).toStrictEqual(["beat-1"]);
  });
});

/** Six in the morning on the island, on the day the tests begin. */
const SIX = START + 13 * HOUR;

const FOUND: WorldEvent = {
  aside: "An old orchard: orange trees in rows.",
  at: SIX,
  kind: "finished",
  text: "Bigfish 从绿荫地偏离小路，途中遇到了老果园。",
};

const MADE: WorldEvent = {
  at: SIX + HOUR,
  kind: "made",
  text: "Bigfish made \u201Ca wooden wheel\u201D at the workbench in the Shed.",
};

/** A look round the Leafy Patch, and what it showed. */
const looked = (at: number, aside: string): WorldEvent => ({
  aside,
  at,
  kind: "finished",
  text: "Bigfish had a good look around the Leafy Patch.",
});

describe("what the day has held so far", () => {
  it("keeps what Bigfish made, read and came across, as Bigfish was told it", () => {
    const read: WorldEvent = {
      at: SIX + 2 * HOUR,
      kind: "read",
      text: "Bigfish read \u201COranges\u201D on a site: They ripen in winter.",
    };

    expect(earlierWith([], [FOUND, MADE, read])).toStrictEqual([
      {
        at: SIX,
        latestOf: FOUND.text,
        text: `${FOUND.text} An old orchard: orange trees in rows.`,
      },
      { at: MADE.at, latestOf: null, text: MADE.text },
      { at: read.at, latestOf: null, text: read.text },
    ]);
  });

  it("leaves out the comings and goings of an ordinary day", () => {
    const reached: WorldEvent = {
      at: SIX,
      kind: "arrived",
      text: "Bigfish 到达了绿荫地。",
    };

    const fed: WorldEvent = {
      at: SIX + HOUR,
      kind: "finished",
      text: "Bigfish had a feed at the Leafy Patch.",
    };

    expect(earlierWith([], [reached, fed])).toStrictEqual([]);
  });

  it("keeps only the last look round a place", () => {
    const first = looked(SIX, "There are no berries on the bushes.");
    const second = looked(SIX + HOUR, "The rabbits have gone to ground.");
    const kept = earlierWith(earlierWith([], [first, MADE]), [second]);

    expect(kept.map((one) => one.at)).toStrictEqual([MADE.at, second.at]);
    expect(kept.at(-1)?.text).toBe(
      "Bigfish had a good look around the Leafy Patch. The rabbits have gone to ground."
    );
  });

  it("keeps a thing once, however often it is told", () => {
    expect(earlierWith(earlierWith([], [MADE]), [MADE])).toHaveLength(1);
  });

  it("does not grow without end", () => {
    const many = Array.from({ length: 80 }, (_, index) => ({
      ...MADE,
      at: SIX + index * SECOND,
    }));

    const kept = earlierWith([], many);

    expect(kept).toHaveLength(30);
    expect(kept.at(-1)?.at).toBe(many.at(-1)?.at);
  });
});

describe("starting a new session", () => {
  it("tells one started in the middle of a day what the day has held", async () => {
    const { alter, api, turn } = setUp();
    await turn({ news: [FOUND] });
    await turn({ news: [MADE] });
    alter({ inputs: [21_000, 24_000, 22_000] });
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.messages[1]).not.toContain("Earlier today");
    expect(api.messages[2]).toContain(
      [
        "Earlier today:",
        `- 6:00 am: ${FOUND.text} An old orchard: orange trees in rows.`,
        `- 7:00 am: ${MADE.text}`,
      ].join("\n")
    );
  });

  it("does not tell it what it is being told as news this turn", async () => {
    const { alter, api, turn } = setUp();
    await turn({ news: [FOUND] });
    alter({ inputs: [21_000, 24_000, 22_000] });
    await turn({ news: [MADE] });
    const [, second] = api.messages;

    expect(second).toContain(
      "Earlier today:\n- 6:00 am: Bigfish 从绿荫地偏离小路，途中遇到了老果园。"
    );
    expect(second?.split("a wooden wheel")).toHaveLength(2);
  });

  it("tells news that a failed turn did not take in once, and as news", async () => {
    const { api, remembered, turn } = setUp({
      respond: (asked) =>
        asked.turn === 1
          ? { fail: "server_error", text: "" }
          : toThePatch(asked),
    });

    await turn();
    await expect(turn({ news: [MADE] })).rejects.toThrow("server_error");
    await turn({ news: [MADE] });
    const third = api.messages.at(2);

    expect(api.created.size).toBe(2);
    expect(third).toContain("Since you last looked:");
    expect(third).not.toContain("Earlier today");
    expect(third?.split("a wooden wheel")).toHaveLength(2);
    expect(remembered()?.today).toHaveLength(1);
  });

  it("begins each morning with nothing earlier in the day", async () => {
    const { api, remembered, turn } = setUp();
    await turn({ news: [FOUND, MADE] });
    await turn({ day: 1 });

    expect(api.created.size).toBe(2);
    expect(api.messages[1]).not.toContain("Earlier today");
    expect(remembered()?.today).toStrictEqual([]);
  });

  it("does so each morning, and passes on what Bigfish was thinking", async () => {
    const { api, turn } = setUp();
    await turn();
    await turn();
    await turn({ day: 1 });

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(api.messages[2]).toContain(
      "Earlier, you were thinking: Thought 1. Thought 2."
    );
  });

  it("reads what the old session's turns cost before removing it", async () => {
    const { api, turn } = setUp();
    await turn();
    const next = await turn({ day: 1 });

    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(next.settled?.map((settled) => settled.heartbeat)).toStrictEqual([
      1,
    ]);
  });

  it("passes a thought on once, however often Bigfish has had it", async () => {
    const { api, remembered, turn } = setUp({ respond: ofOneMind });
    await turn();
    await turn();
    await turn({ day: 1 });

    expect(remembered()?.thoughts).toStrictEqual(["Grass again."]);
    expect(api.messages[2]?.split("Grass again.")).toHaveLength(2);
  });

  it("does so when the session has grown big", async () => {
    const { alter, api, remembered, turn } = setUp();
    await turn();
    alter({ inputs: [21_000, 24_000, 22_000] });
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(remembered()?.inputs).toStrictEqual([]);
  });

  it("is not taken in by one turn the API counted twice", async () => {
    const { alter, api, turn } = setUp();
    await turn();
    alter({ inputs: [9000, 24_000, 9400] });
    await turn();

    expect(api.created.size).toBe(1);
  });

  it("does so when its settings are not the ones the session was given", async () => {
    const { alter, api, turn } = setUp();
    await turn();
    await turn();
    // As after a change to the persona, or to the model.
    alter({ settings: "earlier" });
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
  });

  it("does so when Bigfish has changed, with the change in its instructions", async () => {
    const { api, become, turn } = setUp();
    await turn();
    become("You have grown fond of rainy mornings.");
    await turn();
    const [, second] = api.created.values();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(second?.agent?.instructions).toContain(
      "- You have grown fond of rainy mornings."
    );
  });

  it("does so when Bigfish is given a name on X, with what is done there in its instructions and its answers", async () => {
    const { api, signIn, turn } = setUp();
    await turn();
    signIn("bigfish_world");
    await turn();
    const [first, second] = api.created.values();

    const offered = (agent: typeof first) =>
      JSON.stringify(agent?.agent?.text?.format ?? null);

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(first?.agent?.instructions).not.toContain("- post: ");
    expect(offered(first)).not.toContain('"post"');
    expect(second?.agent?.instructions).toContain(
      "goes out under the name @bigfish_world"
    );
    expect(offered(second)).toContain('"post"');
  });

  it("reminds a new session of what has been written to Bigfish on X and not answered", async () => {
    const x = {
      postReadyInSeconds: 0,
      postsLeft: 3,
      repliesLeft: 5,
      waiting: [{ from: "sam", text: "hello from the mainland!" }],
    };

    const { api, turn } = setUp();
    await turn({ x });
    await turn({ x });

    expect(api.messages[0]).toContain(
      "Written to you on X, and not answered:\n- @sam wrote: “hello from the mainland!”"
    );
    expect(api.messages[1]).not.toContain("mainland");
    expect(api.messages[1]).toContain("Not yet answered there (reply): @sam");
  });

  it("reminds a new session of what Bigfish remembers best", async () => {
    const { api, turn } = setUp();
    await turn({ known: ["The ferry is often late."] });
    await turn({ known: ["The ferry is often late."] });

    expect(api.messages[0]).toContain(
      "What you remember best: The ferry is often late."
    );
    expect(api.messages[1]).not.toContain("What you remember best");
  });

  it("reminds a new session of what Bigfish has found off the tracks", async () => {
    const { api, turn } = setUp();
    await turn({ found: ["cairn"] });
    await turn({ found: ["cairn"] });

    expect(api.messages[0]).toContain(
      "Off the tracks, you have come across: 石堆 (a wander from lookout)."
    );
    expect(api.messages[1]).not.toContain("you have come across");
  });

  it("reminds a new session of what Bigfish keeps coming back to", async () => {
    const { api, turn } = setUp();
    await turn({ lasting: ["tides", "kites"] });
    await turn({ lasting: ["tides", "kites"] });

    expect(api.messages[0]).toContain("You keep coming back to: tides, kites.");
    expect(api.messages[1]).not.toContain("You keep coming back to");
  });

  it("reminds a new session of what Bigfish has been wondering about", async () => {
    const { api, turn } = setUp();
    await turn({ wonders: ["Where does the ferry go at night?"] });
    await turn({ wonders: ["Where does the ferry go at night?"] });

    expect(api.messages[0]).toContain(
      "Lately you have been wondering: Where does the ferry go at night?"
    );
    expect(api.messages[1]).not.toContain("Lately you have been wondering");
  });

  it("does so after a turn that went wrong", async () => {
    const { api, turn } = setUp({
      respond: (asked) =>
        asked.turn === 1
          ? { fail: "server_error", text: "" }
          : toThePatch(asked),
    });

    await turn();
    await expect(turn()).rejects.toThrow("server_error: It went wrong.");
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
  });

  it("does so after an answer it cannot read", async () => {
    const { api, calls, turn } = setUp({
      respond: (asked) =>
        asked.turn === 0 ? { text: "Off to the patch!" } : toThePatch(asked),
    });

    await expect(turn()).rejects.toThrow(
      "The answer was not a JSON object. It was: Off to the patch!"
    );
    await turn();

    expect(calls).toHaveLength(1);
    expect(api.deleted).toStrictEqual(["sess_1"]);
  });

  it("says what a turn produced when it ends with no answer", async () => {
    const empty = setUp({ respond: () => ({ text: " " }) });

    const aside = setUp({
      respond: () => ({ aside: true, text: "Off to the patch!" }),
    });

    await expect(empty.turn()).rejects.toThrow(
      "The turn ended with no answer. It produced: 1 message."
    );
    await expect(aside.turn()).rejects.toThrow(
      "The turn ended with no answer. It produced: 1 message. The last thing said while working was: Off to the patch!"
    );
    expect(
      unreadable("Unread.", { commentary: null, items: {}, text: "" })
    ).toBe("The turn ended with no answer. It produced: nothing.");
  });
});

describe("a turn that fails", () => {
  it("still says what earlier turns cost", async () => {
    const { turn } = setUp({
      respond: (asked) =>
        asked.turn === 1
          ? { fail: "server_error", text: "" }
          : toThePatch(asked),
    });

    await turn();
    const failure = await failureOf(turn());

    expect(failure.settled.map((settled) => settled.heartbeat)).toStrictEqual([
      1,
    ]);
  });

  it("leaves the news of the last move for the turn after", async () => {
    const { api, turn } = setUp({
      respond: (asked) =>
        asked.turn === 1
          ? { fail: "server_error", text: "" }
          : toThePatch(asked),
    });

    await turn();
    await expect(turn()).rejects.toThrow("server_error");
    await turn();

    expect(api.messages[2]).toContain(
      "Your last move worked: Walking to the Leafy Patch."
    );
  });

  it("gives up when it runs out of time, and leaves that session", async () => {
    const { api, turn } = setUp();
    await turn();

    await expect(turn({ signal: AbortSignal.abort() })).rejects.toThrow(
      "Timed out."
    );
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
  });

  it("keeps what earlier turns cost for the turn after, with nobody left to hear it", async () => {
    const { turn } = setUp();
    await turn();
    const failure = await failureOf(turn({ signal: AbortSignal.abort() }));
    const next = await turn();

    expect(failure.settled).toStrictEqual([]);
    expect(next.settled?.map((settled) => settled.heartbeat)).toStrictEqual([
      1,
    ]);
  });

  it("keeps it too when the time runs out as Bigfish's move is made", async () => {
    const stop = new AbortController();
    const { remembered, turn } = setUp();
    await turn();

    const late = await turn({
      onAct: () => {
        stop.abort();
      },
      signal: stop.signal,
    });

    const kept = remembered()?.unheard?.map((settled) => settled.heartbeat);
    const next = await turn();

    expect(late.settled).toStrictEqual([]);
    expect(kept).toStrictEqual([1]);
    expect(next.settled?.map((settled) => settled.heartbeat)).toStrictEqual([
      1, 2,
    ]);
    expect(remembered()?.unheard).toStrictEqual([]);
  });

  it("still owes the cost of a turn cut short once it had begun", async () => {
    const stop = new AbortController();
    const { remembered, turn } = setUp({ respond: cutShort(stop) });
    await turn();

    await expect(turn({ signal: stop.signal })).rejects.toThrow("Timed out.");

    expect(remembered()?.owed).toStrictEqual([
      { heartbeat: 2, sessionId: "sess_1", turnId: "turn_sess_1_2" },
    ]);
  });
});

describe("after a restart", () => {
  it("carries out a choice already made, without asking again", async () => {
    const { api, calls, remembered, turn } = setUp(
      {},
      {
        decided: {
          action: { place: "cove", type: "go_to" },
          heartbeat: 7,
          thought: "A paddle, I think.",
        },
        sessionId: "sess_before",
      }
    );

    const again = await turn({ heartbeat: 7 });

    expect(again.thought).toBe("A paddle, I think.");
    expect(calls).toStrictEqual([
      { action: { place: "cove", type: "go_to" }, id: callIdFor(7) },
    ]);
    expect(api.messages).toStrictEqual([]);
    expect(remembered()?.lastMove).toBe(
      "Your last move worked: Walking to the Leafy Patch."
    );
  });

  it("leaves a session that was part-way through a turn", async () => {
    const { alter, api, remembered, turn } = setUp();
    await turn();
    // The server stopped after the next message went and before any answer.
    alter({ stale: true });
    await turn();

    expect(api.created.size).toBe(2);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(remembered()?.stale).toBeFalsy();
  });
});

describe("sessions nobody is using", () => {
  it("are removed each morning, if they are this world's", async () => {
    let longAgo = true;

    const { api, turn } = setUp({
      createdAt: () => (longAgo ? 0 : Date.now() / 1000),
    });

    await openStray(api, WORLD);
    await openStray(api, "another-world");
    longAgo = false;
    await turn();

    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(api.open()).toStrictEqual(["sess_2", "sess_3"]);
  });

  it("are no trouble if they have already gone", async () => {
    const { api, lines, turn } = setUp({}, { sessionId: "sess_gone" });
    await turn();

    expect(api.created.size).toBe(1);
    expect(lines).toStrictEqual([]);
  });

  it("are left alone if they have only just been opened", async () => {
    const { api, turn } = setUp();
    await openStray(api, WORLD);
    await turn();

    expect(api.deleted).toStrictEqual([]);
  });

  it("do not hold a turn up when one cannot be removed, which is noted", async () => {
    const { api, lines, turn } = setUp();
    Object.assign(api.client.beta.agents.sessions, { delete: unreachable });
    await turn();
    const next = await turn({ day: 1 });

    expect(next.thought).toBe("Thought 2.");
    expect(api.created.size).toBe(2);
    expect(lines).toStrictEqual([
      "Could not remove session sess_1: Error: No route.",
    ]);
  });

  it("do not hold a turn up when they cannot be looked for, which is noted", async () => {
    const { api, lines, turn } = setUp();
    Object.assign(api.client.beta.agents.sessions, { list: unlistable });
    const first = await turn();

    expect(first.thought).toBe("Thought 1.");
    expect(lines).toStrictEqual([
      "Could not look for stray sessions: Error: No route.",
    ]);
  });

  it("are noted on the console by a mind given nowhere else to note them", async () => {
    const api = createFakeApi({ respond: toThePatch, usageAfterReads: 1 });
    Object.assign(api.client.beta.agents.sessions, { list: unlistable });

    const mind = createSessionMind({
      client: api.client,
      effort: "low",
      memory: {
        load: () => null,
        save: () => {
          // One turn has nothing to remember for the next.
        },
      },
      model: "gpt-6-luna",
      moderate: () => Promise.resolve(true),
      price: PRICE,
      world: WORLD,
    });

    const { done, warned } = await overhearing(() =>
      mind.takeTurn(
        observe(createWorld(1, START), START + SECOND, 1, []),
        () => WORKED
      )
    );

    expect(done.thought).toBe("Thought 1.");
    expect(warned).toStrictEqual([
      "Could not look for stray sessions: Error: No route.",
    ]);
  });
});

describe("why a request went wrong", () => {
  it("is that it timed out, however the wait was called off", () => {
    const late = new DOMException("The operation timed out.", "TimeoutError");

    expect(describeError(new APIUserAbortError())).toBe("Timed out.");
    expect(describeError(late)).toBe("Timed out.");
  });

  it("is the API's own code for it, and what the API said", () => {
    const refused = APIError.generate(
      429,
      { error: { code: "rate_limited", message: "Slow down." } },
      undefined,
      new Headers()
    );

    expect(describeError(refused)).toBe("rate_limited: 429 Slow down.");
  });

  it("is the name of any other error, and what it says", () => {
    expect(describeError(new TypeError("The socket closed."))).toBe(
      "TypeError: The socket closed."
    );
  });

  it("is whatever was thrown, if that was not an error at all", () => {
    expect(describeError("Out of paper.")).toBe("Out of paper.");
  });
});
