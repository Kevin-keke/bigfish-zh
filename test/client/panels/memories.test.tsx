import { describe, expect, it } from "bun:test";

import { Memories } from "../../../src/client/panels/memories.tsx";
import { SLOTS } from "../../../src/server/memory/memory.ts";
import type { MemoriesPage, MemoryView } from "../../../src/world/pages.ts";
import { asked, draw, settle, withPage } from "../page.ts";
import {
  addressOf,
  keep,
  keepFailing,
  keepWaiting,
  named,
  part,
  said,
} from "./almanac.ts";
import { comeRound, rounds, withRounds } from "./rounds.ts";

/** A memory as the server shows it, held as firmly as it is said to be. */
const memory = (
  id: string,
  tier: MemoryView["tier"],
  strength: number,
  recalls: number,
  madeOn = 2
): MemoryView => ({
  id,
  madeOn,
  recalls,
  strength,
  text: `A test memory, ${id}.`,
  tier,
});

/** What the server sends of some memories, the firmest first. */
const holding = (memories: MemoryView[]): MemoriesPage => ({
  memories: memories.toSorted((one, other) => other.strength - one.strength),
  slots: SLOTS,
  today: 9,
});

/** Nothing kept yet. */
const NONE = holding([]);

/** Two lasting memories and two recent ones, one of them nearly gone. */
const SOME = holding([
  memory("firm", "long", 0.9, 4),
  memory("new", "short", 0.5, 0),
  memory("old", "long", 0.32, 1),
  memory("faint", "short", 0.05, 0),
]);

/** Opens the page on what the server keeps, once it has answered. */
const open = async (page: MemoriesPage): Promise<HTMLElement> => {
  keep(new Map([["/api/memories", page]]));
  const within = await draw(<Memories />);
  await settle();

  return within;
};

/**
 * The squares under a heading, one for each memory there is room for: how
 * dark each is stamped, and nothing for one that is still blank.
 */
const squares = (within: HTMLElement, heading: string): string[] => {
  const grid = [...part(within, heading).children].find(
    (child) => child.getAttribute("aria-hidden") === "true"
  );

  return [...(grid?.children ?? [])].map((square) =>
    square instanceof HTMLElement ? square.style.getPropertyValue("--held") : ""
  );
};

/** The squares under a heading that have been stamped. */
const stamped = (within: HTMLElement, heading: string): string[] =>
  squares(within, heading).filter((held) => held !== "");

/** What each memory under a heading says: its words, then what is said of it. */
const kept = (within: HTMLElement, heading: string): string[][] =>
  [...part(within, heading).querySelectorAll("li")].map((line) =>
    said(line, "p")
  );

/** The measure of each memory on the page, by one thing that is said of it. */
const measures = (within: HTMLElement, of: string): (string | null)[] =>
  [...within.querySelectorAll("meter")].map((meter) => meter.getAttribute(of));

withPage();

withRounds();

describe("the page of what Bigfish remembers", () => {
  it("says it is remembering until the server answers", async () => {
    keepWaiting();
    const within = await draw(<Memories />);

    expect(said(within, "output")).toStrictEqual(["正在回忆…"]);
    expect(said(within, "h3")).toStrictEqual([]);
  });

  it("asks the server for the memories, and again every minute", async () => {
    await open(NONE);
    const every = rounds();
    await comeRound();

    expect(every).toStrictEqual([60_000]);
    expect(asked.map(addressOf)).toStrictEqual([
      "/api/memories",
      "/api/memories",
    ]);
  });

  it("says the memories could not be reached when the server is in trouble", async () => {
    keepFailing();
    const within = await draw(<Memories />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法读取 Bigfish 的记忆。请稍后再试。",
    ]);
  });

  it("says the same when the server has no such page", async () => {
    keep(new Map());
    const within = await draw(<Memories />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法读取 Bigfish 的记忆。请稍后再试。",
    ]);
  });

  it("says nothing has been kept yet, and when memories are made", async () => {
    const within = await open(NONE);

    expect(within.textContent).toContain(
      "Bigfish 还没有留下任何东西。记忆是在 Bigfish 睡觉时形成的。"
    );
    expect(within.textContent).not.toContain("Closest to being lost");
    expect(said(within, "li")).toStrictEqual([]);
  });

  it("has a part for what lasts and a part for what is recent, with what each is", async () => {
    const within = await open(NONE);

    expect(said(within, "h3")).toStrictEqual(["长久", "近期"]);
    expect(part(within, "长久").textContent).toContain(
      "保存了很久。它们会在数百天里慢慢淡去。"
    );
    expect(part(within, "近期").textContent).toContain(
      "来自最近几天。除非再次被想起，否则会很快淡去。"
    );
  });

  it("says how much room there is, with a blank square for each memory there is room for", async () => {
    const within = await open(NONE);

    expect(part(within, "长久").textContent).toContain("0 / 32");
    expect(part(within, "近期").textContent).toContain("0 / 16");
    expect(squares(within, "长久")).toStrictEqual(
      Array.from({ length: 32 }, () => "")
    );
    expect(squares(within, "近期")).toStrictEqual(
      Array.from({ length: 16 }, () => "")
    );
  });

  it("picks out the memory that is closest to being lost", async () => {
    const within = await open(SOME);

    expect(within.textContent).toContain(
      "最接近消失的： “A test memory, faint.”"
    );
    expect(within.textContent).not.toContain("Bigfish has not kept anything");
  });

  it("puts each memory under its own part, the firmest first", async () => {
    const within = await open(SOME);

    expect(kept(within, "长久").map(([words]) => words)).toStrictEqual([
      "A test memory, firm.",
      "A test memory, old.",
    ]);
    expect(kept(within, "近期").map(([words]) => words)).toStrictEqual([
      "A test memory, new.",
      "A test memory, faint.",
    ]);
  });

  it("counts the memories in each part against the room there is", async () => {
    const within = await open(SOME);

    expect(part(within, "长久").textContent).toContain("2 / 32");
    expect(part(within, "近期").textContent).toContain("2 / 16");
  });

  it("stamps a square for each memory, darker the firmer it is held", async () => {
    const within = await open(SOME);

    expect(stamped(within, "长久")).toStrictEqual(["90%", "32%"]);
    expect(squares(within, "长久")).toHaveLength(32);
    expect(squares(within, "长久").slice(0, 3)).toStrictEqual([
      "90%",
      "32%",
      "",
    ]);
  });

  it("stamps the faintest memory dark enough to be seen", async () => {
    const within = await open(SOME);

    expect(stamped(within, "近期")).toStrictEqual(["50%", "15%"]);
  });

  it("measures how firmly each memory is held, out of a hundred", async () => {
    const within = await open(SOME);

    expect(measures(within, "value")).toStrictEqual(["90", "32", "50", "5"]);
    expect(measures(within, "min")).toStrictEqual(["0", "0", "0", "0"]);
    expect(measures(within, "max")).toStrictEqual(["100", "100", "100", "100"]);
  });

  it("names each measure by the memory it is of", async () => {
    const within = await open(SOME);

    const memories = measures(within, "aria-labelledby").map(
      (id) => named(id)?.textContent
    );

    expect(memories).toStrictEqual([
      "A test memory, firm.",
      "A test memory, old.",
      "A test memory, new.",
      "A test memory, faint.",
    ]);
  });

  it("says how long ago each memory was kept, and how often it has come back to mind", async () => {
    const within = await open(SOME);

    expect(kept(within, "长久").map((line) => line[1])).toStrictEqual([
      "7 天前保存的. 已被想起过 4 次.",
      "7 天前保存的. 已被想起过 一次.",
    ]);
    expect(kept(within, "近期")[0]?.[1]).toBe(
      "7 天前保存的. 还没有再次被想起."
    );
  });

  it("says of one kept yesterday or today that it was, and nothing of what there has been no time for", async () => {
    const within = await open(
      holding([
        memory("firm", "short", 0.9, 2, 8),
        memory("new", "short", 0.5, 0, 9),
        memory("old", "short", 0.4, 1, 9),
      ])
    );

    expect(kept(within, "近期").map((line) => line[1])).toStrictEqual([
      "昨天保存的. 已被想起过 两次.",
      "今天保存的.",
      "今天保存的. 已被想起过 一次.",
    ]);
  });

  it("says of a memory that is nearly gone that it is, and of no other", async () => {
    const within = await open(SOME);

    expect(kept(within, "近期")[1]?.[1]).toBe(
      "快要消失了。 7 天前保存的. 还没有再次被想起."
    );
    expect(within.textContent?.split("快要消失了。")).toHaveLength(2);
    expect(within.querySelectorAll("[data-faint]")).toHaveLength(1);
  });

  it("shows what has changed when it asks again", async () => {
    const pages = new Map([["/api/memories", NONE]]);
    keep(pages);
    const within = await draw(<Memories />);
    await settle();
    pages.set("/api/memories", SOME);
    await comeRound();

    expect(part(within, "长久").textContent).toContain("2 / 32");
    expect(kept(within, "近期")).toHaveLength(2);
  });
});
