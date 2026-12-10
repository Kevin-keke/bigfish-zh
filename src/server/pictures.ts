import { PICTURE_MAX_BYTES, PICTURE_MAX_SIDE } from "../world/gifts.ts";
import { MADE_MAX_BYTES, MADE_MAX_SIDE } from "../world/made.ts";

/**
 * Pictures, made safe to keep. A picture from a visitor has to be a JPEG, and
 * a picture of something Bigfish made has to be a PNG. Each one is read from
 * end to end, and everything in it that is not needed to show the picture is
 * left out: where and when it was taken or made, and with what, comments, any
 * small copy of the picture tucked inside it, and anything tacked on after
 * the picture ends.
 */

export type Cleaned =
  | { ok: true; bytes: Uint8Array; width: number; height: number }
  | { ok: false; why: string };

const MARKER = 0xff;
const START_OF_IMAGE = 0xd8;
const END_OF_IMAGE = 0xd9;
const START_OF_SCAN = 0xda;

/**
 * The marker that says how the colours are stored. Without it some pictures
 * change colour. It is always this long, and is only kept if it is.
 */
const APP14 = 0xee;
const APP14_LENGTH = 14;
const APP_FIRST = 0xe0;
const APP_LAST = 0xef;
const COMMENT = 0xfe;
const RESTART_FIRST = 0xd0;
const RESTART_LAST = 0xd7;
const STUFFING = 0x00;
const TEMPORARY = 0x01;

/** Frame headers, which carry the size. Three in the same range are not. */
const FRAME_FIRST = 0xc0;
const FRAME_LAST = 0xcf;
const NOT_FRAMES = new Set([0xc4, 0xc8, 0xcc]);
const BYTE = 256;

/**
 * The shortest a frame header can be: its own length, how finely the picture
 * is sampled, its height, its width, and one colour.
 */
const FRAME_MIN_LENGTH = 11;

const bad = (why: string): Cleaned => ({ ok: false, why });

/**
 * Whether a segment is left out. Every segment an application adds is, but
 * for the one that says how the colours are stored.
 */
const isDropped = (marker: number, length: number): boolean =>
  marker === COMMENT ||
  (marker >= APP_FIRST &&
    marker <= APP_LAST &&
    !(marker === APP14 && length === APP14_LENGTH));

/**
 * What every picture that is kept begins with: the mark of a plain JPEG
 * (JFIF 1.1), with nothing said about its density and no small copy inside.
 */
const HEADER = Uint8Array.of(
  0xff,
  0xd8,
  0xff,
  0xe0,
  0x00,
  0x10,
  0x4a,
  0x46,
  0x49,
  0x46,
  0x00,
  0x01,
  0x01,
  0x00,
  0x00,
  0x01,
  0x00,
  0x01,
  0x00,
  0x00
);

const isFrame = (marker: number): boolean =>
  marker >= FRAME_FIRST && marker <= FRAME_LAST && !NOT_FRAMES.has(marker);

/**
 * Whether a marker is one that no segment begins with: a fill byte, which a
 * JPEG may have any number of before a marker, or a mark that stands alone
 * with no length after it. What draws a picture passes over these, so
 * taking one for a segment here would be reading the bytes after it as a
 * length, and keeping what followed without having looked at it.
 */
const isBare = (marker: number): boolean =>
  marker === MARKER ||
  marker === STUFFING ||
  marker === TEMPORARY ||
  (marker >= RESTART_FIRST && marker <= START_OF_IMAGE);

/** Where the compressed picture data that starts at `from` ends. */
const endOfScan = (bytes: Uint8Array, from: number): number => {
  let at = from;

  while (at + 1 < bytes.length) {
    const next = bytes[at + 1] ?? 0;

    const inData =
      bytes[at] !== MARKER ||
      next === STUFFING ||
      next === MARKER ||
      (next >= RESTART_FIRST && next <= RESTART_LAST);

    if (!inData) {
      return at;
    }

    at += 1;
  }

  return bytes.length;
};

interface Walk {
  kept: Uint8Array[];
  width: number;
  height: number;
  /** Whether the frame header, which says how big the picture is, was met. */
  framed: boolean;
  ended: boolean;
}

/** A reading of a picture's bytes comes to what was found, or to what is wrong. */
const isFault = (found: Walk | Parts | string): found is string =>
  typeof found === "string";

/** Reads the segments of a JPEG in order, keeping only what is needed. */
const walk = (bytes: Uint8Array): Walk | string => {
  const found: Walk = {
    ended: false,
    framed: false,
    height: 0,
    kept: [],
    width: 0,
  };

  let at = 2;

  while (at + 1 < bytes.length) {
    if (bytes[at] !== MARKER) {
      return "It is not put together like a JPEG.";
    }

    const marker = bytes[at + 1] ?? 0;

    if (marker === END_OF_IMAGE) {
      found.ended = true;

      return found;
    }

    if (isBare(marker)) {
      return "It is not put together like a JPEG.";
    }

    const length = (bytes[at + 2] ?? 0) * BYTE + (bytes[at + 3] ?? 0);
    const end = at + 2 + length;

    if (length < 2 || end > bytes.length) {
      return "It stops part of the way through.";
    }

    if (isFrame(marker)) {
      // A picture says how big it is once. With two headers, what reads it
      // here and what draws it could each go by a different one, and with
      // one too short to hold a size, the size read would be something else.
      if (found.framed || length < FRAME_MIN_LENGTH) {
        return "It is not put together like a JPEG.";
      }

      found.framed = true;
      found.height = (bytes[at + 5] ?? 0) * BYTE + (bytes[at + 6] ?? 0);
      found.width = (bytes[at + 7] ?? 0) * BYTE + (bytes[at + 8] ?? 0);
    }

    const scanEnd = marker === START_OF_SCAN ? endOfScan(bytes, end) : end;

    if (!isDropped(marker, length)) {
      found.kept.push(bytes.subarray(at, scanEnd));
    }

    at = scanEnd;
  }

  return found;
};

const join = (parts: readonly Uint8Array[]): Uint8Array => {
  let size = 0;

  for (const part of parts) {
    size += part.length;
  }

  const whole = new Uint8Array(size);
  let at = 0;

  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }

  return whole;
};

/**
 * Checks that the bytes are a JPEG of a sensible size and returns it with
 * everything but the picture itself taken out.
 */
export const cleanPicture = (bytes: Uint8Array): Cleaned => {
  if (bytes.length > PICTURE_MAX_BYTES) {
    return bad("It is too big.");
  }

  if (bytes[0] !== MARKER || bytes[1] !== START_OF_IMAGE) {
    return bad("It is not a JPEG.");
  }

  const found = walk(bytes);

  if (isFault(found)) {
    return bad(found);
  }

  if (!found.ended || found.width === 0 || found.height === 0) {
    return bad("It stops part of the way through.");
  }

  if (found.width > PICTURE_MAX_SIDE || found.height > PICTURE_MAX_SIDE) {
    return bad("It is too large across.");
  }

  return {
    bytes: join([HEADER, ...found.kept, Uint8Array.of(MARKER, END_OF_IMAGE)]),
    height: found.height,
    ok: true,
    width: found.width,
  };
};

/** What every PNG begins with. */
const PNG_START: readonly number[] = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
];

/** A PNG's parts each begin with a length and a name, and end with a check. */
const PART_HEAD = 8;
const PART_CHECK = 4;

/** The first part, which says how big the picture is, is always this long. */
const HEADER_PART = "IHDR";
const HEADER_LENGTH = 13;
const DATA_PART = "IDAT";
const END_PART = "IEND";

/**
 * The parts a picture cannot be shown without: its size, its colours, its
 * see-through colours and the picture itself. Every other part is left out.
 */
const NEEDED_PARTS = new Set([HEADER_PART, "PLTE", "tRNS", DATA_PART]);

/** A number kept in four bytes, biggest first. */
const fourBytes = (bytes: Uint8Array, at: number): number =>
  (((bytes[at] ?? 0) * BYTE + (bytes[at + 1] ?? 0)) * BYTE +
    (bytes[at + 2] ?? 0)) *
    BYTE +
  (bytes[at + 3] ?? 0);

const nameAt = (bytes: Uint8Array, at: number): string =>
  String.fromCodePoint(...bytes.subarray(at, at + 4));

interface Parts {
  kept: Uint8Array[];
  width: number;
  height: number;
  drawn: boolean;
  ended: boolean;
}

/** Reads the parts of a PNG in order, keeping only what is needed. */
const readParts = (bytes: Uint8Array): Parts | string => {
  const found: Parts = {
    drawn: false,
    ended: false,
    height: 0,
    kept: [],
    width: 0,
  };

  let at = PNG_START.length;

  while (at + PART_HEAD <= bytes.length && !found.ended) {
    const length = fourBytes(bytes, at);
    const name = nameAt(bytes, at + 4);
    const end = at + PART_HEAD + length + PART_CHECK;

    if (end > bytes.length) {
      return "It stops part of the way through.";
    }

    const first = at === PNG_START.length;

    if (first !== (name === HEADER_PART)) {
      return "It is not put together like a PNG.";
    }

    if (name === HEADER_PART) {
      if (length !== HEADER_LENGTH) {
        return "It is not put together like a PNG.";
      }

      found.width = fourBytes(bytes, at + PART_HEAD);
      found.height = fourBytes(bytes, at + PART_HEAD + 4);
    }

    found.drawn ||= name === DATA_PART;
    found.ended = name === END_PART;

    if (NEEDED_PARTS.has(name) || found.ended) {
      found.kept.push(bytes.subarray(at, end));
    }

    at = end;
  }

  return found;
};

/**
 * Checks that the bytes are a PNG of a sensible size and returns it with
 * everything but the picture itself taken out.
 */
export const cleanDrawing = (bytes: Uint8Array): Cleaned => {
  if (bytes.length > MADE_MAX_BYTES) {
    return bad("It is too big.");
  }

  if (PNG_START.some((byte, index) => bytes[index] !== byte)) {
    return bad("It is not a PNG.");
  }

  const found = readParts(bytes);

  if (isFault(found)) {
    return bad(found);
  }

  if (!found.ended || !found.drawn || found.width === 0 || found.height === 0) {
    return bad("It stops part of the way through.");
  }

  if (found.width > MADE_MAX_SIDE || found.height > MADE_MAX_SIDE) {
    return bad("It is too large across.");
  }

  return {
    bytes: join([Uint8Array.from(PNG_START), ...found.kept]),
    height: found.height,
    ok: true,
    width: found.width,
  };
};
