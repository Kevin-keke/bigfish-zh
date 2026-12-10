import { describe, expect, it } from "bun:test";

import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";

import {
  CONTAINER_DOLLARS,
  MAKER_INSTRUCTIONS,
  PICTURE_PATH,
  createMaker,
  fitMade,
  parseMade,
  tidyWhat,
} from "../../src/server/jobs/maker.ts";
import type { Moderate } from "../../src/server/mind/moderation.ts";
import { MADE_MAX_BYTES } from "../../src/world/made.ts";
import { clientWith } from "../fake-agents-api.ts";
import { tinyPng } from "./fixtures/tiny-png.ts";

/** A pretend session that is making something, as the API would report it. */
interface Pretend {
  status: "in_progress" | "idle" | "failed" | "budget_reached";
  error: string | null;
  /** Each turn's status, and the tokens it read and wrote if it has said. */
  turns: { status: string; tokens: [number, number] | null }[];
  /** Whether asking for its turns fails, as it would with no network. */
  turnsLost?: boolean;
  /** What it said last. Null if it never said a word. */
  answer: string | null;
  artifacts: { path: string; size: number; bytes: Uint8Array<ArrayBuffer> }[];
}

const ANSWER = JSON.stringify({
  made: true,
  shows: "A wind chime of old tins and shells hangs from a stick.",
  title: "Tins and Shells",
});

const finished = (over: Partial<Pretend> = {}): Pretend => ({
  answer: ANSWER,
  artifacts: [{ bytes: tinyPng(), path: PICTURE_PATH, size: 456 }],
  error: null,
  status: "idle",
  turns: [{ status: "completed", tokens: [50_000, 2000] }],
  ...over,
});

const listed = <T>(items: readonly T[]): AsyncIterable<T> => ({
  async *[Symbol.asyncIterator]() {
    yield* items;
  },
});

/** A list that cannot be had: asking for it fails as a request would. */
const unlistable = (): AsyncIterable<never> => ({
  [Symbol.asyncIterator]: () => ({
    next: () => Promise.reject(new Error("No route.")),
  }),
});

/** What a pretend Agents API was asked to do, by the session's ID. */
interface Asked {
  cancelled: string[];
  created: SessionCreateParams[];
  deleted: string[];
}

/** A pretend Agents API with one session, and a note of what it was asked. */
const pretend = (session: Pretend) => {
  const asked: Asked = { cancelled: [], created: [], deleted: [] };

  const sessions = {
    artifacts: {
      content: (id: string) =>
        Promise.resolve(new Response(session.artifacts[Number(id)]?.bytes)),
      list: () =>
        listed(
          session.artifacts.map((artifact, index) => ({
            id: String(index),
            path: artifact.path,
            size_bytes: artifact.size,
          }))
        ),
    },
    create: (params: SessionCreateParams) => {
      asked.created.push(params);

      return Promise.resolve({ id: "sess_1", status: "in_progress" });
    },
    delete: (id: string) => {
      asked.deleted.push(id);

      return Promise.resolve({ deleted: true, id });
    },
    events: {
      create: (id: string) => {
        asked.cancelled.push(id);

        return Promise.resolve({});
      },
    },
    items: {
      list: () =>
        listed([
          ...(session.answer === null
            ? []
            : [
                {
                  content: [{ text: session.answer, type: "output_text" }],
                  role: "assistant",
                  type: "message",
                },
              ]),
          { type: "command_execution" },
        ]),
    },
    list: () => listed([]),
    retrieve: (id: string) =>
      Promise.resolve({ error: session.error, id, status: session.status }),
    turns: {
      list: () =>
        session.turnsLost
          ? unlistable()
          : listed(
              session.turns.map((turn) => ({
                status: turn.status,
                usage:
                  turn.tokens === null
                    ? null
                    : {
                        input_tokens: turn.tokens[0],
                        input_tokens_details: { cached_tokens: 0 },
                        output_tokens: turn.tokens[1],
                        output_tokens_details: { reasoning_tokens: 0 },
                      },
              }))
            ),
    },
  };

  const maker = createMaker({
    client: clientWith(sessions),
    effort: "low",
    log: () => {
      // Nothing in these tests goes wrong in a way worth a line.
    },
    model: "gpt-6-luna",
    price: { cached: 0.01, input: 0.1, output: 0.5 },
    usageWait: { everyMs: 1, forMs: 5 },
    world: "7",
  });

  return { asked, maker };
};

const fit: Moderate = () => Promise.resolve(true);
const unfit: Moderate = () => Promise.resolve(false);

describe("what the maker says of what it made", () => {
  it("is kept as a name and a line", () => {
    expect(parseMade(ANSWER)).toStrictEqual({
      ok: true,
      value: {
        shows: "A wind chime of old tins and shells hangs from a stick.",
        title: "Tins and Shells",
      },
    });
  });

  it("loses any link, address or word of where the picture is kept", () => {
    const linked = parseMade(
      JSON.stringify({
        made: true,
        shows:
          "Two frogs sail a milk-carton boat. [View the picture](</workspace/outputs/picture.png>).",
        title: "Frogs' Boat https://example.com/boat",
      })
    );

    const pathed = parseMade(
      JSON.stringify({
        made: true,
        shows: "A kite of leaves, saved at /workspace/outputs/picture.png",
        title: "Leaf Kite",
      })
    );

    expect(linked).toMatchObject({
      value: {
        shows: "Two frogs sail a milk-carton boat.",
        title: "Frogs' Boat",
      },
    });
    expect(pathed).toMatchObject({
      value: { shows: "A kite of leaves, saved at" },
    });
  });

  it("is cut to length", () => {
    const long = parseMade(
      JSON.stringify({
        made: true,
        shows: "A very long boat. ".repeat(40),
        title: "Boat ".repeat(40),
      })
    );

    expect(long.ok && long.value?.title.length).toBeLessThanOrEqual(60);
    expect(long.ok && long.value?.shows.length).toBeLessThanOrEqual(160);
  });

  it("counts for nothing if nothing was made, or it has no name", () => {
    const notMade = JSON.stringify({ made: false, shows: "x", title: "y" });

    const unnamed = JSON.stringify({
      made: true,
      shows: "A boat.",
      title: " ",
    });

    expect(parseMade(notMade)).toStrictEqual({ ok: true, value: null });
    expect(parseMade(unnamed)).toStrictEqual({ ok: true, value: null });
    expect(parseMade("A boat!")).toMatchObject({ ok: false });
  });

  it("counts for nothing if its name or its line is not words at all", () => {
    const unnamed = JSON.stringify({ made: true, shows: "A boat.", title: 7 });
    const unsaid = JSON.stringify({ made: true, shows: null, title: "Boat" });

    expect(parseMade(unnamed)).toStrictEqual({ ok: true, value: null });
    expect(parseMade(unsaid)).toStrictEqual({ ok: true, value: null });
  });

  it("is checked like anything else that is shown", async () => {
    const made = { shows: "A boat.", title: "Boat" };

    await expect(fitMade(made, fit)).resolves.toStrictEqual(made);
    await expect(fitMade(made, unfit)).resolves.toBeNull();
  });
});

describe("starting to make something", () => {
  it("opens a session with a small computer that can reach nothing", async () => {
    const { asked, maker } = pretend(finished());
    const id = await maker.begin("a wind chime\nfrom old tins");
    const [created] = asked.created;

    expect(id).toBe("sess_1");
    expect(created?.environment).toStrictEqual({
      container_size: "small",
      network: { access: "disabled" },
      type: "openai_hosted",
    });
    expect(created?.input).toBe(
      "Bigfish wants to make: a wind chime from old tins"
    );
    expect(created?.spend_control).toStrictEqual({ limit: 25 });
    expect(created?.metadata).toStrictEqual({
      purpose: "pikku-maker",
      world: "7",
    });
  });

  it("gives it the maker's instructions, and no tools of ours", async () => {
    const { asked, maker } = pretend(finished());
    await maker.begin("a kite");
    const agent = asked.created[0]?.agent;

    expect(agent?.instructions).toBe(MAKER_INSTRUCTIONS);
    expect(agent?.tools).toBeUndefined();
    expect(agent?.model).toBe("gpt-6-luna");
    expect(MAKER_INSTRUCTIONS).toContain(PICTURE_PATH);
    expect(tidyWhat("a kite ".repeat(30)).length).toBeLessThanOrEqual(80);
  });
});

describe("looking in on what is being made", () => {
  it("says it is still going while the session is at work", async () => {
    const working = pretend(finished({ status: "in_progress" }));
    const starting = pretend(finished({ turns: [] }));

    const queued = pretend(
      finished({ turns: [{ status: "queued", tokens: null }] })
    );

    await expect(working.maker.check("sess_1")).resolves.toStrictEqual({
      state: "going",
    });
    await expect(starting.maker.check("sess_1")).resolves.toStrictEqual({
      state: "going",
    });
    await expect(queued.maker.check("sess_1")).resolves.toStrictEqual({
      state: "going",
    });
    expect(working.asked.deleted).toStrictEqual([]);
  });

  it("collects the picture and its words, and removes the session", async () => {
    const { asked, maker } = pretend(finished());
    const checked = await maker.check("sess_1");

    expect(checked).toMatchObject({
      made: { title: "Tins and Shells" },
      state: "over",
      why: null,
    });
    expect(checked.state === "over" && checked.picture).toStrictEqual(
      tinyPng()
    );
    expect(asked.deleted).toStrictEqual(["sess_1"]);
  });

  it("counts the tokens and the computer in what it cost", async () => {
    const { maker } = pretend(finished());
    const checked = await maker.check("sess_1");
    const spend = checked.state === "over" ? checked.spend : null;

    // 50,000 tokens read and 2,000 written, at the price given above.
    expect(spend?.dollars).toBeCloseTo(0.005 + 0.001 + CONTAINER_DOLLARS);
    expect(spend?.usage).toStrictEqual({
      cached: 0,
      input: 50_000,
      output: 2000,
      reasoning: 0,
    });
    expect(spend?.model).toBe("gpt-6-luna");
  });

  it("still counts the computer when the tokens are never told", async () => {
    const { maker } = pretend(
      finished({ turns: [{ status: "completed", tokens: null }] })
    );

    const checked = await maker.check("sess_1");

    expect(checked.state === "over" && checked.spend.dollars).toBeCloseTo(
      CONTAINER_DOLLARS
    );
  });

  it("says why when nothing came of it", async () => {
    const failed = pretend(
      finished({ error: "It fell over.", status: "failed" })
    );

    const spent = pretend(finished({ status: "budget_reached" }));
    const unsaved = pretend(finished({ artifacts: [] }));

    const refused = pretend(
      finished({
        answer: JSON.stringify({ made: false, shows: "", title: "" }),
      })
    );

    await expect(failed.maker.check("sess_1")).resolves.toMatchObject({
      made: null,
      picture: null,
      why: "It fell over.",
    });
    await expect(spent.maker.check("sess_1")).resolves.toMatchObject({
      why: "The session was budget_reached.",
    });
    await expect(unsaved.maker.check("sess_1")).resolves.toMatchObject({
      picture: null,
      why: "No picture was saved, or it was too big.",
    });
    await expect(refused.maker.check("sess_1")).resolves.toMatchObject({
      why: "Nothing was made.",
    });
    expect(failed.asked.deleted).toStrictEqual(["sess_1"]);
  });

  it("says why when what the session said cannot be read, or it said nothing", async () => {
    const rambling = pretend(finished({ answer: "Here is your wind chime!" }));
    const silent = pretend(finished({ answer: null }));

    await expect(rambling.maker.check("sess_1")).resolves.toMatchObject({
      made: null,
      picture: null,
      state: "over",
      why: "The answer was not a JSON object.",
    });
    await expect(silent.maker.check("sess_1")).resolves.toMatchObject({
      made: null,
      why: "The answer was not a JSON object.",
    });
    expect(silent.asked.deleted).toStrictEqual(["sess_1"]);
  });

  it("takes only the one picture it asked for, and not a huge one", async () => {
    const other = pretend(
      finished({
        artifacts: [
          { bytes: tinyPng(), path: "/workspace/outputs/notes.txt", size: 9 },
        ],
      })
    );

    const huge = pretend(
      finished({
        artifacts: [
          { bytes: tinyPng(), path: PICTURE_PATH, size: MADE_MAX_BYTES + 1 },
        ],
      })
    );

    await expect(other.maker.check("sess_1")).resolves.toMatchObject({
      picture: null,
    });
    await expect(huge.maker.check("sess_1")).resolves.toMatchObject({
      picture: null,
    });
  });
});

describe("giving up on what is being made", () => {
  it("stops the session, removes it and says what it had cost", async () => {
    const { asked, maker } = pretend(finished({ status: "in_progress" }));
    const spend = await maker.stop("sess_1");

    expect(asked.cancelled).toStrictEqual(["sess_1"]);
    expect(asked.deleted).toStrictEqual(["sess_1"]);
    expect(spend.dollars).toBeGreaterThanOrEqual(CONTAINER_DOLLARS);
    expect(spend.model).toBe("gpt-6-luna");
  });

  it("counts the computer alone when what the session used cannot be found out", async () => {
    const { asked, maker } = pretend(
      finished({ status: "in_progress", turnsLost: true })
    );

    const spend = await maker.stop("sess_1");

    expect(spend.dollars).toBe(CONTAINER_DOLLARS);
    expect(spend.usage).toStrictEqual({
      cached: 0,
      input: 0,
      output: 0,
      reasoning: 0,
    });
    expect(asked.deleted).toStrictEqual(["sess_1"]);
  });
});
