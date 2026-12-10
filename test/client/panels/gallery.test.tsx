import { describe, expect, it } from "bun:test";

import { Gallery } from "../../../src/client/panels/gallery.tsx";
import workbench from "../../../src/client/panels/stamps/workbench.webp?url";
import { madeView } from "../../../src/server/makes.ts";
import { DAY_MS } from "../../../src/world/clock.ts";
import type { GalleryPage, MadeThing } from "../../../src/world/pages.ts";
import { createWorld } from "../../../src/world/world.ts";
import { asked, draw, settle, withPage } from "../page.ts";
import { addressOf, keep, keepFailing, keepWaiting, said } from "./almanac.ts";
import { comeRound, rounds, withRounds } from "./rounds.ts";

const BORN = 1_800_000_000_000;

const { creature } = createWorld(7, BORN);

/** Something Bigfish made on a day, as the server shows it. */
const made = (id: number, width: number, height: number): MadeThing =>
  madeView(
    {
      height,
      id,
      shows: `A test picture, number ${id}.`,
      title: `Test Thing ${id}`,
      told_at: BORN + id * DAY_MS,
      what: `test thing ${id}`,
      width,
    },
    creature
  );

/** Two things, the newer first, as the server sends them. */
const TWO: GalleryPage = {
  things: [made(2, 800, 600), made(1, 600, 900)],
  total: 2,
};

/** Opens the gallery on what the server keeps, once it has answered. */
const open = async (page: GalleryPage): Promise<HTMLElement> => {
  keep(new Map([["/api/gallery", page]]));
  const within = await draw(<Gallery />);
  await settle();

  return within;
};

/** The pictures on the page, each by one thing that is said of it. */
const pictures = (within: HTMLElement, of: string): (string | null)[] =>
  [...within.querySelectorAll("img")].map((picture) =>
    picture.getAttribute(of)
  );

withPage();

withRounds();

describe("the gallery's page", () => {
  it("says it is looking until the server answers", async () => {
    keepWaiting();
    const within = await draw(<Gallery />);

    expect(said(within, "output")).toStrictEqual(["正在查看…"]);
    expect(pictures(within, "src")).toStrictEqual([]);
  });

  it("asks the server for everything Bigfish has made", async () => {
    await open(TWO);

    expect(asked.map(addressOf)).toStrictEqual(["/api/gallery"]);
  });

  it("says the island could not be reached when the server is in trouble", async () => {
    keepFailing();
    const within = await draw(<Gallery />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上小岛。请稍后再试。",
    ]);
  });

  it("says the same when the server has no such page", async () => {
    keep(new Map());
    const within = await draw(<Gallery />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上小岛。请稍后再试。",
    ]);
  });

  it("says Bigfish has made nothing yet, beside a stamp of the workbench", async () => {
    const within = await open({ things: [], total: 0 });

    expect(said(within, "output")).toStrictEqual([
      "Bigfish 还没有做出任何东西。",
    ]);
    expect(pictures(within, "src")).toStrictEqual([workbench]);
    expect(said(within, "li")).toStrictEqual([]);
  });

  it("counts what Bigfish has made", async () => {
    const two = await open(TWO);
    const one = await open({ things: [made(1, 600, 900)], total: 1 });

    expect(two.textContent).toContain("目前有 2 件。");
    expect(two.textContent).not.toContain("are shown");
    expect(one.textContent).toContain("目前有一件。");
  });

  it("counts all of it, and says so when it has only the latest to show", async () => {
    const within = await open({ ...TWO, total: 75 });

    expect(within.textContent).toContain("目前有 75 件。这里展示最新的 2 件。");
    expect(said(within, "h3")).toHaveLength(2);
  });

  it("gives each thing its name, what it shows and what Bigfish set out to make", async () => {
    const within = await open(TWO);
    const [newest] = within.querySelectorAll("li");

    expect(said(within, "h3")).toStrictEqual(["Test Thing 2", "Test Thing 1"]);
    expect(said(newest ?? within, "p")).toStrictEqual([
      "A test picture, number 2.",
      "Bigfish 想做「test thing 2」。",
    ]);
  });

  it("shows the picture of each thing, by its number, at its own size", async () => {
    const within = await open(TWO);

    expect(pictures(within, "src")).toStrictEqual([
      "/api/gallery/2.png",
      "/api/gallery/1.png",
    ]);
    expect(pictures(within, "width")).toStrictEqual(["800", "600"]);
    expect(pictures(within, "height")).toStrictEqual(["600", "900"]);
  });

  it("leaves the pictures to the words beside them, and loads them as they are come to", async () => {
    const within = await open(TWO);

    expect(pictures(within, "alt")).toStrictEqual(["", ""]);
    expect(pictures(within, "loading")).toStrictEqual(["lazy", "lazy"]);
  });

  it("asks again every minute, and shows what Bigfish has made since", async () => {
    const pages = new Map([
      ["/api/gallery", { things: [made(1, 600, 900)], total: 1 }],
    ]);

    keep(pages);
    const within = await draw(<Gallery />);
    await settle();
    const every = rounds();
    pages.set("/api/gallery", TWO);
    await comeRound();

    expect(every).toStrictEqual([60_000]);
    expect(asked.map(addressOf)).toStrictEqual([
      "/api/gallery",
      "/api/gallery",
    ]);
    expect(said(within, "h3")).toStrictEqual(["Test Thing 2", "Test Thing 1"]);
  });
});
