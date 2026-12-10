import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";

import type { Studio as StudioPage } from "../../../src/client/pages/studio.tsx";
import { MINUTE, SECOND, formatClock } from "../../../src/world/clock.ts";
import { LETTERBOX_PLACE, waitingIn } from "../../../src/world/gifts.ts";
import {
  LANDMARKS,
  LANDMARK_IDS,
  walkDuration,
} from "../../../src/world/landmarks.ts";
import { PLACE_IDS, findRoute } from "../../../src/world/map.ts";
import { MOON_PHASES } from "../../../src/world/moon.ts";
import { weatherAt } from "../../../src/world/weather.ts";
import { draw, press, type, withPage } from "../page.ts";
import { handed } from "../scene-stand-in.tsx";
import type { Handed } from "../scene-stand-in.tsx";
import { find, wordsOf } from "./find.ts";

/** What this device takes the time to be, in real ms, while a test says so. */
const DEVICE = 5_000_000;

/** The studio, which is loaded once the stand-in for the scene is there. */
let Studio: typeof StudioPage;

/** What the scene was handed last. */
const scene = (): Handed => {
  const last = handed.at(-1);

  if (last === undefined) {
    throw new Error("The scene has not been drawn.");
  }

  return last;
};

/** Opens the studio at an address, and gives what the scene was handed. */
const open = async (search = ""): Promise<Handed> => {
  history.replaceState(null, "", `/studio${search}`);
  await draw(<Studio />);

  return scene();
};

/** What Bigfish is doing in the studio opened at an address. */
const doingAt = async (search: string) => {
  const { state } = await open(search);

  return state.creature.activity;
};

/** The name printed on a control: its label's own words, and no choice's. */
const nameOn = (label: HTMLLabelElement): string =>
  [...label.childNodes]
    .flatMap((node) =>
      node.nodeType === Node.TEXT_NODE ? [node.textContent ?? ""] : []
    )
    .join("")
    .trim();

/** The control with a name printed beside it. */
const control = (label: string): HTMLInputElement | HTMLSelectElement => {
  const named = [...document.querySelectorAll("label")].find(
    (each) => nameOn(each) === label
  );

  const within = named?.querySelector("input, select");

  if (!(
    within instanceof HTMLInputElement || within instanceof HTMLSelectElement
  )) {
    throw new TypeError(`The studio has no control named ${label}.`);
  }

  return within;
};

/** A control that takes a number, by the name printed beside it. */
const amount = (label: string): HTMLInputElement => {
  const field = control(label);

  if (!(field instanceof HTMLInputElement)) {
    throw new TypeError(`${label} does not take a number.`);
  }

  return field;
};

/** What a list of choices offers, in order. */
const offeredBy = (label: string): string[] =>
  [...control(label).querySelectorAll("option")].map(wordsOf);

/** The words in each bubble held up over Bigfish. */
const bubblesOver = async ({ overhead }: Handed): Promise<string[]> => {
  const over = await draw(overhead);

  return [...over.querySelectorAll("blockquote")].map(wordsOf);
};

/** Has this device say the time is what a test gives it. */
const deviceClock = () => spyOn(Date, "now");

let device: ReturnType<typeof deviceClock> | undefined;

withPage();

beforeAll(async () => {
  ({ Studio } = await import("../../../src/client/pages/studio.tsx"));
});

afterEach(() => {
  handed.length = 0;
  history.replaceState(null, "", "/");
  device?.mockRestore();
  device = undefined;
});

describe("the studio, asked for nothing", () => {
  it("shows Bigfish pottering about on the jetty at ten on a clear morning", async () => {
    const { activePlace, state } = await open();
    const { activity, at } = state.creature;

    expect(activePlace).toBe("jetty");
    expect(activity).toStrictEqual({
      endsAt: null,
      kind: "idle",
      placeId: "jetty",
      startedAt: at,
    });
    expect(formatClock(at)).toBe("10:00 am");
    expect(weatherAt(at, state.seed)).toBe("clear");
  });

  it("leaves the camera, the sea, the sky and the year as the island has them", async () => {
    const { held, month, overhead, shot, tier } = await open();

    expect(shot).toStrictEqual({ swing: 0, tip: 0, zoom: 1 });
    expect(held).toStrictEqual({ weather: "clear" });
    expect(month).toBeUndefined();
    expect(overhead).toBeNull();
    expect(tier).toBe("full");
  });

  it("has nothing left for Bigfish, and nothing on Bigfish's mind", async () => {
    const { state } = await open();

    expect(state.gifts).toStrictEqual([]);
    expect(state.thought).toBeNull();
    expect(state.said).toBeNull();
    expect(state.events).toStrictEqual([]);
  });

  it("begins a minute into what Bigfish is doing", async () => {
    const { getNow, state } = await open("?speed=0");

    expect(getNow()).toBe(state.creature.at + MINUTE);
  });

  it("lets time pass as it does in life", async () => {
    const { getNow, state } = await open();
    device = deviceClock().mockReturnValue(DEVICE);
    const first = getNow();
    device.mockReturnValue(DEVICE + SECOND);

    expect(getNow() - first).toBe(SECOND);
    expect(state.clockScale).toBe(1);
  });

  it("says what it is, and that it is no part of the site", async () => {
    await open();

    expect(wordsOf(find("h1"))).toBe("Studio");
    expect(wordsOf(find("h1 + p"))).toBe(
      "The island with Bigfish doing one thing, for looking at while building it. This page is not part of the site."
    );
    expect(find('button[aria-label="声音"]').getAttribute("aria-pressed")).toBe(
      "false"
    );
  });
});

describe("what the studio's address asks for", () => {
  it("is what Bigfish is doing, where and at what hour", async () => {
    const { activePlace, state } = await open(
      "?doing=sleeping&place=hollow&hour=22"
    );

    const { activity, at } = state.creature;

    expect(activePlace).toBe("hollow");
    expect(activity).toStrictEqual({
      endsAt: at + 20 * MINUTE,
      kind: "sleeping",
      placeId: "hollow",
      startedAt: at,
    });
    expect(formatClock(at)).toBe("10:00 pm");
  });

  it("is an hour before the island wakes as readily as one after", async () => {
    const { state } = await open("?hour=3.5");

    expect(formatClock(state.creature.at)).toBe("3:30 am");
  });

  it.each(["clear", "breezy", "rain", "hot"])(
    "is the weather, such as %s, in a world found to have it at that hour",
    async (weather) => {
      const { state } = await open(`?hour=15&weather=${weather}`);

      expect(weatherAt(state.creature.at, state.seed)).toBe(weather);
    }
  );

  it("is the first world's weather where no world has what was asked, as on a hot night", async () => {
    const { state } = await open("?hour=22&weather=hot");

    expect(state.seed).toBe(1);
    expect(weatherAt(state.creature.at, state.seed)).not.toBe("hot");
  });

  it.each(["clear", "breezy", "rain", "hot"])(
    "holds the scene to the weather asked for, such as %s, whatever the world's turns to",
    async (weather) => {
      // No world is hot at ten at night, and any world's weather moves on.
      const { held } = await open(`?hour=22&weather=${weather}`);

      expect(held?.weather).toBe(weather);
    }
  );

  it("is a walk from one place to another, for as long as it takes", async () => {
    const { activePlace, state } = await open(
      "?doing=walking&place=hollow&to=cove"
    );

    const route = findRoute("hollow", "cove");
    const { activity, at } = state.creature;

    // The place picked out by name is the one Bigfish is heading for.
    expect(activePlace).toBe("cove");
    expect(activity).toStrictEqual({
      endsAt: at + walkDuration({ route }),
      kind: "walking",
      placeId: "hollow",
      route,
      startedAt: at,
    });
  });

  it("is a walk from the jetty to the cafe when it does not say where", async () => {
    const activity = await doingAt("?doing=walking");

    expect(activity.route).toStrictEqual(findRoute("jetty", "cafe"));
  });

  it("is a walk out to a landmark from the place it is near", async () => {
    const { near } = LANDMARKS.orchard;
    const walk = { landmark: "orchard", route: [near] } as const;
    const { state } = await open("?doing=walking&landmark=orchard&place=cove");
    const { activity, at } = state.creature;

    expect(activity).toStrictEqual({
      endsAt: at + walkDuration(walk),
      kind: "walking",
      landmark: "orchard",
      placeId: near,
      route: [near],
      startedAt: at,
    });
  });

  it("is anything else done out at a landmark, which takes the place of the place", async () => {
    const { activePlace, state } = await open(
      "?doing=gaze&landmark=bench&place=shed"
    );

    const { activity, at } = state.creature;

    expect(activePlace).toBe(LANDMARKS.bench.near);
    expect(activity).toStrictEqual({
      endsAt: at + 20 * MINUTE,
      kind: "gaze",
      landmark: "bench",
      placeId: LANDMARKS.bench.near,
      startedAt: at,
    });
  });

  it.each([
    ["lowest", -1],
    ["low", -0.6],
    ["middle", 0],
    ["high", 0.6],
    ["highest", 1],
  ])("is how high the sea is held, such as %s", async (tide, level) => {
    const { held } = await open(`?tide=${tide}`);

    expect(held).toStrictEqual({ tide: level, weather: "clear" });
  });

  it("is the sea and the moon left to the world when it asks for the world's own", async () => {
    const { held } = await open("?tide=own&moon=own");

    expect(held).toStrictEqual({ weather: "clear" });
  });

  it("is the moon held in the sky, dark when new and whole when full", async () => {
    const dark = await open("?moon=new");
    const whole = await open("?moon=full");

    expect(dark.held).toStrictEqual({
      moon: { lit: 0, waxing: true },
      weather: "clear",
    });
    expect(whole.held).toStrictEqual({
      moon: { lit: 1, waxing: false },
      weather: "clear",
    });
  });

  it("is a half moon on its way up or on its way down", async () => {
    const first = await open("?moon=first+quarter");
    const last = await open("?moon=last%20quarter");

    expect(first.held?.moon?.lit).toBeCloseTo(0.5);
    expect(first.held?.moon?.waxing).toBeTruthy();
    expect(last.held?.moon?.lit).toBeCloseTo(0.5);
    expect(last.held?.moon?.waxing).toBeFalsy();
  });

  it.each([
    ["1", 0],
    ["3", 2],
    ["12", 11],
  ])(
    "is the year held at month %s, counted from one for January",
    async (asked, month) => {
      const held = await open(`?month=${asked}`);

      expect(held.month).toBe(month);
    }
  );

  it.each(["own", "0", "13"])(
    "is the world's own month when it asks for month %s",
    async (asked) => {
      const held = await open(`?month=${asked}`);

      expect(held.month).toBeUndefined();
    }
  );

  it("is something for Bigfish to be thinking and to have said, each in its bubble", async () => {
    const asked = await open("?thought=A+test+thought.&said=A+test+word.");

    expect(asked.state.thought).toBe("A test thought.");
    expect(await bubblesOver(asked)).toStrictEqual([
      "A test thought.",
      "“A test word.”",
    ]);
  });

  it("is either bubble without the other", async () => {
    const thinking = await open("?thought=A+test+thought.");
    const thought = await bubblesOver(thinking);
    const saying = await open("?said=A+test+word.");

    expect(thought).toStrictEqual(["A test thought."]);
    expect(await bubblesOver(saying)).toStrictEqual(["“A test word.”"]);
  });

  it("is where the camera begins", async () => {
    const { shot } = await open("?swing=40&tip=-10&zoom=2.5");

    expect(shot).toStrictEqual({ swing: 40, tip: -10, zoom: 2.5 });
  });

  it("is how much work goes into the picture", async () => {
    const { tier } = await open("?tier=plain");

    expect(tier).toBe("plain");
  });

  it("is how far into what Bigfish is doing to begin", async () => {
    const { getNow, state } = await open("?since=90&speed=0");

    expect(getNow()).toBe(state.creature.at + 90 * SECOND);
  });

  it("is how many times faster than life time passes", async () => {
    const { getNow, state } = await open("?speed=24");
    device = deviceClock().mockReturnValue(DEVICE);
    const first = getNow();
    device.mockReturnValue(DEVICE + SECOND);

    expect(getNow() - first).toBe(24 * SECOND);
    expect(state.clockScale).toBe(24);
  });

  it("is a few things left: two in the letterbox, and two kept where Bigfish is", async () => {
    const { state } = await open("?gifts=on&place=cove");
    const gifts = state.gifts ?? [];

    expect(waitingIn(gifts)).toBe(2);
    expect(gifts.map((gift) => `${gift.state} at ${gift.place}`)).toStrictEqual(
      [
        `waiting at ${LETTERBOX_PLACE}`,
        `waiting at ${LETTERBOX_PLACE}`,
        "kept at cove",
        "kept at cove",
      ]
    );
  });

  it("is taken as not said where it makes no sense", async () => {
    const plain = await open();

    const odd = await open(
      "?doing=flying&place=moon&to=mars&landmark=none&hour=late&weather=snow&tide=spring&moon=blue&month=June&tier=best&since=&speed=fast&swing=&tip=up&zoom=Infinity&gifts=yes"
    );

    expect(odd.state).toStrictEqual(plain.state);
    expect(odd.shot).toStrictEqual(plain.shot);
    expect(odd.held).toStrictEqual(plain.held);
    expect(odd.month).toBe(plain.month);
    expect(odd.tier).toBe(plain.tier);
  });
});

describe("the studio's controls", () => {
  it("show what the address asked for", async () => {
    await open("?doing=sleeping&place=hollow&hour=22&landmark=cairn&gifts=on");
    const gifts = control("Gifts");

    expect(control("Doing").value).toBe("sleeping");
    expect(control("At").value).toBe("hollow");
    expect(control("Landmark").value).toBe("cairn");
    expect(control("Hour").value).toBe("22");
    expect(gifts instanceof HTMLInputElement && gifts.checked).toBeTruthy();
  });

  it("show what is so when the address asked for nothing", async () => {
    await open();

    const values = [
      "Walking to",
      "Landmark",
      "Weather",
      "Tide",
      "Moon",
      "Month",
      "Tier",
    ].map((label) => control(label).value);

    const amounts = ["Seconds in", "Speed", "Swing", "Tip", "Zoom"].map(
      (label) => control(label).value
    );

    expect(values).toStrictEqual([
      "cafe",
      "none",
      "clear",
      "own",
      "own",
      "own",
      "full",
    ]);
    expect(amounts).toStrictEqual(["60", "1", "0", "0", "1"]);
  });

  it("show the month by its number, from one for January", async () => {
    await open("?month=3");

    expect(control("Month").value).toBe("3");
  });

  it("offer every place, landmark, moon and month there is", async () => {
    await open();

    expect(offeredBy("At")).toStrictEqual([...PLACE_IDS]);
    expect(offeredBy("Walking to")).toStrictEqual([...PLACE_IDS]);
    expect(offeredBy("Landmark")).toStrictEqual(["none", ...LANDMARK_IDS]);
    expect(offeredBy("Moon")).toStrictEqual(["own", ...MOON_PHASES]);
    expect(offeredBy("Month")).toHaveLength(13);
  });

  it("go to the address that spells them out when Show is pressed, which shows it", async () => {
    await open();
    control("Doing").value = "paddle";
    control("At").value = "cove";
    control("Moon").value = "first quarter";
    await type(amount("Hour"), "22");
    await press(control("Gifts"));
    await press(find("button", "Show"));
    const address = new URLSearchParams(location.search);
    // The browser opens the page afresh at the address it was sent to.
    await draw(<Studio />);
    const { held, state } = scene();

    expect(location.pathname).toBe("/studio");
    expect(address.get("moon")).toBe("first quarter");
    expect(state.creature.activity.kind).toBe("paddle");
    expect(formatClock(state.creature.at)).toBe("10:00 pm");
    expect([held?.moon?.waxing, waitingIn(state.gifts ?? [])]).toStrictEqual([
      true,
      2,
    ]);
  });

  it("show the same again when Show is pressed with nothing changed", async () => {
    const before = await open();
    await press(find("button", "Show"));
    const address = location.search;
    await draw(<Studio />);
    const after = scene();

    expect(address).toContain("landmark=none");
    expect(after.state).toStrictEqual(before.state);
    expect(after.held).toStrictEqual(before.held);
    expect(after.shot).toStrictEqual(before.shot);
    expect(after.month).toBe(before.month);
  });
});
