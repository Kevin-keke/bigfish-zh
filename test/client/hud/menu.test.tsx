import { afterEach, describe, expect, it } from "bun:test";

import { Menu } from "../../../src/client/hud/menu.tsx";
import { CODE, SUPPORT } from "../../../src/client/routes.ts";
import type { PanelId } from "../../../src/client/routes.ts";
import { draw, withPage } from "../page.ts";
import { click, named, wordsOf } from "./on-the-page.ts";

withPage();

/** Each page the menu asked to have opened, or null to have one shut. */
const opened: (PanelId | null)[] = [];

const onOpen = (panel: PanelId | null): void => {
  opened.push(panel);
};

/** Where a button leads and what it is called, as a screen reader has it. */
const way = (link: Element): string =>
  `${link.getAttribute("aria-label")} at ${link.getAttribute("href")}`;

describe("the buttons in the top corner", () => {
  afterEach(() => {
    opened.length = 0;
  });

  it("has a way to each page of the almanac, then to the docs, to supporting Bigfish and to its code", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={0} />);
    const menu = named(within, "更多关于 Bigfish");

    expect([...menu.querySelectorAll("a")].map(way)).toStrictEqual([
      "日记 at /diary",
      "记忆 at /memories",
      "画廊 at /gallery",
      "礼物 at /gifts",
      "心智 at /brain",
      "文档，在新标签页打开 at /docs",
      `支持 Bigfish，在新标签页打开 at ${SUPPORT.href}`,
      `Bigfish 的 GitHub，在新标签页打开 at ${CODE.href}`,
    ]);
  });

  it("opens a page over the island when its button is pressed, and goes nowhere", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={0} />);
    const pressed = await click(named(within, "日记"));

    expect(opened).toStrictEqual(["diary"]);
    expect(pressed.defaultPrevented).toBeTruthy();
  });

  it("opens another page in place of the one that is open", async () => {
    const within = await draw(
      <Menu onOpen={onOpen} open="diary" waiting={0} />
    );

    await click(named(within, "画廊"));

    expect(opened).toStrictEqual(["gallery"]);
  });

  it("shuts the page that is open when its own button is pressed", async () => {
    const within = await draw(
      <Menu onOpen={onOpen} open="diary" waiting={0} />
    );

    await click(named(within, "日记"));

    expect(opened).toStrictEqual([null]);
  });

  it("marks the button of the page that is open, and no other", async () => {
    const within = await draw(
      <Menu onOpen={onOpen} open="gallery" waiting={0} />
    );

    const current = [...within.querySelectorAll('[aria-current="page"]')];

    expect(current).toStrictEqual([named(within, "画廊")]);
  });

  it("names each button for whoever points at it, but the one whose page is open", async () => {
    const within = await draw(
      <Menu onOpen={onOpen} open="gallery" waiting={0} />
    );

    expect(wordsOf(within, "p")).toStrictEqual([
      "日记",
      "记忆",
      "礼物",
      "心智",
      "文档",
      "支持 Bigfish",
      "Bigfish 的 GitHub",
    ]);
  });

  it("leaves a click that asks for a new tab or window to the browser", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={0} />);
    const diary = named(within, "日记");

    const clicks = [
      await click(diary, { metaKey: true }),
      await click(diary, { ctrlKey: true }),
      await click(diary, { shiftKey: true }),
      await click(diary, { button: 1 }),
    ];

    expect(clicks.filter((made) => made.defaultPrevented)).toStrictEqual([]);
    expect(opened).toStrictEqual([]);
  });

  it("prints how many gifts are in the letterbox on the way to the gifts", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={3} />);

    expect(named(within, "礼物，邮箱里有 3 件").textContent).toBe("3");
    expect(wordsOf(within, "p")).toContain("礼物：邮箱里有 3 件");
  });

  it("prints nothing on it while the letterbox is empty, or on any other button", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={0} />);

    const waiting = await draw(
      <Menu onOpen={onOpen} open={null} waiting={3} />
    );

    expect(named(within, "礼物").textContent).toBe("");
    expect(named(waiting, "日记").textContent).toBe("");
  });

  it("opens the docs, the way to support Bigfish and its code in a tab of their own", async () => {
    const within = await draw(<Menu onOpen={onOpen} open={null} waiting={0} />);

    const apart = [
      named(within, "文档，在新标签页打开"),
      named(within, "支持 Bigfish，在新标签页打开"),
      named(within, "Bigfish 的 GitHub，在新标签页打开"),
    ];

    expect(apart.map((link) => link.getAttribute("target"))).toStrictEqual([
      "_blank",
      "_blank",
      "_blank",
    ]);
    expect(apart.map((link) => link.getAttribute("rel"))).toStrictEqual([
      "noopener noreferrer",
      "noopener noreferrer",
      "noopener noreferrer",
    ]);
  });
});
