import { afterEach, describe, expect, it } from "bun:test";

import { createElement } from "react";

import type { Thinking } from "../../src/client/hud/use-thought.ts";
import { useThought } from "../../src/client/hud/use-thought.ts";
import { draw, settle, withPage } from "./page.ts";

/** A little longer than a thought takes to fade once it is no longer up. */
const FADED = 340;

interface Had {
  thought: string | null;
  since: number;
  doing: boolean;
}

/** What the hook gave each time the page was drawn, latest last. */
const seen: Thinking[] = [];

/** A page with nothing on it but the thought it is given. */
const Watcher = ({ thought, since, doing }: Had): null => {
  seen.push(useThought(thought, since, doing));

  return null;
};

withPage();

/** Where the page has been drawn, once it has been. */
let on: HTMLElement | undefined;

/** Draws the page again with what Bigfish is thinking now. */
const show = async (had: Had): Promise<void> => {
  on = await draw(createElement(Watcher, had), on);
};

describe("a thought on the page", () => {
  afterEach(() => {
    on = undefined;
    seen.length = 0;
  });

  it("is up for as long as Bigfish goes on doing what it came with", async () => {
    await show({ doing: true, since: 10, thought: "Off for a snack." });
    await settle(FADED);

    expect(seen.at(-1)).toStrictEqual({
      key: "10:Off for a snack.",
      open: true,
      text: "Off for a snack.",
    });
  });

  it("stays a moment to fade once Bigfish is doing something else, then goes", async () => {
    await show({ doing: true, since: 10, thought: "Off for a snack." });
    await show({ doing: false, since: 10, thought: "Off for a snack." });
    const fading = seen.at(-1);
    await settle(FADED);

    expect(fading).toMatchObject({ open: false, text: "Off for a snack." });
    expect(seen.at(-1)).toMatchObject({ open: false, text: null });
  });

  it("does not take the next thought down when the one before finishes fading", async () => {
    await show({ doing: false, since: 10, thought: "Off for a snack." });
    // A new thought comes before the old one has gone.
    await show({ doing: true, since: 20, thought: "Lovely leaves." });
    await settle(FADED);

    expect(seen.at(-1)).toStrictEqual({
      key: "20:Lovely leaves.",
      open: true,
      text: "Lovely leaves.",
    });
  });

  it("is nothing when Bigfish has nothing in mind", async () => {
    await show({ doing: false, since: 10, thought: null });
    await settle(FADED);

    expect(seen.at(-1)).toStrictEqual({ key: null, open: false, text: null });
  });
});
