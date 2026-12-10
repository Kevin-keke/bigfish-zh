import { describe, expect, it } from "bun:test";

import { Diary } from "../../../src/client/panels/diary.tsx";
import { diaryOf } from "../../../src/server/diary.ts";
import type { Thought } from "../../../src/server/diary.ts";
import { newsOfMake } from "../../../src/server/makes.ts";
import { newsOfMention, newsOfPost } from "../../../src/server/x.ts";
import { labelAction } from "../../../src/world/actions.ts";
import type { Action } from "../../../src/world/actions.ts";
import { HOUR, MINUTE, dayStartAt } from "../../../src/world/clock.ts";
import type { DiaryEntry, DiaryPage } from "../../../src/world/pages.ts";
import type { WorldEvent } from "../../../src/world/world.ts";
import { asked, draw, press, serve, settle, withPage } from "../page.ts";
import {
  addressOf,
  button,
  keep,
  keepFailing,
  keepWaiting,
  refusing,
  said,
  sending,
} from "./almanac.ts";
import { comeRound, rounds, withRounds } from "./rounds.ts";

/**
 * Nine in the morning on Bigfish's clock, on a day in the middle of winter. A
 * day on the island begins at six.
 */
const NINE = dayStartAt(1_800_000_000_000) + 3 * HOUR;

/** A time that many minutes after nine. */
const past = (minutes: number): number => NINE + minutes * MINUTE;

/** Something Bigfish thought at the Cove, with what Bigfish did about it. */
const thought = (
  minutes: number,
  text: string,
  action: Action | null = null
): Thought => ({
  accepted: action === null ? null : 1,
  action: action === null ? null : labelAction(action),
  at: past(minutes),
  day: 3,
  energy: 0.1,
  heartbeat: minutes,
  mood: 0.5,
  place: "cove",
  text,
});

const THOUGHTS: readonly Thought[] = [
  thought(2, "A test thought on the tide.", {
    topic: "test tides",
    type: "browse",
  }),
  thought(4, "A test thought on a boat.", {
    type: "make",
    what: "a test boat",
  }),
  thought(7, "A plain test thought."),
];

const EVENTS: readonly WorldEvent[] = [
  { at: past(1), kind: "arrived", text: "A test of arriving." },
  {
    at: past(3),
    kind: "read",
    link: "https://www.example.com/test-tides",
    text: "A test of reading.",
  },
  newsOfMake(
    {
      id: 1,
      shows: "A test picture.",
      status: "done",
      title: "Test Boat",
      what: "a test boat",
    },
    past(5)
  ),
  { at: past(6), kind: "said", text: "A test of saying." },
  { at: past(8), kind: "gift", text: "A test of a gift." },
];

/** A day of the diary as the server sends it, on the third day there is. */
const dayOf = (day: number, entries: DiaryEntry[] = []): DiaryPage => ({
  day,
  entries,
  today: 3,
});

/** The day before yesterday, yesterday and today, each at its address. */
const THREE_DAYS: ReadonlyMap<string, DiaryPage> = new Map([
  ["/api/diary", dayOf(3, diaryOf(THOUGHTS, EVENTS))],
  [
    "/api/diary?day=2",
    dayOf(
      2,
      diaryOf(
        [thought(2, "A test thought from yesterday.")],
        [{ at: past(1), kind: "woke", text: "A test of waking yesterday." }]
      )
    ),
  ],
  ["/api/diary?day=1", dayOf(1)],
]);

/** Opens the diary on what the server keeps, once it has answered. */
const open = async (
  pages: ReadonlyMap<string, DiaryPage> = THREE_DAYS
): Promise<HTMLElement> => {
  keep(pages);
  const within = await draw(<Diary />);
  await settle();

  return within;
};

/** Presses a button by its words, and waits for what comes of it. */
const choose = async (within: HTMLElement, words: string): Promise<void> => {
  await press(button(within, words));
  await settle();
};

/** What each line of the day says after its time, from the top. */
const lines = (within: HTMLElement): string[][] =>
  [...within.querySelectorAll("li")].map((line) => said(line, "blockquote, p"));

/** The line of the day that has some words in it. */
const lineSaying = (within: HTMLElement, words: string): Element => {
  const found = [...within.querySelectorAll("li")].find((line) =>
    line.textContent?.includes(words)
  );

  if (found === undefined) {
    throw new Error(`No line of the day says “${words}”.`);
  }

  return found;
};

/** The small mark on a line, as it is drawn, or nothing for a line with none. */
const markOn = (within: HTMLElement, words: string): string | null =>
  lineSaying(within, words).querySelector("svg")?.innerHTML ?? null;

/** Which day is open, as the tab at the top of the page gives it. */
const dayOpen = (within: HTMLElement): string[] =>
  said(within, 'nav[aria-label="日期"] span');

/** The ways there are to another day. */
const turns = (within: HTMLElement): string[] =>
  said(within, 'nav[aria-label="日期"] button');

/** The tab of the day that is showing. */
const tabOpen = (within: HTMLElement): string[] =>
  said(within, 'button[aria-pressed="true"]');

withPage();

withRounds();

describe("the diary's page", () => {
  it("says it is opening until the server answers", async () => {
    keepWaiting();
    const within = await draw(<Diary />);

    expect(said(within, "output")).toStrictEqual(["正在打开日记…"]);
  });

  it("says the diary could not be reached when the server is in trouble", async () => {
    keepFailing();
    const within = await draw(<Diary />);
    await settle();

    expect(said(within, "output")).toStrictEqual([
      "无法读取日记。请稍后再试。",
    ]);
  });

  it("opens on today, at what Bigfish thought", async () => {
    const within = await open();

    expect(asked.map(addressOf)).toStrictEqual(["/api/diary"]);
    expect(dayOpen(within)).toStrictEqual(["今天"]);
    expect(tabOpen(within)).toStrictEqual(["想法"]);
    expect(said(within, "output")).toStrictEqual([]);
  });
});

describe("the thoughts of a day in the diary", () => {
  it("are what Bigfish thought, said, read and made, newest first", async () => {
    const within = await open();

    expect(lines(within).map(([first]) => first)).toStrictEqual([
      "“A plain test thought.”",
      "A test of saying.",
      "Bigfish made “Test Boat” at the workbench in 棚屋. A test picture. 在画廊里看看",
      "“A test thought on a boat.”",
      "A test of reading. 在 example.com 上阅读",
      "“A test thought on the tide.”",
    ]);
  });

  it("give a thought with how Bigfish felt and where Bigfish was", async () => {
    const within = await open();

    expect(lines(within)[0]).toStrictEqual([
      "“A plain test thought.”",
      "愉快，在海湾",
    ]);
  });

  it("say under a thought what it had Bigfish look up or make", async () => {
    const within = await open();

    expect(lines(within).map((line) => line[2])).toStrictEqual([
      undefined,
      undefined,
      undefined,
      "动手做了 “a test boat”",
      undefined,
      "坐下来查了 “test tides”",
    ]);
  });

  it("put the time on Bigfish's clock beside each line", async () => {
    const within = await open();
    const [newest] = within.querySelectorAll("time");

    expect(said(within, "time")).toStrictEqual([
      "9:07 am",
      "9:06 am",
      "9:05 am",
      "9:04 am",
      "9:03 am",
      "9:02 am",
    ]);
    expect(newest?.dateTime).toBe(new Date(past(7)).toISOString());
  });

  it("link what Bigfish read to where it is, apart from this site", async () => {
    const within = await open();
    const link = lineSaying(within, "A test of reading.").querySelector("a");

    expect(link?.textContent).toBe("在 example.com 上阅读");
    expect(link?.getAttribute("href")).toBe(
      "https://www.example.com/test-tides"
    );
    expect(link?.target).toBe("_blank");
    expect(link?.rel).toBe("noopener noreferrer nofollow");
  });

  it("link what Bigfish made to the gallery, on this site", async () => {
    const within = await open();
    const link = lineSaying(within, "Test Boat").querySelector("a");

    expect(link?.textContent).toBe("在画廊里看看");
    expect(link?.getAttribute("href")).toBe("/gallery");
    expect(link?.target).toBe("");
  });

  it("mark looking something up as they mark what was read", async () => {
    const within = await open();
    const lookedUp = markOn(within, "A test thought on the tide.");

    expect(lookedUp).not.toBeNull();
    expect(lookedUp).toBe(markOn(within, "A test of reading."));
  });

  it("mark setting to work as they mark what was made, and saying with a mark of its own", async () => {
    const within = await open();
    const worked = markOn(within, "A test thought on a boat.");
    const spoken = markOn(within, "A test of saying.");

    expect(worked).not.toBeNull();
    expect(worked).toBe(markOn(within, "Test Boat"));
    expect(worked).not.toBe(markOn(within, "A test of reading."));
    expect(spoken).not.toBeNull();
    expect(spoken).not.toBe(worked);
  });

  it("put no mark on a thought that led to nothing", async () => {
    const within = await open();

    expect(markOn(within, "A plain test thought.")).toBeNull();
  });
});

describe("the events of a day in the diary", () => {
  it("are everything that happened, newest first, and no thought", async () => {
    const within = await open();
    await choose(within, "事件");

    expect(lines(within)).toStrictEqual([
      ["A test of a gift."],
      ["A test of saying."],
      [
        "Bigfish made “Test Boat” at the workbench in 棚屋. A test picture. 在画廊里看看",
      ],
      ["A test of reading. 在 example.com 上阅读"],
      ["A test of arriving."],
    ]);
  });

  it("are a tab away, and the tab that is open says so", async () => {
    const within = await open();
    await choose(within, "事件");
    const events = tabOpen(within);
    await choose(within, "想法");

    expect(events).toStrictEqual(["事件"]);
    expect(tabOpen(within)).toStrictEqual(["想法"]);
  });

  it("carry a mark only where they came of an idea of Bigfish's", async () => {
    const within = await open();
    await choose(within, "事件");

    expect(markOn(within, "A test of a gift.")).toBeNull();
    expect(markOn(within, "A test of arriving.")).toBeNull();
    expect(markOn(within, "A test of saying.")).not.toBeNull();
    expect(markOn(within, "A test of reading.")).not.toBeNull();
    expect(markOn(within, "Test Boat")).not.toBeNull();
  });

  it("stay open when the day is turned", async () => {
    const within = await open();
    await choose(within, "事件");
    await choose(within, "前一天");

    expect(tabOpen(within)).toStrictEqual(["事件"]);
    expect(lines(within)).toStrictEqual([["A test of waking yesterday."]]);
  });
});

describe("what is written on X, in the diary", () => {
  const ON_X: ReadonlyMap<string, DiaryPage> = new Map([
    [
      "/api/diary",
      dayOf(
        3,
        diaryOf(
          [],
          [
            newsOfMention(
              { handle: "sam", text: "A test of writing to Bigfish." },
              past(1)
            ),
            newsOfPost(
              { handle: "sam", post: "9001", text: "A test of answering." },
              past(2)
            ),
            newsOfPost({ handle: null, post: null, text: "Unsent." }, past(3)),
          ]
        )
      ),
    ],
  ]);

  it("is among the events, each with a mark, and a post with where to read it", async () => {
    const within = await open(ON_X);
    await choose(within, "事件");
    const written = markOn(within, "wrote to Bigfish");
    const answered = markOn(within, "answered @sam");

    expect(lines(within)).toStrictEqual([
      ["The phone could not send what Bigfish wrote for X."],
      ["Bigfish answered @sam on X: “A test of answering.” 在 x.com 上阅读"],
      ["@sam wrote to Bigfish on X: “A test of writing to Bigfish.”"],
    ]);
    expect(written).not.toBeNull();
    expect(answered).not.toBeNull();
    expect(written).not.toBe(answered);
  });

  it("has what Bigfish wrote there among the thoughts, and not what was written to Bigfish", async () => {
    const within = await open(ON_X);

    expect(lines(within)).toStrictEqual([
      ["The phone could not send what Bigfish wrote for X."],
      ["Bigfish answered @sam on X: “A test of answering.” 在 x.com 上阅读"],
    ]);
  });
});

describe("a day of the diary with nothing in it", () => {
  it("says no thoughts were written down", async () => {
    const within = await open(new Map([["/api/diary", dayOf(3)]]));

    expect(said(within, "li")).toStrictEqual([]);
    expect(within.textContent).toContain("这一天没有写下任何想法。");
  });

  it("says nothing was written down, under the events", async () => {
    const within = await open(new Map([["/api/diary", dayOf(3)]]));
    await choose(within, "事件");

    expect(said(within, "li")).toStrictEqual([]);
    expect(within.textContent).toContain("这一天没有写下任何事。");
  });

  it("says so of the thoughts alone on a day when things only happened", async () => {
    const arrived: WorldEvent = {
      at: past(1),
      kind: "arrived",
      text: "A test of arriving.",
    };

    const within = await open(
      new Map([["/api/diary", dayOf(3, diaryOf([], [arrived]))]])
    );

    const thoughts = within.textContent;
    await choose(within, "事件");

    expect(thoughts).toContain("这一天没有写下任何想法。");
    expect(lines(within)).toStrictEqual([["A test of arriving."]]);
  });
});

describe("the days of the diary", () => {
  it("have a day before today and none after it", async () => {
    const within = await open();

    expect(turns(within)).toStrictEqual(["前一天"]);
  });

  it("have neither on the first day there is", async () => {
    const first: DiaryPage = { day: 1, entries: [], today: 1 };
    const within = await open(new Map([["/api/diary", first]]));

    expect(dayOpen(within)).toStrictEqual(["今天"]);
    expect(turns(within)).toStrictEqual([]);
  });

  it("are turned back one at a time, and counted from today", async () => {
    const within = await open();
    await choose(within, "前一天");
    const yesterday = [...dayOpen(within), ...turns(within)];
    await choose(within, "前一天");

    expect(yesterday).toStrictEqual(["昨天", "前一天", "后一天"]);
    expect([...dayOpen(within), ...turns(within)]).toStrictEqual([
      "2 天前",
      "后一天",
    ]);
    expect(asked.map(addressOf)).toStrictEqual([
      "/api/diary",
      "/api/diary?day=2",
      "/api/diary?day=1",
    ]);
  });

  it("show what was written on the day turned to", async () => {
    const within = await open();
    await choose(within, "前一天");

    expect(lines(within)).toStrictEqual([
      ["“A test thought from yesterday.”", "愉快，在海湾"],
    ]);
  });

  it("are turned forward again, and today is asked for as today", async () => {
    const within = await open();
    await choose(within, "前一天");
    await choose(within, "前一天");
    await choose(within, "后一天");
    const yesterday = dayOpen(within);
    await choose(within, "后一天");

    expect(yesterday).toStrictEqual(["昨天"]);
    expect(dayOpen(within)).toStrictEqual(["今天"]);
    expect(asked.map(addressOf).slice(3)).toStrictEqual([
      "/api/diary?day=2",
      "/api/diary",
    ]);
  });

  it("say when there is no such day, and offer the way back to today", async () => {
    const within = await open(new Map([["/api/diary", dayOf(3)]]));
    await choose(within, "前一天");
    const lost = said(within, "output");
    await choose(within, "回到今天。");

    expect(lost).toStrictEqual(["还没有这一天。 回到今天。"]);
    expect(said(within, "output")).toStrictEqual([]);
    expect(dayOpen(within)).toStrictEqual(["今天"]);
    expect(asked.map(addressOf)).toStrictEqual([
      "/api/diary",
      "/api/diary?day=2",
      "/api/diary",
    ]);
  });
});

/** A server that has today's page, and trouble with every other day's. */
const keepOnlyToday = (): void => {
  serve((request) =>
    addressOf(request) === "/api/diary" ? sending(dayOf(3)) : refusing(500)
  );
};

describe("a day of the diary that could not be reached", () => {
  it("is said to be out of reach, and today is not shown in its place", async () => {
    keepOnlyToday();
    const within = await draw(<Diary />);
    await settle();
    await choose(within, "前一天");

    expect(said(within, "output")).toStrictEqual([
      "那一天无法读取。 回到今天。",
    ]);
    expect(dayOpen(within)).toStrictEqual([]);
  });

  it("leaves the way back to today, which is kept up to date again", async () => {
    keepOnlyToday();
    const within = await draw(<Diary />);
    await settle();
    await choose(within, "前一天");
    const stopped = rounds();
    await choose(within, "回到今天。");

    expect(stopped).toStrictEqual([]);
    expect(said(within, "output")).toStrictEqual([]);
    expect(dayOpen(within)).toStrictEqual(["今天"]);
    expect(rounds()).toStrictEqual([15_000]);
  });
});

describe("keeping the diary's page up to date", () => {
  it("asks for what is new today every quarter of a minute", async () => {
    const within = await open();
    const every = rounds();
    await comeRound();

    expect(every).toStrictEqual([15_000]);
    expect(asked.map(addressOf)).toStrictEqual(["/api/diary", "/api/diary"]);
    expect(dayOpen(within)).toStrictEqual(["今天"]);
  });

  it("shows what has been written since", async () => {
    const pages = new Map([["/api/diary", dayOf(3)]]);
    const within = await open(pages);
    pages.set(
      "/api/diary",
      dayOf(3, diaryOf([thought(9, "A test thought since.")], []))
    );
    await comeRound();

    expect(lines(within)).toStrictEqual([
      ["“A test thought since.”", "愉快，在海湾"],
    ]);
  });

  it("does not go on asking for a day that is over", async () => {
    const within = await open();
    await choose(within, "前一天");

    expect(rounds()).toStrictEqual([]);
  });

  it("goes on asking again once today is turned back to", async () => {
    const within = await open();
    await choose(within, "前一天");
    await choose(within, "后一天");

    expect(rounds()).toStrictEqual([15_000]);
  });
});
