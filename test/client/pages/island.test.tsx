import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  spyOn,
} from "bun:test";

import { act } from "react";

import { PANEL_COVERS } from "../../../src/client/hud/use-beside.ts";
import type { Island as IslandPage } from "../../../src/client/pages/island.tsx";
import { PANELS, hrefFor } from "../../../src/client/routes.ts";
import type { PanelId } from "../../../src/client/routes.ts";
import { SITE } from "../../../src/client/shell.tsx";
import { MINUTE, formatClock } from "../../../src/world/clock.ts";
import { advanceCreature } from "../../../src/world/creature.ts";
import {
  describeDoing,
  describeWaking,
  describeWeather,
} from "../../../src/world/describe.ts";
import { walkDuration } from "../../../src/world/landmarks.ts";
import { findRoute } from "../../../src/world/map.ts";
import type { ViewerState } from "../../../src/world/viewer.ts";
import { weatherAt } from "../../../src/world/weather.ts";
import { closeLine, openLine } from "../agent-stand-in.ts";
import { asked, draw, key, press, serve, settle, withPage } from "../page.ts";
import { handed } from "../scene-stand-in.tsx";
import type { Handed } from "../scene-stand-in.tsx";
import { find, seek, wordsOf } from "./find.ts";
import { MORNING, doing, found, worldAt } from "./world.ts";

/** A little longer than a thought takes to fade once it is no longer up. */
const FADED = 340;

const LOOKING = "Looking for Bigfish…";
const LOST = "Lost touch with the island. Trying again.";
const TROUBLE = "This page could not be shown just now. Try again.";

/** The ways to things on the page, as a visitor would pick them out. */
const MENU = 'nav[aria-label="更多关于 Bigfish"]';
const SWITCH = 'button[aria-label="只看小岛"]';
const CODE = 'a[aria-label="Bigfish 的 GitHub，在新标签页打开"]';
const NOTE = '[aria-labelledby="welcome-title"]';
const PAGE = "dialog";

/** What each page of the almanac is called at its head. */
const NAMES: Readonly<Record<PanelId, string>> = {
  brain: "Bigfish 是谁",
  diary: "日记",
  gallery: "画廊",
  gifts: "礼物",
  memories: "记忆",
};

/** The name on the round button for each page, and which page it is. */
const WAYS = PANELS.map(({ id, label }) => [label, id] as const);

/** The island's page, which is loaded once the stand-ins are there. */
let Island: typeof IslandPage;

/** The world most of the tests show: Bigfish pottering about at home. */
const world = worldAt(MORNING);

/** The same with Bigfish asleep, and twenty minutes of the sleep to go. */
const asleep = doing(world, {
  endsAt: MORNING + 20 * MINUTE,
  kind: "sleeping",
  placeId: "hollow",
  startedAt: MORNING - 10 * MINUTE,
});

/** No page of the almanac can be had: each says so in place of itself. */
const outOfReach = (): Response => new Response(null, { status: 503 });

/** The part of the island's API a request was for. */
const pathOf = (request: Request): string => new URL(request.url).pathname;

/** What the scene was handed last. */
const scene = (): Handed => {
  const last = handed.at(-1);

  if (last === undefined) {
    throw new Error("The scene has not been drawn.");
  }

  return last;
};

/** The words in each bubble the scene was last handed to hold over Bigfish. */
const bubblesOver = async (): Promise<string[]> => {
  const over = await draw(scene().overhead);

  return [...over.querySelectorAll("blockquote")].map(wordsOf);
};

/** Opens the island at the address of a panel, or at its own. */
const open = async (opened: PanelId | null = null): Promise<void> => {
  history.replaceState(null, "", hrefFor(opened));
  await draw(<Island opened={opened} />);
};

/** Opens the island, and has it found: the world and its clock arrive. */
const visit = async (
  state: ViewerState,
  opened: PanelId | null = null
): Promise<void> => {
  await open(opened);
  await found(state);
};

/** Has the visitor be one who came before, and put the note away then. */
const beenBefore = async (): Promise<void> => {
  const on = await draw(<Island opened={null} />);
  await found(world);
  await press(find("button", "去看 Bigfish"));
  await draw(null, on);
  handed.length = 0;
};

/** Presses the round button for a page of the almanac, by its name. */
const pressWay = async (label: string): Promise<void> => {
  await press(find(`${MENU} a[aria-label="${label}"]`));
};

/** Goes a page back or forward, as the browser's own buttons do. */
const go = async (way: "back" | "forward"): Promise<void> => {
  await act(() => {
    history[way]();
  });
};

/** A screen too narrow for anything to be beside the island: a phone's. */
const phone = (): EventTarget =>
  Object.assign(new EventTarget(), { matches: false });

/** What the window answers about its width with, to put back after a test. */
let wide: PropertyDescriptor | undefined;

const narrow = (): void => {
  wide = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: phone,
  });
};

/** Keeps what React says of a page that could not be drawn off the screen. */
const hush = () => spyOn(console, "error").mockReturnValue(undefined);

let hushed: ReturnType<typeof hush> | undefined;

withPage();

beforeAll(async () => {
  ({ Island } = await import("../../../src/client/pages/island.tsx"));
});

beforeEach(() => {
  serve(outOfReach);
});

afterEach(() => {
  handed.length = 0;
  localStorage.clear();
  history.replaceState(null, "", "/");
  document.title = "";
  hushed?.mockRestore();
  hushed = undefined;

  if (wide) {
    Object.defineProperty(globalThis, "matchMedia", wide);
    wide = undefined;
  }
});

describe("the island before Bigfish is found", () => {
  it("says it is looking for Bigfish until the world and its clock arrive", async () => {
    await open();
    const looking = seek("output", LOOKING);
    const drawn = handed.length;
    await found(world);

    expect(wordsOf(find("h1"))).toBe(SITE);
    expect(looking).not.toBeNull();
    expect(drawn).toBe(0);
    expect(seek("output", LOOKING)).toBeNull();
    expect(scene().state).toBe(world);
  });

  it("has the ways to the almanac already, with nothing known to be in the letterbox", async () => {
    await open();

    expect(find(`${MENU} a[aria-label="礼物"]`).getAttribute("href")).toBe(
      "/gifts"
    );
    expect(document.title).toBe(SITE);
  });
});

describe("the island with Bigfish on it", () => {
  beforeEach(beenBefore);

  it("hands the scene the world, the island's clock and the place Bigfish is at", async () => {
    await visit(world);
    const { activePlace, covered, getNow, overhead, state, whole } = scene();
    const now = getNow();

    expect(state).toBe(world);
    expect(activePlace).toBe("hollow");
    expect(now - MORNING).toBeLessThan(MINUTE);
    expect([covered, overhead, whole]).toStrictEqual([0, null, true]);
  });

  it("picks out the place a walk is headed for", async () => {
    const route = findRoute("hollow", "cove");

    const walking = doing(world, {
      endsAt: MORNING + walkDuration({ route }),
      kind: "walking",
      placeId: "hollow",
      route,
      startedAt: MORNING,
    });

    await visit(walking);

    expect(scene().activePlace).toBe("cove");
    expect(seek("p", describeDoing(walking.creature.activity))).not.toBeNull();
  });

  it("lays the time, the weather and what Bigfish is doing along the top", async () => {
    const weather = describeWeather(weatherAt(MORNING, world.seed));
    await visit(world);

    expect(
      seek("p", `岛上的时间是 ${formatClock(MORNING)}。天气是${weather}。`)
    ).not.toBeNull();
    expect(seek("p", describeDoing(world.creature.activity))).not.toBeNull();
    expect(find('button[aria-label="声音"]').getAttribute("aria-pressed")).toBe(
      "false"
    );
  });

  it("lays a ring for each need and each feeling along the bottom", async () => {
    await visit(world);

    expect(
      document.querySelectorAll('ul[aria-label="需求"] meter')
    ).toHaveLength(5);
    expect(
      [...document.querySelectorAll('ul[aria-label="感受"] meter')].map(
        (ring) => ring.getAttribute("aria-label")
      )
    ).toStrictEqual(["心情", "精力"]);
  });

  it("has the scene hold up what Bigfish is thinking, and under it what Bigfish said", async () => {
    await visit({
      ...world,
      said: { at: MORNING, text: "A test word." },
      thought: "A test thought.",
    });

    expect(await bubblesOver()).toStrictEqual([
      "A test thought.",
      "“A test word.”",
    ]);
  });

  it("holds up what Bigfish said on a turn with no thought", async () => {
    await visit({ ...world, said: { at: MORNING, text: "A test word." } });

    expect(await bubblesOver()).toStrictEqual(["“A test word.”"]);
  });

  it("takes a thought down once Bigfish has finished what it was about", async () => {
    const finished = doing(
      { ...world, thought: "A test thought." },
      {
        endsAt: MORNING - MINUTE,
        kind: "eat",
        placeId: "patch",
        startedAt: MORNING - 10 * MINUTE,
      }
    );

    const since = advanceCreature(finished.creature, MORNING, finished.seed);
    await visit(finished);
    const fading = scene().overhead;
    await settle(FADED);

    expect(fading).not.toBeNull();
    expect(scene().overhead).toBeNull();
    expect(seek("p", describeDoing(since.creature.activity))).not.toBeNull();
  });

  it("says so when touch with the island is lost, and no longer once it is back", async () => {
    await visit(world);
    const inTouch = seek("output", LOST);
    await closeLine();
    const lost = seek("output", LOST);
    await openLine();

    expect(inTouch).toBeNull();
    expect(lost).not.toBeNull();
    expect(seek("output", LOST)).toBeNull();
  });

  it("prints how many gifts are in the letterbox on the way to the gifts", async () => {
    await visit({
      ...world,
      gifts: [
        { id: "a", kind: "note", place: "hollow", state: "waiting" },
        { id: "b", kind: "picture", place: "hollow", state: "waiting" },
        { id: "c", kind: "note", place: "hollow", state: "kept" },
      ],
    });

    expect(seek(`${MENU} a[aria-label="礼物，邮箱里有 2 件"]`)).not.toBeNull();
  });

  it("has no count on the way to the gifts for a world from before there were any", async () => {
    const { gifts: _gifts, ...before } = world;
    await visit(before);

    expect(seek(`${MENU} a[aria-label="礼物"]`)).not.toBeNull();
  });
});

describe("the note for a first visit", () => {
  it("is shown to someone who has not been before, where the switch in the corner goes", async () => {
    await visit(world);

    expect(wordsOf(find(`${NOTE} h2`))).toBe("这就是 Bigfish");
    expect(seek(SWITCH)).toBeNull();
  });

  it("is put away by Watch Bigfish, and the switch takes its place", async () => {
    await visit(world);
    await press(find("button", "去看 Bigfish"));

    expect(seek(NOTE)).toBeNull();
    expect(seek(SWITCH)).not.toBeNull();
  });

  it("is not shown again to someone who put it away", async () => {
    await beenBefore();
    await visit(world);

    expect(seek(NOTE)).toBeNull();
    expect(seek(SWITCH)).not.toBeNull();
  });

  it("waits while a page of the almanac is open", async () => {
    await visit(world, "diary");
    const meanwhile = seek(NOTE);
    const corner = seek(SWITCH);
    await press(find(`${PAGE} button[aria-label="关闭"]`));

    expect(meanwhile).toBeNull();
    expect(corner).not.toBeNull();
    expect(seek(NOTE)).not.toBeNull();
  });

  it("is not shown on a narrow screen, where it would cover Bigfish", async () => {
    narrow();
    await visit(world);
    await press(find(SWITCH));

    expect(seek(MENU)).not.toBeNull();
    expect(seek(NOTE)).toBeNull();
  });
});

describe("a page of the almanac", () => {
  beforeEach(beenBefore);

  it("opens over the island from its button, at its own address", async () => {
    await visit(world);
    const before = history.length;
    await pressWay("日记");

    expect(wordsOf(find(`${PAGE} h2`))).toBe("日记");
    expect(location.pathname).toBe("/diary");
    expect(history.length).toBe(before + 1);
    expect(document.title).toBe(`日记 · ${SITE}`);
    expect(
      find(`${MENU} a[aria-label="日记"]`).getAttribute("aria-current")
    ).toBe("page");
  });

  it.each(WAYS)(
    "is the one its button says, %s, asked of the island and named on the tab",
    async (label, id) => {
      await visit(world);
      await pressWay(label);

      expect(wordsOf(find(`${PAGE} h2`))).toBe(NAMES[id]);
      expect(document.title).toBe(`${NAMES[id]} · ${SITE}`);
      expect(location.pathname).toBe(hrefFor(id));
      expect(asked.map(pathOf)).toStrictEqual([`/api/${id}`]);
    }
  );

  it("gives way to the next one opened", async () => {
    await visit(world, "diary");
    await pressWay("记忆");

    expect(document.querySelectorAll(PAGE)).toHaveLength(1);
    expect(wordsOf(find(`${PAGE} h2`))).toBe("记忆");
    expect(location.pathname).toBe("/memories");
  });

  it("is open from the start when the address asked for it, and adds nothing to the way back", async () => {
    history.replaceState(null, "", "/memories");
    const before = history.length;
    await visit(world, "memories");

    expect(wordsOf(find(`${PAGE} h2`))).toBe("记忆");
    expect(document.title).toBe(`记忆 · ${SITE}`);
    expect(history.length).toBe(before);
    expect(asked.map(pathOf)).toStrictEqual(["/api/memories"]);
  });

  it("has Bigfish's portrait stamped beside the name of the one on who Bigfish is, and of no other", async () => {
    await visit(world, "brain");
    const stamp = find(`${PAGE} header img`).getAttribute("src");
    await pressWay("日记");

    expect(stamp).toContain("pikku-portrait");
    expect(seek(`${PAGE} header img`)).toBeNull();
  });

  it("has the picture moved over, to keep Bigfish out from behind it", async () => {
    await visit(world);
    const alone = scene().covered;
    await pressWay("画廊");
    const beside = scene().covered;
    await press(find(`${PAGE} button[aria-label="关闭"]`));

    expect(alone).toBe(0);
    expect(beside).toBe(PANEL_COVERS);
    expect(scene().covered).toBe(0);
  });

  it("covers the island on a narrow screen, so the picture stays where it is", async () => {
    narrow();
    await visit(world, "gallery");

    expect(seek(PAGE)).not.toBeNull();
    expect(scene().covered).toBe(0);
  });

  it("is shut by its own button, which goes back to the island's address", async () => {
    await visit(world, "gifts");
    await press(find(`${PAGE} button[aria-label="关闭"]`));

    expect(seek(PAGE)).toBeNull();
    expect(location.pathname).toBe("/");
    expect(document.title).toBe(SITE);
  });

  it("is shut by Escape", async () => {
    await visit(world, "gifts");
    await key("Escape");

    expect(seek(PAGE)).toBeNull();
    expect(location.pathname).toBe("/");
  });

  it("is shut by the round button that opened it", async () => {
    await visit(world);
    await pressWay("礼物");
    await pressWay("礼物");

    expect(seek(PAGE)).toBeNull();
    expect(location.pathname).toBe("/");
  });

  it("is shut by the browser's way back, and opened again by its way forward", async () => {
    await visit(world);
    await pressWay("日记");
    await go("back");
    const back = [seek(PAGE), location.pathname];
    await go("forward");

    expect(back).toStrictEqual([null, "/"]);
    expect(wordsOf(find(`${PAGE} h2`))).toBe("日记");
    expect(location.pathname).toBe("/diary");
  });

  it("is the diary when the slip under a sleeping Bigfish is pressed, and the slip then says only when Bigfish wakes", async () => {
    const waking = describeWaking(asleep.creature.activity, MORNING) ?? "";
    await visit(asleep);
    const slip = seek("p", `${waking}. 读今天的日记`);
    await press(find("a", "读今天的日记"));

    expect(waking).toBe("再过 20 分钟 醒来");
    expect(slip).not.toBeNull();
    expect(wordsOf(find(`${PAGE} h2`))).toBe("日记");
    expect(location.pathname).toBe("/diary");
    expect(seek("p", `${waking}.`)).not.toBeNull();
  });

  it("does not hand its trouble on to the next one opened", async () => {
    hushed = hush();
    serve((request) =>
      pathOf(request) === "/api/brain" ? Response.json({}) : outOfReach()
    );
    await visit(world, "brain");
    await settle();
    const troubled = seek(`${PAGE} output`, TROUBLE);
    await pressWay("日记");
    await settle();

    expect(troubled).not.toBeNull();
    expect(seek(`${PAGE} output`, TROUBLE)).toBeNull();
    expect(seek(`${PAGE} output`, "无法读取日记。请稍后再试。")).not.toBeNull();
    expect(seek("canvas")).not.toBeNull();
  });
});

describe("the switch in the bottom corner", () => {
  beforeEach(beenBefore);

  it("puts away everything laid over the island, and brings it back", async () => {
    await visit(world);
    await press(find(SWITCH));

    const away = [
      seek(MENU),
      seek("meter"),
      seek('button[aria-label="声音"]'),
      seek("p", describeDoing(world.creature.activity)),
      seek(CODE),
    ];

    const pressed = find(SWITCH).getAttribute("aria-pressed");
    await press(find(SWITCH));

    expect(away).toStrictEqual([null, null, null, null, null]);
    expect(pressed).toBe("true");
    expect(seek(MENU)).not.toBeNull();
    expect(seek(CODE)).not.toBeNull();
    expect(document.querySelectorAll("meter")).toHaveLength(7);
    expect(find(SWITCH).getAttribute("aria-pressed")).toBe("false");
  });

  it("leaves the island, what Bigfish is thinking and the word that touch is lost", async () => {
    await visit({ ...world, thought: "A test thought." });
    await closeLine();
    await press(find(SWITCH));

    expect(seek("canvas")).not.toBeNull();
    expect(seek("output", LOST)).not.toBeNull();
    expect(await bubblesOver()).toStrictEqual(["A test thought."]);
  });

  it("puts an open page of the almanac away with the rest", async () => {
    await visit(world, "diary");
    await press(find(SWITCH));

    expect(seek(PAGE)).toBeNull();
    expect(seek(MENU)).toBeNull();
    expect(location.pathname).toBe("/");
    expect(document.title).toBe(SITE);
  });

  it("begins with everything put away on a narrow screen, and is the way to the rest", async () => {
    narrow();
    await visit(world);
    const atFirst = [seek(MENU), seek("meter")];
    const pressed = find(SWITCH).getAttribute("aria-pressed");
    await press(find(SWITCH));

    expect(atFirst).toStrictEqual([null, null]);
    expect(pressed).toBe("true");
    expect(seek(MENU)).not.toBeNull();
    expect(document.querySelectorAll("meter")).toHaveLength(7);
  });

  it("has the rest out on a narrow screen when the address asked for a page, to be read by", async () => {
    narrow();
    await visit(world, "diary");
    const reading = [seek(PAGE) !== null, seek(MENU) !== null];
    await press(find(`${PAGE} button[aria-label="关闭"]`));

    expect(reading).toStrictEqual([true, true]);
    expect(seek(MENU)).toBeNull();
    expect(find(SWITCH).getAttribute("aria-pressed")).toBe("true");
  });
});
