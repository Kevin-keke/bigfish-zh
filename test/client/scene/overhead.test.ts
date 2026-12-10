import { describe, expect, it } from "bun:test";

import { hang } from "../../../src/client/scene/overhead.ts";

const BUBBLE = { across: 1000, height: 60, taken: 64, width: 200 };

describe("hanging a thought over Bigfish", () => {
  it("hangs it straight over Bigfish when there is room", () => {
    expect(hang({ ...BUBBLE, x: 500, y: 300 })).toStrictEqual({
      left: 500,
      tail: 0,
      top: 300,
    });
  });

  it("keeps it on the page at either side, with its tail still on Bigfish", () => {
    const left = hang({ ...BUBBLE, x: 40, y: 300 });
    const right = hang({ ...BUBBLE, x: 980, y: 300 });

    expect(left.left).toBe(112);
    expect(left.tail).toBe(-72);
    expect(right.left).toBe(888);
    expect(right.tail).toBe(72);
  });

  it("keeps its tail on it when Bigfish is off the page altogether", () => {
    const hung = hang({ ...BUBBLE, x: -400, y: 300 });

    expect(hung.left).toBe(112);
    expect(hung.tail).toBe(-72);
  });

  it("stays out from under what is along the top", () => {
    expect(hang({ ...BUBBLE, x: 500, y: 20 }).top).toBe(124);
  });

  it("stays in the middle when the page is narrower than it is", () => {
    const hung = hang({ ...BUBBLE, across: 150, x: 75, y: 300 });

    expect(hung.left).toBe(112);
    expect(hung.tail).toBe(-37);
  });
});
