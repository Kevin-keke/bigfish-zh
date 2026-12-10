import { describe, expect, it } from "bun:test";

import { cleanDrawing, cleanPicture } from "../../src/server/pictures.ts";
import { PICTURE_MAX_BYTES, PICTURE_MAX_SIDE } from "../../src/world/gifts.ts";
import { MADE_MAX_BYTES, MADE_MAX_SIDE } from "../../src/world/made.ts";
import { tinyJpeg } from "./fixtures/tiny-jpeg.ts";
import { tinyPng } from "./fixtures/tiny-png.ts";

const text = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCodePoint(byte)).join("");

/** The markers of each segment, in order, up to the picture data. */
const markers = (bytes: Uint8Array): number[] => {
  const found: number[] = [];
  let at = 2;

  while (at + 3 < bytes.length) {
    const marker = bytes[at + 1] ?? 0;
    found.push(marker);

    if (marker === 0xda) {
      break;
    }

    at += 2 + (bytes[at + 2] ?? 0) * 256 + (bytes[at + 3] ?? 0);
  }

  return found;
};

/** The picture with the size in its header changed. */
const resized = (width: number, height: number): Uint8Array => {
  const bytes = tinyJpeg();
  const frame = text(bytes).indexOf("ÿÀ");
  bytes.set(
    [
      Math.floor(height / 256),
      height % 256,
      Math.floor(width / 256),
      width % 256,
    ],
    frame + 5
  );

  return bytes;
};

/** Where the picture's frame header starts, and where the next part does. */
const frameOf = (bytes: Uint8Array) => {
  const from = text(bytes).indexOf("ÿÀ");
  const length = (bytes[from + 2] ?? 0) * 256 + (bytes[from + 3] ?? 0);

  return { from, to: from + 2 + length };
};

/** The picture with something more put in at one place. */
const withMore = (at: number, more: Uint8Array): Uint8Array => {
  const bytes = tinyJpeg();

  return Uint8Array.of(
    ...bytes.subarray(0, at),
    ...more,
    ...bytes.subarray(at)
  );
};

describe("a picture from a visitor", () => {
  it("is read for its size", () => {
    expect(cleanPicture(tinyJpeg())).toMatchObject({
      height: 12,
      ok: true,
      width: 16,
    });
  });

  it("loses the camera's notes and keeps the picture", () => {
    const before = tinyJpeg();
    const cleaned = cleanPicture(before);
    const after = cleaned.ok ? cleaned.bytes : new Uint8Array();

    expect(text(before)).toContain("Exif");
    expect(text(after)).not.toContain("Exif");
    expect(text(after)).not.toContain("Photoshop");
    expect(markers(before)).toContain(0xe1);
    // What is left starts with the plain header, then the picture's own parts.
    expect(markers(after)).toStrictEqual(
      markers(before).filter((marker) => marker !== 0xe1 && marker !== 0xed)
    );
  });

  it("loses a small copy of itself, and anything dressed up as colour notes", () => {
    const original = tinyJpeg();

    // A second header with room for a thumbnail, and an oversized colour note.
    const thumbnail = Uint8Array.of(
      0xff,
      0xe0,
      0,
      8,
      0x4a,
      0x46,
      0x58,
      0x58,
      0,
      0x10
    );

    const stuffed = Uint8Array.of(0xff, 0xee, 0, 6, 0x53, 0x50, 0x59, 0x21);

    const adobe = Uint8Array.of(
      0xff,
      0xee,
      0,
      14,
      0x41,
      0x64,
      0x6f,
      0x62,
      0x65,
      0,
      100,
      0,
      0,
      0,
      0,
      1
    );

    const padded = new Uint8Array([
      ...original.subarray(0, 2),
      ...thumbnail,
      ...stuffed,
      ...adobe,
      ...original.subarray(2),
    ]);

    const cleaned = cleanPicture(padded);
    const after = cleaned.ok ? cleaned.bytes : new Uint8Array();

    expect(text(after)).not.toContain("JFXX");
    expect(text(after)).not.toContain("SPY!");
    expect(text(after)).toContain("Adobe");
    expect(markers(after).slice(0, 2)).toStrictEqual([0xe0, 0xee]);
  });

  it("comes out the same when it is cleaned twice", () => {
    const once = cleanPicture(tinyJpeg());
    const twice = cleanPicture(once.ok ? once.bytes : new Uint8Array());

    expect(twice).toStrictEqual(once);
  });

  it("loses anything added after the picture ends", () => {
    const original = tinyJpeg();
    const padded = new Uint8Array(original.length + 6);
    padded.set(original);
    padded.set([80, 75, 3, 4, 9, 9], original.length);

    expect(cleanPicture(padded)).toStrictEqual(cleanPicture(original));
  });

  it("is turned away if it is not a whole JPEG", () => {
    const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10);
    const cut = tinyJpeg().subarray(0, 400);

    expect(cleanPicture(png)).toStrictEqual({
      ok: false,
      why: "It is not a JPEG.",
    });
    expect(cleanPicture(cut).ok).toBeFalsy();
    expect(cleanPicture(new Uint8Array()).ok).toBeFalsy();
  });

  it("is turned away if it ends before the picture does", () => {
    // The same picture without the two bytes that say it is over.
    const unended = tinyJpeg().subarray(0, -2);

    expect(cleanPicture(unended)).toStrictEqual({
      ok: false,
      why: "It stops part of the way through.",
    });
  });

  it("is turned away if what follows its start is not a part of a JPEG", () => {
    const muddled = Uint8Array.of(0xff, 0xd8, 0x00, 0x10, 0x4a, 0x46);

    expect(cleanPicture(muddled)).toStrictEqual({
      ok: false,
      why: "It is not put together like a JPEG.",
    });
  });

  it("is turned away if a fill byte stands where one of its parts begins", () => {
    const { from } = frameOf(tinyJpeg());
    const notes = text(tinyJpeg()).indexOf("ÿá");
    const fill = Uint8Array.of(0xff);

    // What draws a picture passes over a fill byte. Read as a part of the
    // picture, it would hide the part behind it: its size, or its notes.
    for (const filled of [withMore(from, fill), withMore(notes, fill)]) {
      expect(cleanPicture(filled)).toStrictEqual({
        ok: false,
        why: "It is not put together like a JPEG.",
      });
    }
  });

  it("is turned away if a mark that stands alone is where a part begins", () => {
    const { from } = frameOf(tinyJpeg());

    for (const mark of [0x00, 0x01, 0xd0, 0xd7, 0xd8]) {
      const marked = withMore(from, Uint8Array.of(0xff, mark));

      expect(cleanPicture(marked)).toStrictEqual({
        ok: false,
        why: "It is not put together like a JPEG.",
      });
    }
  });

  it("is turned away if it says how big it is twice, whichever is the small one", () => {
    const { from, to } = frameOf(tinyJpeg());
    const huge = resized(60_000, 60_000).subarray(from, to);
    const small = tinyJpeg().subarray(from, to);

    for (const twice of [withMore(from, huge), withMore(to, huge)]) {
      expect(cleanPicture(twice)).toStrictEqual({
        ok: false,
        why: "It is not put together like a JPEG.",
      });
    }

    expect(cleanPicture(withMore(to, small)).ok).toBeFalsy();
  });

  it("is turned away if what says how big it is has no room to", () => {
    const { from } = frameOf(tinyJpeg());
    // A frame header of nothing but its own length, ahead of the real one.
    const empty = Uint8Array.of(0xff, 0xc1, 0x00, 0x02);

    expect(cleanPicture(withMore(from, empty))).toStrictEqual({
      ok: false,
      why: "It is not put together like a JPEG.",
    });
  });

  it("is turned away if it is too big", () => {
    const heavy = new Uint8Array(PICTURE_MAX_BYTES + 1);
    heavy.set(tinyJpeg());

    expect(cleanPicture(heavy)).toStrictEqual({
      ok: false,
      why: "It is too big.",
    });
    expect(cleanPicture(resized(PICTURE_MAX_SIDE + 1, 10))).toStrictEqual({
      ok: false,
      why: "It is too large across.",
    });
    expect(cleanPicture(resized(PICTURE_MAX_SIDE, 10)).ok).toBeTruthy();
  });
});

/** The names of a PNG's parts, in order. */
const parts = (bytes: Uint8Array): string[] => {
  const found: string[] = [];
  let at = 8;

  while (at + 8 <= bytes.length) {
    const length =
      (((bytes[at] ?? 0) * 256 + (bytes[at + 1] ?? 0)) * 256 +
        (bytes[at + 2] ?? 0)) *
        256 +
      (bytes[at + 3] ?? 0);

    found.push(text(bytes.subarray(at + 4, at + 8)));
    at += 12 + length;
  }

  return found;
};

/** The drawing with the size in its header changed. */
const redrawn = (width: number, height: number): Uint8Array => {
  const bytes = tinyPng();
  bytes.set([Math.floor(width / 256), width % 256], 18);
  bytes.set([Math.floor(height / 256), height % 256], 22);

  return bytes;
};

describe("a picture of something Bigfish made", () => {
  it("is read for its size", () => {
    expect(cleanDrawing(tinyPng())).toMatchObject({
      height: 12,
      ok: true,
      width: 16,
    });
  });

  it("loses the notes of what drew it and when, and keeps the picture", () => {
    const before = tinyPng();
    const cleaned = cleanDrawing(before);
    const after = cleaned.ok ? cleaned.bytes : new Uint8Array();

    expect(parts(before)).toStrictEqual([
      "IHDR",
      "tEXt",
      "tIME",
      "IDAT",
      "IEND",
    ]);
    expect(text(before)).toContain("Paintbox");
    expect(parts(after)).toStrictEqual(["IHDR", "IDAT", "IEND"]);
    expect(text(after)).not.toContain("Paintbox");
  });

  it("loses anything tacked on after the picture ends", () => {
    const padded = new Uint8Array([...tinyPng(), 0x50, 0x4b, 0x03, 0x04, 0x99]);
    const cleaned = cleanDrawing(padded);
    const again = cleanDrawing(cleaned.ok ? cleaned.bytes : new Uint8Array());

    expect(cleaned.ok && cleaned.bytes.length).toBeLessThan(tinyPng().length);
    expect(again.ok && again.bytes).toStrictEqual(cleaned.ok && cleaned.bytes);
  });

  it("is turned down if it is not a PNG, or stops short", () => {
    const whole = tinyPng();

    expect(cleanDrawing(tinyJpeg())).toStrictEqual({
      ok: false,
      why: "It is not a PNG.",
    });
    expect(cleanDrawing(new Uint8Array())).toMatchObject({ ok: false });
    expect(cleanDrawing(whole.subarray(0, -6))).toStrictEqual({
      ok: false,
      why: "It stops part of the way through.",
    });
    expect(cleanDrawing(whole.subarray(0, 33))).toMatchObject({ ok: false });
  });

  it("is turned down if it stops in the middle of one of its parts", () => {
    // The whole of the first part, and the start of the note after it.
    const cut = tinyPng().subarray(0, 33 + 12);

    expect(cleanDrawing(cut)).toStrictEqual({
      ok: false,
      why: "It stops part of the way through.",
    });
  });

  it("is turned down if the part that gives its size is the wrong length", () => {
    const short = tinyPng();
    // The first part says how long it is in the four bytes before its name.
    short.set([0, 0, 0, 12], 8);

    expect(cleanDrawing(short)).toStrictEqual({
      ok: false,
      why: "It is not put together like a PNG.",
    });
  });

  it("is turned down if it does not begin with its size", () => {
    const whole = tinyPng();
    // The same picture with its first two parts the other way round.
    const header = whole.subarray(8, 33);
    const note = whole.subarray(33, 33 + 12 + 25);

    const shuffled = new Uint8Array([
      ...whole.subarray(0, 8),
      ...note,
      ...header,
      ...whole.subarray(33 + 12 + 25),
    ]);

    expect(cleanDrawing(shuffled)).toStrictEqual({
      ok: false,
      why: "It is not put together like a PNG.",
    });
  });

  it("is turned down if it is too big or too large across", () => {
    expect(cleanDrawing(new Uint8Array(MADE_MAX_BYTES + 1))).toStrictEqual({
      ok: false,
      why: "It is too big.",
    });
    expect(cleanDrawing(redrawn(MADE_MAX_SIDE + 1, 12))).toStrictEqual({
      ok: false,
      why: "It is too large across.",
    });
    expect(cleanDrawing(redrawn(16, MADE_MAX_SIDE))).toMatchObject({
      ok: true,
    });
  });
});
