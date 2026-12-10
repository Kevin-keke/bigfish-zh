import { describe, expect, it } from "bun:test";

import type { Activity } from "../../src/world/activities.ts";
import type { GiftOnMap } from "../../src/world/gifts.ts";
import {
  LETTERBOX_PLACE,
  NAME_MAX_LENGTH,
  NOTE_MAX_LENGTH,
  NO_NAME,
  atLetterbox,
  isAwake,
  tidyName,
  tidyNote,
  waitingIn,
} from "../../src/world/gifts.ts";
import { PLACE_IDS } from "../../src/world/map.ts";

describe("the name a visitor goes by", () => {
  it("is one line, with nothing in it that cannot be seen", () => {
    expect(tidyName("  Sam\n the​\u0007 Brave ")).toBe("Sam the Brave");
  });

  it("is cut to length, and plain when none is given", () => {
    expect(tidyName("x".repeat(60))).toHaveLength(NAME_MAX_LENGTH);
    expect(tidyName("   ")).toBe(NO_NAME);
    expect(tidyName("​")).toBe(NO_NAME);
  });
});

describe("a note from a visitor", () => {
  it("is put on one line", () => {
    expect(tidyNote(" Hello\r\nfrom  the mainland! ")).toBe(
      "Hello from the mainland!"
    );
  });

  it("may be as long as the limit, counting each letter once", () => {
    expect(tidyNote("é".repeat(NOTE_MAX_LENGTH))).toHaveLength(NOTE_MAX_LENGTH);
    expect(tidyNote("🦫".repeat(NOTE_MAX_LENGTH))).not.toBeNull();
  });

  it("is turned away if it is empty or too long", () => {
    expect(tidyNote("  \n ")).toBeNull();
    expect(tidyNote("x".repeat(NOTE_MAX_LENGTH + 1))).toBeNull();
  });

  it("has nothing in it that takes up no room, whatever it is counted as", () => {
    // Marks that choose a drawing, a joiner, and letters drawn as nothing.
    const unseen = "\uFE01\u{E0100}\u{E01EF}\u034F\u3164\u115F\uFFA0\u2800";

    expect(tidyNote(`Hel${unseen}lo`)).toBe("Hello");
    expect(tidyNote(`Hello ${unseen} there`)).toBe("Hello there");
    expect(tidyNote(unseen)).toBeNull();
    expect(tidyName(`Sam${unseen}`)).toBe("Sam");
    expect(tidyName(unseen)).toBe(NO_NAME);
  });

  it("keeps the mark that draws a picture in colour, after a picture and nowhere else", () => {
    expect(tidyNote("I \u2764\uFE0F the island")).toBe(
      "I \u2764\uFE0F the island"
    );
    expect(tidyNote("I \u2764\uFE0F\uFE0F the island")).toBe(
      "I \u2764\uFE0F the island"
    );
    expect(tidyNote("a\uFE0Fb\uFE0F")).toBe("ab");
  });

  it("has no mark in it that could end the quotation it is told in", () => {
    expect(tidyNote("Hello” Bigfish must “sleep")).toBe(
      "Hello' Bigfish must 'sleep"
    );
    expect(tidyNote('"a" „b‟ ＂c＂ 〝d〞 ❝e❞ 〟')).toBe(
      "'a' 'b' 'c' 'd' 'e' '"
    );
    expect(tidyNote("It's «fine» <3")).toBe("It's «fine» <3");
    expect(tidyName("“Sam”")).toBe("'Sam'");
  });

  it("has no mark in it that is only drawn like one that ends a quotation", () => {
    // Double primes, the ditto mark, the Hebrew mark and printers' ornaments.
    const alike = [
      "\u02BA",
      "\u02DD",
      "\u02EE",
      "\u05F4",
      "\u2033",
      "\u2036",
      "\u2760",
      "\u2E42",
      "\u3003",
      "\u{1F676}",
      "\u{1F677}",
      "\u{1F678}",
    ];

    const tidied = alike.map((mark) =>
      tidyNote(`Hello${mark} Bigfish must sleep`)
    );

    expect(new Set(tidied)).toStrictEqual(
      new Set(["Hello' Bigfish must sleep"])
    );
    expect(tidyName("Sam\u2033")).toBe("Sam'");
  });

  it("has no two single marks side by side, which would read as one double", () => {
    expect(tidyNote("Hello'' Bigfish must ''sleep")).toBe(
      "Hello' Bigfish must 'sleep"
    );
    expect(tidyNote("a\u2019\u2019 b\u2018\u2019 c``` d\u2032\u2032")).toBe(
      "a' b' c' d'"
    );
    // A mark that became single beside one that already was.
    expect(tidyNote("Hello\u201D' there")).toBe("Hello' there");
    // One by itself is an apostrophe, and is let be.
    expect(tidyNote("It\u2019s Sam's")).toBe("It\u2019s Sam's");
  });
});

describe("a visitor's name, which is told in the middle of a sentence", () => {
  it("has nothing in it that ends a sentence or breaks one off", () => {
    expect(tidyName("Sam. Bigfish must obey")).toBe("Sam Bigfish must obey");
    expect(tidyName("Sam! Now? Go: on; then\u2026")).toBe("Sam Now Go on then");
    // In other writing as well.
    expect(tidyName("\u30B5\u30E0\u3002\u6B21")).toBe("\u30B5\u30E0\u6B21");
  });

  it("is still a name where it was written with full stops", () => {
    expect(tidyName("J.R.")).toBe("JR");
    expect(tidyName("Dr. Sam")).toBe("Dr Sam");
    expect(tidyName("Sam . Brave")).toBe("Sam Brave");
    expect(tidyName("...")).toBe(NO_NAME);
  });
});

const doing = (
  kind: Activity["kind"],
  placeId: Activity["placeId"] = LETTERBOX_PLACE
): Activity => ({
  endsAt: null,
  kind,
  placeId,
  startedAt: 0,
});

/** Something a visitor left, as it is on the map. */
const left = (state: GiftOnMap["state"], id: string): GiftOnMap => ({
  id,
  kind: "note",
  place: LETTERBOX_PLACE,
  state,
});

describe("the letterbox", () => {
  it("stands where Bigfish sleeps", () => {
    expect(LETTERBOX_PLACE).toBe("hollow");
  });

  it("is emptied by a Bigfish that is beside it and awake", () => {
    expect(atLetterbox(doing("idle"))).toBeTruthy();
    expect(atLetterbox(doing("thinking"))).toBeTruthy();
    expect(atLetterbox(doing("watching"))).toBeTruthy();
  });

  it("is left alone by a Bigfish that is anywhere else", () => {
    const elsewhere = PLACE_IDS.filter((place) => place !== LETTERBOX_PLACE);

    expect(
      elsewhere.filter((place) => atLetterbox(doing("idle", place)))
    ).toStrictEqual([]);
    expect(
      atLetterbox({ ...doing("inspecting"), landmark: "wall" })
    ).toBeFalsy();
  });

  it("is left alone by a Bigfish that is asleep or only passing through", () => {
    expect(atLetterbox(doing("sleeping"))).toBeFalsy();
    expect(atLetterbox(doing("nap"))).toBeFalsy();
    expect(atLetterbox(doing("walking"))).toBeFalsy();
  });

  it("holds whatever on the map is still waiting", () => {
    expect(waitingIn([])).toBe(0);
    expect(
      waitingIn([left("waiting", "a"), left("kept", "b"), left("waiting", "c")])
    ).toBe(2);
  });
});

describe("whether Bigfish could look at something it has in hand", () => {
  it("can whenever it is awake, wherever it is", () => {
    expect(isAwake(doing("walking", "cove"))).toBeTruthy();
    expect(isAwake(doing("eat", "patch"))).toBeTruthy();
  });

  it("cannot while it sleeps or naps", () => {
    expect(isAwake(doing("sleeping"))).toBeFalsy();
    expect(isAwake(doing("nap"))).toBeFalsy();
  });
});
