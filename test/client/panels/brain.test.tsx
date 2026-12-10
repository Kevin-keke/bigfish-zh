import { describe, expect, it } from "bun:test";

import { Brain } from "../../../src/client/panels/brain.tsx";
import type { BrainPage } from "../../../src/world/pages.ts";
import { asked, draw, settle, withPage } from "../page.ts";
import {
  addressOf,
  keep,
  keepFailing,
  keepWaiting,
  part,
  said,
} from "./almanac.ts";
import { rounds, withRounds } from "./rounds.ts";

/** A Bigfish that has added nothing yet to who it began as. */
const NEW: BrainPage = {
  curious: [],
  persona: "A test persona, which no page shows.",
  skills: [],
  traits: [],
  views: [],
  wonders: [],
};

/** A Bigfish some days on, with something under every heading. */
const GROWN: BrainPage = {
  ...NEW,
  curious: [
    { lasting: true, subject: "test tides" },
    { lasting: false, subject: "test kites" },
    { lasting: true, subject: "test frogs" },
    { lasting: false, subject: "test moss" },
  ],
  skills: [
    { madeOn: 2, text: "A first test skill." },
    { madeOn: 4, text: "A second test skill." },
  ],
  traits: [{ madeOn: 3, text: "A test trait." }],
  views: [
    {
      about: "A settled test question?",
      heldSince: 5,
      text: "A settled test view.",
    },
  ],
  wonders: [
    {
      askedOn: 2,
      stage: "leaning",
      text: "A leaning test question?",
      view: "A test view so far.",
    },
    {
      askedOn: 3,
      stage: "carried",
      text: "A carried test question?",
      view: null,
    },
    {
      askedOn: 4,
      stage: "passing",
      text: "A passing test question?",
      view: null,
    },
  ],
};

const HEADINGS = [
  "Bigfish 变成了什么",
  "Bigfish 琢磨出了什么",
  "Bigfish 好奇的事",
  "Bigfish 感到困惑的事",
  "Bigfish 逐渐形成的看法",
] as const;

/** Opens the page on a Bigfish, once the server has answered. */
const open = async (page: BrainPage): Promise<HTMLElement> => {
  keep(new Map([["/api/brain", page]]));
  const within = await draw(<Brain />);
  await settle();

  return within;
};

/** What each line of a list says, part by part: found by a heading. */
const listed = (within: HTMLElement, heading: string): string[][] =>
  [...part(within, heading).querySelectorAll("li")].map((line) =>
    line.children.length === 0 ? [line.textContent ?? ""] : said(line, "span")
  );

withPage();

withRounds();

describe("the page on who Bigfish is", () => {
  it("says it is thinking until the server answers", async () => {
    keepWaiting();
    const within = await draw(<Brain />);

    expect(said(within, "output")).toStrictEqual(["思考中…"]);
    expect(said(within, "h3")).toStrictEqual([]);
  });

  it("asks the server who Bigfish is, once and no more", async () => {
    await open(NEW);

    expect(asked.map(addressOf)).toStrictEqual(["/api/brain"]);
    expect(rounds()).toStrictEqual([]);
  });

  it("says Bigfish could not be reached when the server is in trouble", async () => {
    keepFailing();
    const within = await draw(<Brain />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上 Bigfish。请稍后再试。",
    ]);
  });

  it("says the same when the server has no such page", async () => {
    keep(new Map());
    const within = await draw(<Brain />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上 Bigfish。请稍后再试。",
    ]);
  });

  it("has five parts, each under a heading of its own", async () => {
    const within = await open(NEW);

    expect(said(within, "h3")).toStrictEqual([...HEADINGS]);
    expect(said(within, "output")).toStrictEqual([]);
  });

  it("says of each part of a new Bigfish that there is nothing there yet", async () => {
    const within = await open(NEW);

    expect(
      HEADINGS.map((heading) => said(part(within, heading), "p"))
    ).toStrictEqual([
      ["Bigfish 还没有改变。它一点一点地慢慢发生。"],
      ["Bigfish 还没有琢磨出什么。"],
      ["还没有什么引起 Bigfish 的兴趣。"],
      ["Bigfish 还没有对什么感到困惑。"],
      ["还没有什么沉淀下来。一个看法得先经得起一些日子。"],
    ]);
  });

  it("lists what Bigfish has become and what Bigfish has worked out", async () => {
    const within = await open(GROWN);

    expect(listed(within, "Bigfish 变成了什么")).toStrictEqual([
      ["A test trait."],
    ]);
    expect(listed(within, "Bigfish 琢磨出了什么")).toStrictEqual([
      ["A first test skill."],
      ["A second test skill."],
    ]);
  });

  it("tells what Bigfish keeps coming back to from what is only lately", async () => {
    const within = await open(GROWN);

    expect(said(part(within, "Bigfish 好奇的事"), "p")).toStrictEqual([
      "念念不忘：test tides, test frogs",
      "最近：test kites, test moss",
    ]);
  });

  it("leaves out the line for what Bigfish keeps coming back to when there is none", async () => {
    const within = await open({
      ...NEW,
      curious: [{ lasting: false, subject: "test kites" }],
    });

    expect(said(part(within, "Bigfish 好奇的事"), "p")).toStrictEqual([
      "最近：test kites",
    ]);
  });

  it("leaves out the line for lately when all of it has lasted", async () => {
    const within = await open({
      ...NEW,
      curious: [{ lasting: true, subject: "test tides" }],
    });

    expect(said(part(within, "Bigfish 好奇的事"), "p")).toStrictEqual([
      "念念不忘：test tides",
    ]);
  });

  it("says how far along each question is, with what Bigfish thinks so far", async () => {
    const within = await open(GROWN);

    expect(listed(within, "Bigfish 感到困惑的事")).toStrictEqual([
      ["A leaning test question?", "有所倾向: A test view so far."],
      ["A carried test question?", "念念不忘"],
      ["A passing test question?", "问过一次"],
    ]);
  });

  it("gives each thing Bigfish has come to think with the question it began as", async () => {
    const within = await open(GROWN);

    expect(listed(within, "Bigfish 逐渐形成的看法")).toStrictEqual([
      ["A settled test view.", "最初是：A settled test question?"],
    ]);
  });

  it("does not show the persona Bigfish began with", async () => {
    const within = await open(GROWN);

    expect(within.textContent).not.toContain(GROWN.persona);
    expect(within.textContent).toContain("这些都不是别人替 Bigfish 写的。");
  });
});
