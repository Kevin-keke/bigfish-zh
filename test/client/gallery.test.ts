import { describe, expect, it } from "bun:test";

import { countMade, describeMade } from "../../src/client/gallery/words.ts";
import type { MadeThing } from "../../src/world/pages.ts";

const KITE: MadeThing = {
  at: 0,
  day: 3,
  height: 600,
  id: 1,
  shows: "A kite of green leaves on a string.",
  title: "Leaf Kite",
  what: "a kite out of leaves",
  width: 800,
};

describe("the words beside something Bigfish made", () => {
  it("say what Bigfish set out to make, and not which day it was", () => {
    expect(describeMade(KITE)).toBe("Bigfish 想做「a kite out of leaves」。");
  });

  it("count the things in plain words", () => {
    expect(countMade(1)).toBe("目前有一件。");
    expect(countMade(12)).toBe("目前有 12 件。");
    expect(countMade(61, 60)).toBe("目前有 61 件。这里展示最新的 60 件。");
  });
});
