import { describe, expect, it } from "bun:test";

import { levelOf, percentOf, toneOf } from "../../src/client/hud/levels.ts";
import {
  keyOf,
  shownOf,
  thinkingOf,
} from "../../src/client/hud/use-thought.ts";

describe("how a ring is drawn", () => {
  it("is green while all is well", () => {
    expect(toneOf(1)).toBe("good");
    expect(toneOf(0.5)).toBe("good");
  });

  it("turns amber once a need starts to weigh, and red when it presses", () => {
    expect(toneOf(0.49)).toBe("middling");
    expect(toneOf(0.3)).toBe("middling");
    expect(toneOf(0.29)).toBe("low");
    expect(toneOf(0)).toBe("low");
  });

  it("fills half way for a feeling that is neither good nor bad", () => {
    expect(levelOf(0)).toBe(0.5);
    expect(levelOf(1)).toBe(1);
    expect(levelOf(-1)).toBe(0);
  });

  it("never fills past full or empties past empty", () => {
    expect(levelOf(3)).toBe(1);
    expect(levelOf(-3)).toBe(0);
    expect(percentOf(1.4)).toBe(100);
    expect(percentOf(-0.2)).toBe(0);
    expect(percentOf(0.724)).toBe(72);
  });
});

describe("telling one thought from the next", () => {
  it("has nothing to tell when there is no thought", () => {
    expect(keyOf(null, 1000)).toBeNull();
  });

  it("takes the same words about a later activity to be a new thought", () => {
    expect(keyOf("No rush.", 1000)).toBe(keyOf("No rush.", 1000));
    expect(keyOf("No rush.", 1000)).not.toBe(keyOf("No rush.", 2000));
    expect(keyOf("No rush.", 1000)).not.toBe(keyOf("Home time.", 1000));
  });
});

describe("a thought over Bigfish's head", () => {
  const key = keyOf("No rush.", 1000);

  it("is up for as long as Bigfish goes on doing what it came with", () => {
    expect(thinkingOf("No rush.", 1000, true, null)).toStrictEqual({
      key,
      open: true,
      text: "No rush.",
    });
  });

  it("fades where it is once that is over, and then is gone", () => {
    expect(thinkingOf("No rush.", 1000, false, null)).toStrictEqual({
      key,
      open: false,
      text: "No rush.",
    });
    expect(thinkingOf("No rush.", 1000, false, key).text).toBeNull();
  });

  it("is not kept down by an earlier thought that faded", () => {
    const earlier = keyOf("Home time.", 500);

    expect(thinkingOf("No rush.", 1000, true, earlier).open).toBeTruthy();
  });

  it("shows nothing when Bigfish has nothing in mind", () => {
    expect(thinkingOf(null, 1000, true, null)).toStrictEqual({
      key: null,
      open: false,
      text: null,
    });
  });
});

describe("the bubbles over Bigfish's head", () => {
  it("has one for a thought that is up, or still fading", () => {
    expect(shownOf(thinkingOf("No rush.", 1000, true, null))).toStrictEqual({
      id: keyOf("No rush.", 1000),
      open: true,
      text: "No rush.",
    });
    expect(
      shownOf(thinkingOf("No rush.", 1000, false, null))?.open
    ).toBeFalsy();
  });

  it("has none once it has faded, or with nothing to show", () => {
    const key = keyOf("No rush.", 1000);

    expect(shownOf(thinkingOf("No rush.", 1000, false, key))).toBeNull();
    expect(shownOf(thinkingOf(null, 1000, true, null))).toBeNull();
  });

  it("tells what Bigfish says twice apart by when it was said", () => {
    const first = shownOf(thinkingOf("G'day!", 1000, true, null));
    const second = shownOf(thinkingOf("G'day!", 2000, true, null));

    expect(first?.id).not.toBe(second?.id);
  });
});
