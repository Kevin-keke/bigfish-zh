import { describe, expect, it } from "bun:test";

import type OpenAI from "openai";

import {
  CHAT_MAKER_INSTRUCTIONS,
  colourOf,
  createChatMaker,
  crc32,
  cutoutOf,
  cutoutsIn,
  drawPng,
} from "../../src/server/jobs/maker-chat.ts";
import type { Checked, MakerOptions } from "../../src/server/jobs/maker.ts";
import { cleanDrawing } from "../../src/server/pictures.ts";

const PRICE = { cached: 0.01, input: 0.1, output: 0.5 };

interface FakeUsage {
  completion_tokens?: number | null;
  completion_tokens_details?: { reasoning_tokens?: number | null } | null;
  prompt_tokens?: number | null;
  prompt_tokens_details?: { cached_tokens?: number | null } | null;
}

interface ChatRequest {
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  model: string;
  reasoning_effort?: string;
  response_format?: { type: string };
  stream?: boolean;
}

/** The full usage the pretend API reports by default. */
const USAGE: FakeUsage = {
  completion_tokens: 40,
  completion_tokens_details: { reasoning_tokens: 5 },
  prompt_tokens: 3000,
  prompt_tokens_details: { cached_tokens: 1000 },
};

/** An answer that asks for a simple picture. */
const PICTURE = JSON.stringify({
  cutouts: [
    { color: "#102030", kind: "background" },
    { color: "#ff0000", h: 2, kind: "rect", w: 2, x: 1, y: 1 },
  ],
  made: true,
  shows: "一只贝壳做的小船。",
  title: "贝壳船",
});

/** A client that answers Chat Completions without going anywhere. */
const fakeChat = (replies: string[], usage: FakeUsage | null = USAGE) => {
  const requests: ChatRequest[] = [];

  const completions = {
    create: (body: ChatRequest) => {
      requests.push(body);
      const content = replies.shift() ?? "";

      return Promise.resolve({
        choices: [{ message: { content, role: "assistant" } }],
        id: `chat_${requests.length}`,
        usage,
      });
    },
  };

  const pretend = {
    baseURL: "https://api.deepseek.com",
    chat: { completions },
  };

  // SAFETY: the maker only reads `baseURL` and calls `chat.completions.create`.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- a pretend client has no type in common with the real class.
  const client = pretend as unknown as OpenAI;

  return { client, requests };
};

/** Makes the options a chat maker needs around a pretend client. */
const optionsFor = (client: OpenAI): MakerOptions => ({
  client,
  effort: "low",
  log: () => {},
  model: "deepseek-flash",
  price: PRICE,
  world: "7",
});

/** Narrows a check to one that is over. */
const over = (checked: Checked): Extract<Checked, { state: "over" }> => {
  if (checked.state !== "over") {
    throw new TypeError("Expected a finished making session.");
  }

  return checked;
};

/** Reads the unfiltered scanlines back out of a small PNG. */
const scanlines = async (png: Uint8Array): Promise<Uint8Array> => {
  const blocks: Uint8Array[] = [];
  let at = 8;

  while (at + 12 <= png.length) {
    const length = new DataView(png.buffer, png.byteOffset + at, 4).getUint32(
      0
    );

    const name = String.fromCodePoint(...png.subarray(at + 4, at + 8));

    if (name === "IDAT") {
      blocks.push(png.subarray(at + 8, at + 8 + length));
    }

    at += length + 12;
  }

  const size = blocks.reduce((total, block) => total + block.length, 0);
  const joined = new Uint8Array(size);
  let offset = 0;

  for (const block of blocks) {
    joined.set(block, offset);
    offset += block.length;
  }

  const stream = new DecompressionStream("deflate");
  const writer = stream.writable.getWriter();

  void writer.write(joined);
  void writer.close();

  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
};

/** Reads one pixel out of unfiltered scanlines. */
const pixelAt = (
  raw: Uint8Array,
  width: number,
  x: number,
  y: number
): number[] => {
  const at = y * (width * 3 + 1) + 1 + x * 3;

  return [...raw.subarray(at, at + 3)];
};

describe("reading a chat maker's colours and pieces", () => {
  it("reads #rrggbb colours and refuses anything else", () => {
    expect(colourOf("#102030")).toStrictEqual([16, 32, 48]);
    expect(colourOf("#ffffff")).toStrictEqual([255, 255, 255]);
    expect(colourOf("red")).toBeNull();
    expect(colourOf(7)).toBeNull();
  });

  it("reads all four kinds of piece and refuses bad ones", () => {
    expect(cutoutOf({ color: "#ffffff", kind: "background" })).toStrictEqual({
      ok: true,
      value: { color: "#ffffff", kind: "background" },
    });
    expect(
      cutoutOf({ color: "#ff0000", h: 4, kind: "rect", w: 8, x: 1, y: 2 })
    ).toStrictEqual({
      ok: true,
      value: { color: "#ff0000", h: 4, kind: "rect", w: 8, x: 1, y: 2 },
    });
    expect(
      cutoutOf({ color: "#00ff00", kind: "ellipse", rx: 3, ry: 5, x: 4, y: 6 })
    ).toStrictEqual({
      ok: true,
      value: { color: "#00ff00", kind: "ellipse", rx: 3, ry: 5, x: 4, y: 6 },
    });
    expect(
      cutoutOf({
        color: "#0000ff",
        kind: "polygon",
        points: [0, 0, 1, 0, 1, 1],
      })
    ).toStrictEqual({
      ok: true,
      value: {
        color: "#0000ff",
        kind: "polygon",
        points: [0, 0, 1, 0, 1, 1],
      },
    });

    expect(cutoutOf("not a piece")).toStrictEqual({
      ok: false,
      reason: "A piece was not an object with a kind.",
    });
    expect(cutoutOf({ color: 5, kind: "background" })).toStrictEqual({
      ok: false,
      reason: "A piece was not an object with a kind.",
    });
    expect(cutoutOf({ color: "#ffffff", kind: "rect", x: 1 })).toStrictEqual({
      ok: false,
      reason: "A rectangle had no place or size.",
    });
    expect(cutoutOf({ color: "#ffffff", kind: "ellipse", x: 1 })).toStrictEqual(
      {
        ok: false,
        reason: "An ellipse had no centre or radii.",
      }
    );
    expect(
      cutoutOf({ color: "#ffffff", kind: "polygon", points: [0, 0] })
    ).toStrictEqual({
      ok: false,
      reason: "A polygon had no points.",
    });
    expect(
      cutoutOf({
        color: "#ffffff",
        kind: "polygon",
        points: [0, 0, 1, 0, "x", 1],
      })
    ).toStrictEqual({
      ok: false,
      reason: "A polygon had a point that was not a number.",
    });
    expect(cutoutOf({ color: "#ffffff", kind: "star" })).toStrictEqual({
      ok: false,
      reason: "A piece was of an unknown kind.",
    });
  });

  it("clamps coordinates that run outside the canvas", () => {
    const read = cutoutOf({
      color: "#ff0000",
      h: -3,
      kind: "rect",
      w: 5000,
      x: -2,
      y: 1000,
    });

    expect(read).toStrictEqual({
      ok: true,
      value: { color: "#ff0000", h: 0, kind: "rect", w: 800, x: 0, y: 600 },
    });
  });

  it("reads the pieces from an answer, or nothing from a bad one", () => {
    expect(cutoutsIn(PICTURE)).toStrictEqual([
      { color: "#102030", kind: "background" },
      { color: "#ff0000", h: 2, kind: "rect", w: 2, x: 1, y: 1 },
    ]);
    expect(cutoutsIn("{}")).toStrictEqual([]);
    expect(
      cutoutsIn(
        JSON.stringify({ cutouts: [{ color: "#ffffff", kind: "star" }] })
      )
    ).toStrictEqual([]);
  });

  it("knows the standard CRC-32 checksum", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcb_f4_39_26);
  });
});

describe("drawing a chat maker's picture", () => {
  it("writes a PNG with each piece where it belongs", async () => {
    const png = await drawPng(
      [
        { color: "#102030", kind: "background" },
        { color: "#ff0000", h: 2, kind: "rect", w: 2, x: 1, y: 1 },
        { color: "#00ff00", kind: "ellipse", rx: 2, ry: 2, x: 4, y: 3 },
        {
          color: "#0000ff",
          kind: "polygon",
          points: [0, 0, 7, 0, 7, 5],
        },
      ],
      8,
      6
    );

    expect(png).not.toBeNull();
    const picture = png === null ? new Uint8Array() : png;

    expect(cleanDrawing(picture)).toMatchObject({
      height: 6,
      ok: true,
      width: 8,
    });

    const raw = await scanlines(picture);

    expect(pixelAt(raw, 8, 0, 5)).toStrictEqual([16, 32, 48]);
    expect(pixelAt(raw, 8, 1, 1)).toStrictEqual([255, 0, 0]);
    expect(pixelAt(raw, 8, 4, 3)).toStrictEqual([0, 255, 0]);
    expect(pixelAt(raw, 8, 6, 1)).toStrictEqual([0, 0, 255]);
  });

  it("refuses a canvas of a wrong size or a colour it cannot read", async () => {
    expect(await drawPng([], 0)).toBeNull();
    expect(await drawPng([], 800, 0)).toBeNull();
    expect(await drawPng([], 1601)).toBeNull();
    expect(await drawPng([], 800, 1601)).toBeNull();

    const bad = cutoutOf({ color: "red", kind: "background" });

    if (!bad.ok) {
      throw new TypeError("Expected the piece to be read.");
    }

    expect(await drawPng([bad.value], 2, 2)).toBeNull();
  });
});

describe("making a picture through chat completions", () => {
  it("asks for JSON, then returns the picture and what it cost", async () => {
    const { client, requests } = fakeChat([PICTURE]);
    const maker = createChatMaker(optionsFor(client));
    const id = await maker.begin("做一只贝壳船");

    expect(requests[0]?.messages[0]?.content).toBe(CHAT_MAKER_INSTRUCTIONS);
    expect(requests[0]?.messages[1]?.content).toBe("大肥鱼想做：做一只贝壳船");
    expect(requests[0]?.model).toBe("deepseek-flash");
    expect(requests[0]?.reasoning_effort).toBe("low");
    expect(requests[0]?.response_format).toStrictEqual({ type: "json_object" });
    expect(requests[0]?.stream).toBe(false);

    const checked = over(await maker.check(id));

    expect(checked.made).toStrictEqual({
      shows: "一只贝壳做的小船。",
      title: "贝壳船",
    });
    expect(checked.picture).not.toBeNull();
    expect(checked.why).toBeNull();
    expect(checked.spend).toStrictEqual({
      dollars: 0.00023,
      model: "deepseek-flash",
      usage: { cached: 1000, input: 3000, output: 40, reasoning: 5 },
    });
  });

  it("can collect a picture even when the API reports no usage", async () => {
    const { client } = fakeChat([PICTURE], null);
    const maker = createChatMaker(optionsFor(client));
    const id = await maker.begin("做点东西");
    const checked = over(await maker.check(id));

    expect(checked.spend).toStrictEqual({
      dollars: 0,
      model: "deepseek-flash",
      usage: { cached: 0, input: 0, output: 0, reasoning: 0 },
    });
  });

  it("says when there is no such session, and when nothing could be drawn", async () => {
    const { client } = fakeChat([
      PICTURE,
      "not json",
      JSON.stringify({
        cutouts: [],
        made: false,
        shows: "还没想好。",
        title: "空",
      }),
      JSON.stringify({
        cutouts: [{ color: "red", kind: "background" }],
        made: true,
        shows: "一只贝壳做的小船。",
        title: "贝壳船",
      }),
    ]);

    const maker = createChatMaker(optionsFor(client));
    const id = await maker.begin("做一只贝壳船");

    expect(over(await maker.check(id)).made).not.toBeNull();

    const missing = over(await maker.check(id));
    expect(missing.made).toBeNull();
    expect(missing.picture).toBeNull();
    expect(missing.why).toBe("There is no making session by that name.");

    const broken = await maker.begin("做点别的");
    expect(over(await maker.check(broken)).why).toBe(
      "The answer was not a JSON object."
    );

    const unmade = await maker.begin("不做啦");
    expect(over(await maker.check(unmade)).why).toBe("Nothing was made.");

    const undrawn = await maker.begin("画不出来");
    expect(over(await maker.check(undrawn)).why).toBe(
      "The pieces could not be drawn."
    );
  });

  it("gives back what a stopped session cost, once", async () => {
    const { client } = fakeChat([PICTURE]);
    const maker = createChatMaker(optionsFor(client));
    const id = await maker.begin("做一只贝壳船");

    const first = await maker.stop(id);
    const second = await maker.stop(id);

    expect(first.usage.input).toBe(3000);
    expect(second.usage.input).toBe(0);
  });
});
