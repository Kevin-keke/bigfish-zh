import { describe, expect, it } from "bun:test";

import { SquareArrowDownLeftEnter, SquareArrowUpRightExit } from "lucide-react";

import { InterfaceSwitch } from "../../../src/client/hud/interface-switch.tsx";
import { draw, press, withPage } from "../page.ts";
import { named, pictureIn, strokesOf, wordsOf } from "./on-the-page.ts";

withPage();

/** How many times the switch has been pressed in a test. */
const pressed = { times: 0 };

const onSwitch = (): void => {
  pressed.times += 1;
};

describe("the switch for only the island", () => {
  it("offers to put everything away while it is all showing", async () => {
    const within = await draw(
      <InterfaceSwitch bare={false} onSwitch={onSwitch} />
    );

    const button = named(within, "只看小岛");

    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(wordsOf(within, "p")).toStrictEqual(["只看小岛"]);
    expect(pictureIn(button)).toBe(await strokesOf(SquareArrowUpRightExit));
  });

  it("offers the way back once everything has been put away", async () => {
    const within = await draw(<InterfaceSwitch bare onSwitch={onSwitch} />);
    const button = named(within, "只看小岛");

    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(wordsOf(within, "p")).toStrictEqual(["显示全部"]);
    expect(pictureIn(button)).toBe(await strokesOf(SquareArrowDownLeftEnter));
  });

  it("asks for the change each time it is pressed", async () => {
    pressed.times = 0;

    const within = await draw(
      <InterfaceSwitch bare={false} onSwitch={onSwitch} />
    );

    await press(named(within, "只看小岛"));
    await press(named(within, "只看小岛"));

    expect(pressed.times).toBe(2);
  });
});
