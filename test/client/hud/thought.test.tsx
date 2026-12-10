import { describe, expect, it } from "bun:test";

import { Overhead } from "../../../src/client/hud/thought.tsx";
import type { Shown } from "../../../src/client/hud/thought.tsx";
import { draw, withPage } from "../page.ts";
import { found, wordsOf } from "./on-the-page.ts";

withPage();

/** A thought of a test's own, and something a test had Bigfish say. */
const THOUGHT: Shown = {
  id: "10:thought",
  open: true,
  text: "A test thought.",
};

const SAID: Shown = { id: "10:said", open: true, text: "A test saying." };

/** A thought too long for an ordinary bubble: one Bigfish sat down to think. */
const LONG: Shown = { ...THOUGHT, text: "A long test thought. ".repeat(9) };

/** The bubbles on the page, from the top one down to the one by Bigfish. */
const bubbles = (within: ParentNode): HTMLElement[] => [
  ...within.querySelectorAll("blockquote"),
];

/** Whether a bubble's tail is moved along to go on pointing at Bigfish. */
const pointsAtBigfish = (bubble: Element | undefined): boolean =>
  found(bubble?.querySelector("[aria-hidden]")).className.includes("--tail");

describe("what hangs over Bigfish's head", () => {
  it("is nothing while Bigfish has nothing in mind and says nothing", async () => {
    const within = await draw(<Overhead said={null} thought={null} />);

    expect(bubbles(within)).toStrictEqual([]);
  });

  it("is a thought in Bigfish's own words, with no quotation marks", async () => {
    const within = await draw(<Overhead said={null} thought={THOUGHT} />);

    expect(wordsOf(within, "blockquote")).toStrictEqual(["A test thought."]);
  });

  it("has what Bigfish says out loud under the thought, in quotation marks", async () => {
    const within = await draw(<Overhead said={SAID} thought={THOUGHT} />);

    expect(wordsOf(within, "blockquote")).toStrictEqual([
      "A test thought.",
      "“A test saying.”",
    ]);
  });

  it("has what Bigfish says alone when there is no thought with it", async () => {
    const within = await draw(<Overhead said={SAID} thought={null} />);

    expect(wordsOf(within, "blockquote")).toStrictEqual(["“A test saying.”"]);
  });

  it("points the tail of the bubble nearest Bigfish at Bigfish, and of no other", async () => {
    const alone = await draw(<Overhead said={null} thought={THOUGHT} />);
    const both = await draw(<Overhead said={SAID} thought={THOUGHT} />);
    const [thought, said] = bubbles(both);

    expect(pointsAtBigfish(bubbles(alone)[0])).toBeTruthy();
    expect(pointsAtBigfish(thought)).toBeFalsy();
    expect(pointsAtBigfish(said)).toBeTruthy();
  });

  it("leaves a bubble that is no longer up where it is, to fade", async () => {
    const within = await draw(
      <Overhead said={SAID} thought={{ ...THOUGHT, open: false }} />
    );

    const [thought, said] = bubbles(within);

    expect(thought?.dataset.closed).toBe("");
    expect(said?.dataset.closed).toBeUndefined();
  });

  it("gives a long thought a wider bubble than a short one", async () => {
    const short = await draw(<Overhead said={null} thought={THOUGHT} />);
    const long = await draw(<Overhead said={null} thought={LONG} />);

    expect(bubbles(short)[0]?.className).toContain("16.5rem");
    expect(bubbles(long)[0]?.className).toContain("24rem");
  });

  it("is cut from paper you can see Bigfish through", async () => {
    const within = await draw(<Overhead said={null} thought={THOUGHT} />);
    const [bubble] = bubbles(within);

    // The tail is cut from the same paper, so the two cannot be told apart.
    expect(bubble?.className).toContain("bg-paper-bright/70");
    expect(bubble?.firstElementChild?.className).toContain(
      "bg-paper-bright/70"
    );
  });

  it("puts up a new bubble for a new thought, even one in the same words", async () => {
    const within = await draw(<Overhead said={null} thought={THOUGHT} />);
    const [first] = bubbles(within);
    await draw(<Overhead said={null} thought={{ ...THOUGHT }} />, within);
    const [same] = bubbles(within);
    await draw(
      <Overhead said={null} thought={{ ...THOUGHT, id: "20:thought" }} />,
      within
    );
    const [next] = bubbles(within);

    expect(same).toBe(first);
    expect(next).not.toBe(first);
    expect(next?.textContent).toBe("A test thought.");
  });
});
