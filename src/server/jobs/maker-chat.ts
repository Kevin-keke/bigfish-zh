/* eslint-disable no-bitwise -- PNG colour packing and CRC-32 checksums are bit operations. */

import { MADE_MAX_SIDE } from "../../world/made.ts";
import type { Json, JsonObject, Schema } from "../json.ts";
import { isList, isNumber, isObject, isText, readRecord } from "../json.ts";
import { jsonInstruction } from "../mind/chat-client.ts";
import { usageFrom } from "../mind/chat-mind.ts";
import { costOf } from "../mind/cost.ts";
import type { Usage } from "../mind/cost.ts";
import type { Spend } from "../mind/mind.ts";
import type { Checked, Made, Maker, MakerOptions } from "./maker.ts";
import { parseMade, tidyWhat } from "./maker.ts";

/**
 * DeepSeek has no hosted computer in which to run Python and save a picture.
 * Instead, it describes a paper cut-out as a few flat pieces, and this module
 * draws those pieces into a PNG itself. The rest of the making flow -- the
 * words, the checks, the bucket and what Bigfish is told -- stays the same.
 */

/** The canvas every made picture is drawn on. */
export const WIDTH = 800;
export const HEIGHT = 600;

/** The bytes every PNG begins with. */
const SIGNATURE = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** The shape of the answer the maker is asked for. */
export const CHAT_MAKER_SCHEMA: Schema = {
  additionalProperties: false,
  properties: {
    made: { type: "boolean" },
    shows: { type: "string" },
    title: { type: "string" },
    cutouts: {
      items: {
        anyOf: [
          {
            properties: {
              color: { type: "string" },
              kind: { enum: ["background"], type: "string" },
            },
            required: ["color", "kind"],
            type: "object",
          },
          {
            properties: {
              color: { type: "string" },
              h: { type: "number" },
              kind: { enum: ["rect"], type: "string" },
              w: { type: "number" },
              x: { type: "number" },
              y: { type: "number" },
            },
            required: ["color", "h", "kind", "w", "x", "y"],
            type: "object",
          },
          {
            properties: {
              color: { type: "string" },
              kind: { enum: ["ellipse"], type: "string" },
              rx: { type: "number" },
              ry: { type: "number" },
              x: { type: "number" },
              y: { type: "number" },
            },
            required: ["color", "kind", "rx", "ry", "x", "y"],
            type: "object",
          },
          {
            properties: {
              color: { type: "string" },
              kind: { enum: ["polygon"], type: "string" },
              points: {
                items: { type: "number" },
                type: "array",
              },
            },
            required: ["color", "kind", "points"],
            type: "object",
          },
        ],
      },
      type: "array",
    },
  },
  required: ["cutouts", "made", "shows", "title"],
  type: "object",
};

export const CHAT_MAKER_INSTRUCTIONS = [
  "你是大肥鱼的手。大肥鱼住在小岛上，在棚屋里用旧锡罐、贝壳、浮木、绳子、树叶和瓶盖做东西。她说出一件想做的东西，你把它画成一张成品图。",
  `用剪纸的样子画：扁平、明亮、大块的简单图案，柔和的素色底，东西本身放在画面正中，占得很大。画面里不要写字、字母或数字。不要画残忍、吓人或不宜给小孩看的东西；如果她说的是这类东西，就画一个温和的近似物。`,
  `把画面写成 ${WIDTH} 宽 ${HEIGHT} 高的坐标：左上角是 (0, 0)，右下角是 (${WIDTH}, ${HEIGHT})。先给一块 background 铺满底色，再按从后往前的顺序放图案。只用 rect、ellipse 和 polygon 三种，颜色写成 #rrggbb。总数不得超过 40 块，坐标不得超出画面。`,
  "然后回答四件事。made：画成了就是 true，否则 false。title：给东西起个几个字的名字。shows：一句话说明画的是什么。cutouts：按上面的格式给出所有图案。",
  jsonInstruction(CHAT_MAKER_SCHEMA),
].join("\n\n");

/** One flat piece in a made picture. */
export type Cutout =
  | { color: string; kind: "background" }
  | { color: string; h: number; kind: "rect"; w: number; x: number; y: number }
  | {
      color: string;
      kind: "ellipse";
      rx: number;
      ry: number;
      x: number;
      y: number;
    }
  | { color: string; kind: "polygon"; points: number[] };

/** A reading of a piece, or why it could not be read. */
type ReadCutout = { ok: true; value: Cutout } | { ok: false; reason: string };

/** Reads one field as a number inside the picture. */
const numberIn = (
  fields: JsonObject,
  name: string,
  limit: number
): number | null => {
  const value = fields[name];

  if (!isNumber(value) || !Number.isFinite(value)) {
    return null;
  }

  return Math.min(Math.max(value, 0), limit);
};

/** Reads a #rrggbb colour. */
export const colourOf = (
  value: Json | undefined
): [number, number, number] | null => {
  if (!isText(value) || !/^#[\da-fA-F]{6}$/u.test(value)) {
    return null;
  }

  const bits = Number.parseInt(value.slice(1), 16);

  return [(bits >> 16) & 255, (bits >> 8) & 255, bits & 255];
};

/** Reads a rectangle out of what the model answered. */
const rectOf = (value: JsonObject, color: string): ReadCutout => {
  const x = numberIn(value, "x", WIDTH);
  const y = numberIn(value, "y", HEIGHT);
  const w = numberIn(value, "w", WIDTH);
  const h = numberIn(value, "h", HEIGHT);

  if (x === null || y === null || w === null || h === null) {
    return { ok: false, reason: "A rectangle had no place or size." };
  }

  return { ok: true, value: { color, h, kind: "rect", w, x, y } };
};

/** Reads an ellipse out of what the model answered. */
const ellipseOf = (value: JsonObject, color: string): ReadCutout => {
  const x = numberIn(value, "x", WIDTH);
  const y = numberIn(value, "y", HEIGHT);
  const rx = numberIn(value, "rx", WIDTH);
  const ry = numberIn(value, "ry", HEIGHT);

  if (x === null || y === null || rx === null || ry === null) {
    return { ok: false, reason: "An ellipse had no centre or radii." };
  }

  return { ok: true, value: { color, kind: "ellipse", rx, ry, x, y } };
};

/** Reads a polygon out of what the model answered. */
const polygonOf = (value: JsonObject, color: string): ReadCutout => {
  if (!isList(value.points) || value.points.length < 6) {
    return { ok: false, reason: "A polygon had no points." };
  }

  const points: number[] = [];

  for (const point of value.points) {
    if (!isNumber(point) || !Number.isFinite(point)) {
      return {
        ok: false,
        reason: "A polygon had a point that was not a number.",
      };
    }

    points.push(point);
  }

  return { ok: true, value: { color, kind: "polygon", points } };
};

/** Reads one piece out of what the model answered. */
export const cutoutOf = (value: Json | undefined): ReadCutout => {
  if (!isObject(value) || !isText(value.kind) || !isText(value.color)) {
    return { ok: false, reason: "A piece was not an object with a kind." };
  }

  const { color, kind } = value;

  if (kind === "background") {
    return { ok: true, value: { color, kind } };
  }

  if (kind === "rect") {
    return rectOf(value, color);
  }

  if (kind === "ellipse") {
    return ellipseOf(value, color);
  }

  if (kind === "polygon") {
    return polygonOf(value, color);
  }

  return { ok: false, reason: "A piece was of an unknown kind." };
};

/** Whether a point lies in a polygon, by crossing its edges. */
const inside = (points: readonly number[], x: number, y: number): boolean => {
  let hit = false;

  for (let index = 0; index < points.length; index += 2) {
    const next = (index + 2) % points.length;
    const x1 = points[index] ?? 0;
    const y1 = points[index + 1] ?? 0;
    const x2 = points[next] ?? 0;
    const y2 = points[next + 1] ?? 0;

    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) {
      hit = !hit;
    }
  }

  return hit;
};

/** Whether one piece covers one pixel. */
const coveredAt = (cutout: Cutout, x: number, y: number): boolean => {
  if (cutout.kind === "background") {
    return true;
  }

  if (cutout.kind === "rect") {
    return (
      x >= cutout.x &&
      x < cutout.x + cutout.w &&
      y >= cutout.y &&
      y < cutout.y + cutout.h
    );
  }

  if (cutout.kind === "ellipse") {
    const dx = (x - cutout.x) / (cutout.rx || 1);
    const dy = (y - cutout.y) / (cutout.ry || 1);

    return dx * dx + dy * dy <= 1;
  }

  return inside(cutout.points, x, y);
};

const CRC_TABLE = (() => {
  const table: number[] = [];

  for (let index = 0; index < 256; index += 1) {
    let value = index;

    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
    }

    table.push(value >>> 0);
  }

  return table;
})();

/** The checksum a PNG chunk carries. */
export const crc32 = (bytes: Uint8Array): number => {
  let value = 0xff_ff_ff_ff;

  for (const byte of bytes) {
    const at = (value ^ byte) & 255;
    value = (value >>> 8) ^ (CRC_TABLE[at] ?? 0);
  }

  return (value ^ 0xff_ff_ff_ff) >>> 0;
};

/** One PNG chunk: its length, its name, its bytes and a checksum. */
const chunk = (name: string, data: Uint8Array): Uint8Array => {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);

  view.setUint32(0, data.length);

  // oxlint-disable-next-line no-magic-numbers -- these are the four letters of a PNG chunk's name.
  for (let index = 0; index < 4; index += 1) {
    out[4 + index] = name.codePointAt(index) ?? 0;
  }

  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));

  return out;
};

/** Deflates raw scanlines the way a PNG's IDAT chunk expects. */
const deflate = async (raw: Uint8Array): Promise<Uint8Array> => {
  const stream = new CompressionStream("deflate");
  const writer = stream.writable.getWriter();

  void writer.write(new Uint8Array(raw));
  void writer.close();

  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
};

/** The header of a plain 8-bit RGB PNG. */
const header = (width: number, height: number): Uint8Array => {
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);

  view.setUint32(0, width);
  view.setUint32(4, height);
  data[8] = 8;
  data[9] = 2;

  return chunk("IHDR", data);
};

/** Paints the pieces into RGB pixels, or null if a colour cannot be read. */
const pixelsFor = (
  cutouts: readonly Cutout[],
  width: number,
  height: number
): Uint8Array | null => {
  const pixels = new Uint8Array(width * height * 3);

  for (const cutout of cutouts) {
    const colour = colourOf(cutout.color);

    if (colour === null) {
      return null;
    }

    const [red, green, blue] = colour;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!coveredAt(cutout, x, y)) {
          continue;
        }

        const at = (y * width + x) * 3;
        pixels[at] = red;
        pixels[at + 1] = green;
        pixels[at + 2] = blue;
      }
    }
  }

  return pixels;
};

/** Draws pieces into a PNG, or returns null if they cannot be drawn. */
export const drawPng = async (
  cutouts: readonly Cutout[],
  width: number = WIDTH,
  height: number = HEIGHT
): Promise<Uint8Array | null> => {
  if (
    width <= 0 ||
    height <= 0 ||
    width > MADE_MAX_SIDE ||
    height > MADE_MAX_SIDE
  ) {
    return null;
  }

  const pixels = pixelsFor(cutouts, width, height);

  if (pixels === null) {
    return null;
  }

  const raw = new Uint8Array((width * 3 + 1) * height);

  for (let y = 0; y < height; y += 1) {
    const from = y * width * 3;
    const to = y * (width * 3 + 1);

    raw[to] = 0;
    raw.set(pixels.subarray(from, from + width * 3), to + 1);
  }

  const image = await deflate(raw);

  const parts = [
    SIGNATURE,
    header(width, height),
    chunk("IDAT", image),
    chunk("IEND", new Uint8Array()),
  ];

  const size = parts.reduce((total, part) => total + part.length, 0);
  const png = new Uint8Array(size);
  let offset = 0;

  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }

  return png;
};

/** What a maker call left behind, until it is collected. */
interface Pending {
  answer: string;
  spend: Spend;
}

/** Reads the pieces out of the maker's answer. */
export const cutoutsIn = (text: string): Cutout[] => {
  const fields = readRecord(text);
  const listed = fields?.cutouts;

  if (!isList(listed)) {
    return [];
  }

  const cutouts: Cutout[] = [];

  for (const item of listed) {
    const read = cutoutOf(item);

    if (!read.ok) {
      return [];
    }

    cutouts.push(read.value);
  }

  return cutouts;
};

/** One finished call to the maker, whether or not it made anything. */
const finished = (
  made: Made | null,
  picture: Uint8Array | null,
  why: string | null,
  spend: Spend
): Checked => ({ made, picture, spend, state: "over", why });

/** Makes things with a chat model that describes flat pieces. */
export const createChatMaker = (options: MakerOptions): Maker => {
  const { client, model } = options;
  const pending = new Map<string, Pending>();
  let numbered = 0;

  const spendOf = (usage: ReturnType<typeof usageFrom>): Spend => {
    const used: Usage = usage ?? {
      cached: 0,
      input: 0,
      output: 0,
      reasoning: 0,
    };

    return { dollars: costOf(used, options.price), model, usage: used };
  };

  return {
    begin: async (what, signal) => {
      const response = await client.chat.completions.create(
        {
          messages: [
            { content: CHAT_MAKER_INSTRUCTIONS, role: "system" },
            {
              content: `大肥鱼想做：${tidyWhat(what)}`,
              role: "user",
            },
          ],
          model,
          reasoning_effort: "low",
          response_format: { type: "json_object" },
          stream: false,
        },
        { signal }
      );

      numbered += 1;
      const id = `chat_make_${numbered}`;
      const answer = response.choices[0]?.message?.content ?? "";

      pending.set(id, { answer, spend: spendOf(usageFrom(response.usage)) });

      return id;
    },

    check: async (sessionId) => {
      const kept = pending.get(sessionId);

      if (kept === undefined) {
        return finished(
          null,
          null,
          "There is no making session by that name.",
          spendOf(null)
        );
      }

      pending.delete(sessionId);
      const parsed = parseMade(kept.answer);
      const made = parsed.ok ? parsed.value : null;
      const cutouts = cutoutsIn(kept.answer);
      const picture = made === null ? null : await drawPng(cutouts);

      let why: string | null = null;

      if (!parsed.ok) {
        why = parsed.reason;
      } else if (made === null) {
        why = "Nothing was made.";
      } else if (picture === null) {
        why = "The pieces could not be drawn.";
      }

      return finished(made, picture, why, kept.spend);
    },

    stop: (sessionId) => {
      const kept = pending.get(sessionId);

      pending.delete(sessionId);

      return Promise.resolve(kept?.spend ?? spendOf(null));
    },
  };
};
