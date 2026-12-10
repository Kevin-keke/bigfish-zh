import { describe, expect, it } from "bun:test";

import { PAGES } from "../../src/client/routes.ts";
import {
  GALLERY_PATH,
  madeKey,
  madeView,
  newsOfMake,
} from "../../src/server/makes.ts";
import { DAY_MS } from "../../src/world/clock.ts";
import { createWorld } from "../../src/world/world.ts";

const AT = 1_800_000_000_000;

describe("how a made thing is told", () => {
  it("names it, says what it shows and points to the gallery", () => {
    const news = newsOfMake(
      {
        id: 4,
        shows: "A kite of green leaves on a string.",
        status: "done",
        title: "Leaf Kite",
        what: "a kite out of leaves",
      },
      AT
    );

    expect(news).toStrictEqual({
      at: AT,
      kind: "made",
      link: GALLERY_PATH,
      text: "Bigfish made “Leaf Kite” at the workbench in 棚屋. A kite of green leaves on a string.",
    });
    expect(PAGES.map((page) => page.href)).toContain(GALLERY_PATH);
  });

  it("says so, and points nowhere, when it did not come together", () => {
    const news = newsOfMake(
      {
        id: 5,
        shows: null,
        status: "failed",
        title: null,
        what: "a boat",
      },
      AT
    );

    expect(news).toStrictEqual({
      at: AT,
      kind: "made",
      text: "Bigfish tried to make a boat at the workbench in 棚屋, but it would not come together.",
    });
  });
});

describe("how a made thing is shown", () => {
  it("is kept under its own number", () => {
    expect(madeKey(12)).toBe("made/12.png");
  });

  it("carries the day Bigfish was told of it", () => {
    const { creature } = createWorld(7, AT);

    const row = {
      height: 600,
      id: 3,
      shows: "A kite of green leaves on a string.",
      title: "Leaf Kite",
      told_at: AT + 2 * DAY_MS,
      what: "a kite out of leaves",
      width: 800,
    };

    expect(madeView(row, creature)).toMatchObject({
      at: AT + 2 * DAY_MS,
      height: 600,
      id: 3,
      title: "Leaf Kite",
      what: "a kite out of leaves",
      width: 800,
    });
    expect(madeView(row, creature).day).toBeGreaterThan(
      madeView({ ...row, told_at: AT }, creature).day
    );
  });
});
