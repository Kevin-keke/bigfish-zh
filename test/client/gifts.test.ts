import { describe, expect, it } from "bun:test";

import { fitWithin } from "../../src/client/gifts/shrink.ts";
import {
  REFUSALS,
  describeKept,
  describeLeft,
  describeOwn,
  describeWaiting,
  nameOfKind,
} from "../../src/client/gifts/words.ts";
import {
  describeGifts,
  describeLetterbox,
  describeMarks,
} from "../../src/client/scene/gifts.ts";
import type { GiftOnMap } from "../../src/world/gifts.ts";
import type { OwnGift } from "../../src/world/pages.ts";

const own = (fields: Partial<OwnGift>): OwnGift => ({
  fate: null,
  id: "gift-1",
  kind: "note",
  leftAt: 1,
  place: "cove",
  ...fields,
});

describe("what a visitor is told about their own gift", () => {
  it("says it went into the letterbox until Bigfish has looked at it", () => {
    expect(describeOwn(own({ place: "hollow" }))).toBe(
      "它被放进了洼地的邮箱。Bigfish 还没有看过它。"
    );
  });

  it("says what became of it afterwards", () => {
    expect(describeOwn(own({ fate: "kept" }))).toBe("Bigfish 把它留了下来。");
    expect(describeOwn(own({ fate: "gone" }))).toBe(
      "Bigfish 看了一眼，就把它放走了。"
    );
    expect(describeOwn(own({ fate: "food" }))).toContain("不收吃的");
    expect(describeOwn(own({ fate: "unfit", place: null }))).toBe(
      "它不能留在岛上。"
    );
  });

  it("has a plain sentence for every reason something cannot be left", () => {
    const sentences = Object.values(REFUSALS);

    expect(sentences).toHaveLength(7);
    expect(sentences.every((sentence) => sentence.endsWith("。"))).toBeTruthy();
  });

  it("says how many more things can be left today", () => {
    expect([0, 1, 2].map((left) => describeLeft(left))).toStrictEqual([
      "今天没有了",
      "今天还能留一件",
      "今天还能留 2 件",
    ]);
  });
});

const mark = (state: GiftOnMap["state"], id: string): GiftOnMap => ({
  id,
  kind: "note",
  place: "cove",
  state,
});

describe("what anyone is told about the gifts", () => {
  it("says who left something Bigfish kept, and where and when it was found", () => {
    const kept = {
      at: 1,
      caption: null,
      day: 3,
      from: "Sam",
      id: "gift-1",
      kind: "note" as const,
      note: "Hello!",
      place: "jetty" as const,
    };

    expect(describeKept(kept)).toBe("来自 Sam，在码头被找到");
    expect([nameOfKind("note"), nameOfKind("picture")]).toStrictEqual([
      "一张纸条",
      "一张图片",
    ]);
  });

  it("counts what is waiting in words", () => {
    expect([0, 1, 4].map((waiting) => describeWaiting(waiting))).toStrictEqual([
      "邮箱现在是空的。",
      "邮箱里有一件礼物，正等着 Bigfish 来看。",
      "邮箱里有 4 件礼物，正等着 Bigfish 来看。",
    ]);
  });

  it("puts the letterbox and what Bigfish kept at a place into words", () => {
    expect(describeLetterbox(2)).toBe(
      "The letterbox at 洼地: 2 waiting for Bigfish to look in"
    );
    expect(describeMarks("the Cove", 1)).toBe("the Cove: 1 that Bigfish kept");
  });

  it("says what is in the letterbox, then what Bigfish kept at each place", () => {
    expect(
      describeGifts([
        mark("waiting", "a"),
        mark("waiting", "b"),
        mark("kept", "c"),
      ])
    ).toStrictEqual([
      "The letterbox at 洼地: 2 waiting for Bigfish to look in",
      "海湾: 1 that Bigfish kept",
    ]);
    expect(describeGifts([mark("kept", "c")])).toStrictEqual([
      "海湾: 1 that Bigfish kept",
    ]);
    expect(describeGifts([])).toStrictEqual([]);
  });
});

describe("the size a picture is sent at", () => {
  it("is no longer than allowed along its longer side, in the same shape", () => {
    expect(fitWithin(4000, 3000, 1024)).toStrictEqual({
      height: 768,
      width: 1024,
    });
    expect(fitWithin(600, 2400, 1024)).toStrictEqual({
      height: 1024,
      width: 256,
    });
  });

  it("is its own size if it is small already, and never nothing", () => {
    expect(fitWithin(320, 240, 1024)).toStrictEqual({
      height: 240,
      width: 320,
    });
    expect(fitWithin(5000, 1, 1024)).toStrictEqual({ height: 1, width: 1024 });
  });
});
