import { describe, expect, it } from "bun:test";

import { REFUSALS } from "../../../src/client/gifts/words.ts";
import { Gifts } from "../../../src/client/panels/gifts.tsx";
import { keptView, ownView } from "../../../src/server/gifts.ts";
import { DAY_MS } from "../../../src/world/clock.ts";
import { TOKEN_FIELD } from "../../../src/world/gifts.ts";
import type {
  GiftAnswer,
  GiftsPage,
  OwnGift,
  OwnGiftsPage,
} from "../../../src/world/pages.ts";
import { createWorld } from "../../../src/world/world.ts";
import { asked, draw, press, serve, settle, type, withPage } from "../page.ts";
import {
  addressOf,
  button,
  keep,
  keepFailing,
  keepWaiting,
  named,
  never,
  part,
  refusing,
  said,
  sending,
} from "./almanac.ts";
import { PROOF, withPerson } from "./person.ts";
import { comeRound, rounds, withRounds } from "./rounds.ts";

const BORN = 1_800_000_000_000;

const { creature } = createWorld(7, BORN);

/** Where the page asks for what anyone may see, when it is first opened. */
const SHELF = "/api/gifts?left=0";

/** Where it asks for the visitor's own gifts, when it is first opened. */
const MINE = "/api/gifts/mine?left=0";

/** Gifts are open, the letterbox is empty and Bigfish has kept nothing. */
const OPEN: GiftsPage = {
  kept: [],
  open: true,
  siteKey: "a-test-site-key",
  waiting: 0,
};

/** A note and a picture that Bigfish kept, the newer first. */
const KEPT: GiftsPage = {
  ...OPEN,
  kept: [
    keptView(
      {
        caption: "A test caption.",
        id: "kept-picture",
        kind: "picture",
        name: "a visitor",
        note: null,
        place: "cove",
        told_at: BORN + DAY_MS,
      },
      creature
    ),
    keptView(
      {
        caption: null,
        id: "kept-note",
        kind: "note",
        name: "Sam",
        note: "A test note that was kept.",
        place: "hollow",
        told_at: BORN,
      },
      creature
    ),
  ],
  waiting: 2,
};

/** A note of the visitor's own that is still in the letterbox. */
const WAITING: OwnGift = ownView({
  id: "own-note",
  kind: "note",
  outcome: null,
  place: "hollow",
  real_at: 2,
  told_at: null,
});

/** A picture of the visitor's own that Bigfish has kept, and said so. */
const TOLD: OwnGift = ownView({
  id: "own-picture",
  kind: "picture",
  outcome: "kept",
  place: "hollow",
  real_at: 1,
  told_at: 3,
});

/** A visitor who has left nothing, and may leave one thing more today. */
const NOTHING_YET: OwnGiftsPage = { gifts: [], left: 1 };

/** Opens the page on what the server keeps, once it has answered twice. */
const open = async (
  shelf: GiftsPage,
  mine: OwnGiftsPage = NOTHING_YET
): Promise<HTMLElement> => {
  keep(
    new Map<string, GiftsPage | OwnGiftsPage>([
      [SHELF, shelf],
      [MINE, mine],
    ])
  );
  const within = await draw(<Gifts />);
  await settle();

  return within;
};

/**
 * Opens the page on a server that answers with what anyone may see, and
 * answers for the visitor's own gifts as it is told to.
 */
const openWithOwn = async (
  own: () => Response | Promise<Response>
): Promise<HTMLElement> => {
  serve((request) => (addressOf(request) === MINE ? own() : sending(OPEN)));
  const within = await draw(<Gifts />);
  await settle();

  return within;
};

/** What is said where something is left, under its heading. */
const door = (within: HTMLElement): string[] =>
  said(part(within, "留下点什么"), ":scope > p");

/** Whether the form to leave something with is on the page. */
const hasForm = (within: HTMLElement): boolean =>
  within.querySelector("form") !== null;

/** The field of the form that goes by a label. */
const field = (within: HTMLElement, label: string): HTMLTextAreaElement => {
  const labelled = [...within.querySelectorAll("label")].find(
    (each) => each.textContent === label
  );

  const found = named(labelled?.htmlFor ?? null);

  if (!(found instanceof HTMLTextAreaElement)) {
    throw new TypeError(`No field to write in is labelled “${label}”.`);
  }

  return found;
};

/**
 * Opens the page on a server that takes what is left with it, writes a note
 * and leaves it, and waits for what comes of that.
 */
const leaveNote = async (): Promise<HTMLElement> => {
  const left: OwnGift[] = [];

  serve((request) => {
    if (request.method === "POST") {
      left.push(WAITING);

      return sending({ gift: WAITING, ok: true } satisfies GiftAnswer);
    }

    return sending(
      addressOf(request).startsWith("/api/gifts/mine")
        ? { gifts: left, left: 1 - left.length }
        : { ...OPEN, waiting: left.length }
    );
  });

  const within = await draw(<Gifts />);
  await settle();
  await type(field(within, "你的纸条"), "A test note.");
  await press(button(within, "留在岛上"));
  await settle();

  return within;
};

withPage();

withRounds();

withPerson();

describe("the gifts' page", () => {
  it("says it is looking until the server answers", async () => {
    keepWaiting();
    const within = await draw(<Gifts />);

    expect(said(within, "output")).toStrictEqual(["正在查看…"]);
    expect(asked.map(addressOf)).toStrictEqual([SHELF]);
  });

  it("says the island could not be reached when the server is in trouble", async () => {
    keepFailing();
    const within = await draw(<Gifts />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上小岛。请稍后再试。",
    ]);
  });

  it("says the same when the server has no such page", async () => {
    keep(new Map());
    const within = await draw(<Gifts />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法联系上小岛。请稍后再试。",
    ]);
  });

  it("asks for what anyone may see, and then for the visitor's own gifts", async () => {
    await open(OPEN);

    expect(asked.map(addressOf)).toStrictEqual([SHELF, MINE]);
  });

  it("has a part to leave something at, the visitor's own gifts and what Bigfish has kept", async () => {
    const within = await open(OPEN);

    expect(said(within, "h3")).toStrictEqual([
      "留下点什么",
      "你的礼物",
      "Bigfish 留了些什么",
    ]);
    expect(within.querySelectorAll("hr")).toHaveLength(1);
  });

  it("asks for both again every half a minute", async () => {
    await open(OPEN);
    const every = rounds();
    await comeRound();

    expect(every).toStrictEqual([30_000, 30_000]);
    expect(asked.map(addressOf).toSorted()).toStrictEqual([
      MINE,
      MINE,
      SHELF,
      SHELF,
    ]);
  });
});

describe("where something is left for Bigfish", () => {
  it("has the form for a visitor who may leave something today", async () => {
    const within = await open(OPEN);

    expect(hasForm(within)).toBeTruthy();
    expect(door(within)).toStrictEqual([]);
    expect(button(within, "留在岛上").type).toBe("submit");
  });

  it("says Bigfish is not taking gifts when they are closed, and has no form", async () => {
    const within = await open({ ...OPEN, open: false, siteKey: null });

    expect(door(within)).toStrictEqual([REFUSALS.closed]);
    expect(hasForm(within)).toBeFalsy();
  });

  it("says the same when there is no way to check that a visitor is a person", async () => {
    const within = await open({ ...OPEN, siteKey: null });

    expect(door(within)).toStrictEqual([REFUSALS.closed]);
    expect(hasForm(within)).toBeFalsy();
  });

  it("holds the form back until it is known whether the visitor may leave anything", async () => {
    const within = await openWithOwn(never);

    expect(hasForm(within)).toBeFalsy();
    expect(door(within)).toStrictEqual([]);
  });

  it("says that is all for today to a visitor who has left all they may", async () => {
    const within = await open(OPEN, { gifts: [WAITING], left: 0 });

    expect(door(within)).toStrictEqual([REFUSALS.limit]);
    expect(said(part(within, "留下点什么"), "output")).toStrictEqual([]);
    expect(hasForm(within)).toBeFalsy();
  });

  it("has the form all the same when the visitor's own gifts cannot be reached", async () => {
    const within = await openWithOwn(() => refusing(500));

    expect(hasForm(within)).toBeTruthy();
    expect(door(within)).toStrictEqual([]);
  });
});

describe("a visitor's own gifts", () => {
  it("are being looked up, and uncounted, until the server has answered", async () => {
    const within = await openWithOwn(never);

    expect(said(part(within, "你的礼物"), "p, span")).toStrictEqual([
      "正在查看\u2026",
    ]);
  });

  it("are not said to be none when they could not be looked up", async () => {
    const within = await openWithOwn(() => refusing(500));

    expect(said(part(within, "你的礼物"), "p, span")).toStrictEqual([
      "你留下的东西现在无法查看。",
    ]);
  });

  it("are not counted towards the day while Bigfish is not taking gifts", async () => {
    const within = await open({ ...OPEN, open: false, siteKey: null });

    expect(said(part(within, "你的礼物"), "p")).toStrictEqual([
      "你还没有留下任何东西。",
    ]);
    expect(part(within, "你的礼物").textContent).not.toContain("today");
  });

  it("are none for a visitor who has left nothing, with how many they may leave", async () => {
    const within = await open(OPEN);

    expect(said(part(within, "你的礼物"), "p")).toStrictEqual([
      "你还没有留下任何东西。",
    ]);
    expect(part(within, "你的礼物").textContent).toContain("今天还能留一件");
  });

  it("are listed with what has become of each", async () => {
    const within = await open(OPEN, { gifts: [WAITING, TOLD], left: 0 });

    expect(said(part(within, "你的礼物"), "li")).toStrictEqual([
      "一张纸条. 它被放进了洼地的邮箱。Bigfish 还没有看过它。",
      "一张图片. Bigfish 把它留了下来。",
    ]);
    expect(part(within, "你的礼物").textContent).toContain("今天没有了");
    expect(part(within, "你的礼物").textContent).not.toContain(
      "你还没有留下任何东西。"
    );
  });
});

describe("what Bigfish has kept of the gifts", () => {
  it("is nothing yet, under a line on the empty letterbox", async () => {
    const within = await open(OPEN);

    expect(said(part(within, "Bigfish 留了些什么"), "p")).toStrictEqual([
      "邮箱现在是空的。",
      "Bigfish 还没有留下任何东西。",
    ]);
  });

  it("comes under a line on how many gifts are waiting", async () => {
    const within = await open(KEPT);

    expect(said(part(within, "Bigfish 留了些什么"), "p")[0]).toBe(
      "邮箱里有 2 件礼物，正等着 Bigfish 来看。"
    );
    expect(part(within, "Bigfish 留了些什么").textContent).not.toContain(
      "Bigfish 还没有留下任何东西。"
    );
  });

  it("shows a note in quotation marks, with who left it and where it was found", async () => {
    const within = await open(KEPT);
    const [, note] = part(within, "Bigfish 留了些什么").querySelectorAll("li");

    expect(said(note ?? within, "blockquote, p")).toStrictEqual([
      "“A test note that was kept.”",
      "来自 Sam，在洼地被找到",
    ]);
    expect(note?.querySelector("img")).toBeNull();
  });

  it("shows a picture with the line that says what is in it", async () => {
    const within = await open(KEPT);

    const [picture] = part(within, "Bigfish 留了些什么").querySelectorAll("li");

    const shown = picture?.querySelector("img");

    expect(shown?.getAttribute("src")).toBe("/api/gifts/kept-picture.jpg");
    expect(shown?.getAttribute("alt")).toBe("");
    expect(said(picture ?? within, "blockquote, p")).toStrictEqual([
      "A test caption.",
      "来自 a visitor，在海湾被找到",
    ]);
  });
});

describe("leaving a note for Bigfish", () => {
  it("sends it to the server with the proof that the visitor is a person", async () => {
    await leaveNote();
    const posted = asked.filter((request) => request.method === "POST");
    const form = await posted[0]?.formData();

    expect(posted.map(addressOf)).toStrictEqual(["/api/gifts"]);
    expect(form?.get("kind")).toBe("note");
    expect(form?.get("note")).toBe("A test note.");
    expect(form?.get(TOKEN_FIELD)).toBe(PROOF);
  });

  it("asks afresh for what anyone may see and for the visitor's own gifts", async () => {
    await leaveNote();

    expect(asked.map(addressOf).slice(0, 3)).toStrictEqual([
      SHELF,
      MINE,
      "/api/gifts",
    ]);
    expect(asked.map(addressOf).slice(3).toSorted()).toStrictEqual([
      "/api/gifts/mine?left=1",
      "/api/gifts?left=1",
    ]);
  });

  it("goes on saying where the note is, once the form has given way to the day's limit", async () => {
    const within = await leaveNote();

    expect(hasForm(within)).toBeFalsy();
    expect(said(part(within, "留下点什么"), "output")).toStrictEqual([
      "一张纸条已经放进洼地的邮箱。Bigfish 下次回家醒来时会看。",
    ]);
    expect(door(within)).toStrictEqual([REFUSALS.limit]);
  });

  it("keeps the page as it was when the island cannot be asked afresh", async () => {
    let taken = false;

    serve((request) => {
      if (request.method === "POST") {
        taken = true;

        return sending({ gift: WAITING, ok: true } satisfies GiftAnswer);
      }

      if (taken) {
        return refusing(500);
      }

      return sending(
        addressOf(request) === MINE ? NOTHING_YET : { ...OPEN, waiting: 0 }
      );
    });

    const within = await draw(<Gifts />);
    await settle();
    await type(field(within, "你的纸条"), "A test note.");
    await press(button(within, "留在岛上"));
    await settle();

    expect(asked.map(addressOf).slice(3).toSorted()).toStrictEqual([
      "/api/gifts/mine?left=1",
      "/api/gifts?left=1",
    ]);
    expect(said(within, "form output")).toStrictEqual([
      "一张纸条已经放进洼地的邮箱。Bigfish 下次回家醒来时会看。",
    ]);
    expect(said(part(within, "Bigfish 留了些什么"), "p")[0]).toBe(
      "邮箱现在是空的。"
    );
  });

  it("shows the note among the visitor's own gifts, and in the letterbox", async () => {
    const within = await leaveNote();

    expect(said(part(within, "你的礼物"), "li")).toStrictEqual([
      "一张纸条. 它被放进了洼地的邮箱。Bigfish 还没有看过它。",
    ]);
    expect(part(within, "你的礼物").textContent).toContain("今天没有了");
    expect(said(part(within, "Bigfish 留了些什么"), "p")[0]).toBe(
      "邮箱里有一件礼物，正等着 Bigfish 来看。"
    );
  });
});
