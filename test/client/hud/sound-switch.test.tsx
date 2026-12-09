import { describe, expect, it } from "bun:test";

import { Volume2, VolumeX } from "lucide-react";

import { draw, press, settle, withPage } from "../page.ts";
import { played, withSound } from "../sound-stand-in.ts";
import { named, pictureIn, strokesOf, wordsOf } from "./on-the-page.ts";

withPage();

withSound();

/**
 * Draws the switch. What it switches reads the browser when it is loaded,
 * so it is loaded here, once there is a window, and not at the top.
 */
const drawSwitch = async (): Promise<HTMLElement> => {
  const { SoundSwitch } =
    await import("../../../src/client/hud/sound-switch.tsx");

  return await draw(<SoundSwitch />);
};

describe("the switch for sound", () => {
  it("starts off, and says so", async () => {
    const within = await drawSwitch();
    const button = named(within, "声音");

    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(wordsOf(within, "p")).toStrictEqual(["声音已关闭"]);
    expect(pictureIn(button)).toBe(await strokesOf(VolumeX));
    expect(played).toStrictEqual([]);
  });

  it("turns the island's sound on when it is pressed, and says so", async () => {
    const within = await drawSwitch();
    const button = named(within, "声音");
    await press(button);
    await settle();

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(wordsOf(within, "p")).toStrictEqual(["声音已开启"]);
    expect(pictureIn(button)).toBe(await strokesOf(Volume2));
    expect(played.map(({ did }) => did)).toStrictEqual([
      "open",
      "start",
      "mix",
    ]);
  });

  it("turns it off again when it is pressed a second time", async () => {
    const within = await drawSwitch();
    const button = named(within, "声音");
    await press(button);
    await settle();
    await press(button);

    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(wordsOf(within, "p")).toStrictEqual(["声音已关闭"]);
    expect(played.at(-1)).toStrictEqual({ did: "stop" });
  });

  it("shows what the sound is, wherever it was turned on or off", async () => {
    const one = await drawSwitch();
    const other = await drawSwitch();
    await press(named(one, "声音"));
    const on = named(other, "声音").getAttribute("aria-pressed");
    await press(named(one, "声音"));

    expect(on).toBe("true");
    expect(named(other, "声音").getAttribute("aria-pressed")).toBe("false");
  });
});
