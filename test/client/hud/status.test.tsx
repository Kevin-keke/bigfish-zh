import { afterEach, describe, expect, it } from "bun:test";

import { CloudRain, Sun, ThermometerSun, Wind } from "lucide-react";

import { Asleep, Doing, Time } from "../../../src/client/hud/status.tsx";
import type { Activity } from "../../../src/world/activities.ts";
import { HOUR, MINUTE } from "../../../src/world/clock.ts";
import type { DayPhase } from "../../../src/world/clock.ts";
import type { Weather } from "../../../src/world/weather.ts";
import { draw, withPage } from "../page.ts";
import { click, found, strokesOf, wordsOf } from "./on-the-page.ts";

withPage();

/** Five past six on a winter morning by the island's clock: California's. */
const NOW = Date.UTC(2026, 0, 15, 14, 5);

/** A sleep with twenty minutes of it left. */
const ASLEEP: Activity = {
  endsAt: NOW + 20 * MINUTE,
  kind: "sleeping",
  placeId: "hollow",
  startedAt: NOW - 10 * MINUTE,
};

/** A Bigfish kept in bed until someone lets it up, with no morning set. */
const KEPT_IN_BED: Activity = { ...ASLEEP, endsAt: null };

const WALKING: Activity = {
  endsAt: NOW + MINUTE,
  kind: "walking",
  placeId: "hollow",
  route: ["hollow", "shed"],
  startedAt: NOW,
};

/** How many times the slip has asked for the diary to be opened. */
const diary = { opened: 0 };

const onDiary = (): void => {
  diary.opened += 1;
};

/** The clock under a sky, and the picture in its round head. */
const headUnder = async (
  weather: Weather,
  phase: DayPhase
): Promise<SVGElement> => {
  const within = await draw(<Time now={NOW} phase={phase} weather={weather} />);

  return found(within.querySelector<SVGElement>("[aria-hidden] svg"));
};

/** How many rays are drawn beside the clock under a sky. */
const raysUnder = async (weather: Weather): Promise<number> => {
  const within = await draw(
    <Time now={NOW} phase="morning" weather={weather} />
  );

  return within.querySelectorAll("line").length;
};

describe("the clock", () => {
  it("gives the island's time and the weather, and names the weather when pointed at", async () => {
    const within = await draw(
      <Time now={NOW} phase="morning" weather="breezy" />
    );

    expect(wordsOf(within, "p")).toStrictEqual([
      "岛上的时间是 6:05 am。天气是微风。",
      "微风",
    ]);
  });

  it("has the weather as the picture in its head", async () => {
    const clear = await headUnder("clear", "morning");
    const breezy = await headUnder("breezy", "morning");
    const hot = await headUnder("hot", "morning");
    const rain = await headUnder("rain", "morning");

    expect(clear.innerHTML).toBe(await strokesOf(Sun));
    expect(breezy.innerHTML).toBe(await strokesOf(Wind));
    expect(hot.innerHTML).toBe(await strokesOf(ThermometerSun));
    expect(rain.innerHTML).toBe(await strokesOf(CloudRain));
  });

  it("has the moon there on a clear night, and the weather on any other", async () => {
    const day = await headUnder("clear", "afternoon");
    const night = await headUnder("clear", "night");
    const wet = await headUnder("rain", "night");

    expect(night.innerHTML).not.toBe(day.innerHTML);
    expect(night.querySelectorAll("path")).toHaveLength(1);
    expect(wet.innerHTML).toBe(await strokesOf(CloudRain));
  });

  it("prints the sun solid, and the rest of the weather in outline", async () => {
    const clear = await headUnder("clear", "morning");
    const hot = await headUnder("hot", "morning");

    expect(clear.dataset.solid).toBe("");
    expect(hot.dataset.solid).toBeUndefined();
  });

  it("has three rays beside it when something is shining, and none when not", async () => {
    expect(await raysUnder("clear")).toBe(3);
    expect(await raysUnder("hot")).toBe(3);
    expect(await raysUnder("breezy")).toBe(0);
    expect(await raysUnder("rain")).toBe(0);
  });
});

describe("what Bigfish is doing", () => {
  it("is said in plain words", async () => {
    const within = await draw(<Doing activity={WALKING} />);

    expect(within.textContent).toBe("正往棚屋走去");
  });
});

describe("the slip under it while Bigfish is asleep", () => {
  afterEach(() => {
    diary.opened = 0;
  });

  it("is not there while Bigfish is up", async () => {
    const within = await draw(
      <Asleep activity={WALKING} clockScale={1} now={NOW} onDiary={onDiary} />
    );

    expect(within.textContent).toBe("");
  });

  it("says how long until Bigfish wakes, and links to the day's diary", async () => {
    const within = await draw(
      <Asleep activity={ASLEEP} clockScale={1} now={NOW} onDiary={onDiary} />
    );

    const link = found(within.querySelector("a"));

    expect(within.textContent).toBe("再过 20 分钟 醒来. 读今天的日记");
    expect(link.textContent).toBe("读今天的日记");
    expect(link.getAttribute("href")).toBe("/diary");
  });

  it("gives the wait in the visitor's own time where the island's clock runs fast", async () => {
    const long: Activity = { ...ASLEEP, endsAt: NOW + 8 * HOUR };

    const within = await draw(
      <Asleep activity={long} clockScale={24} now={NOW} onDiary={null} />
    );

    expect(within.textContent?.trim()).toBe("再过 20 分钟 醒来.");
  });

  it("opens the diary over the island when its link is pressed, and goes nowhere", async () => {
    const within = await draw(
      <Asleep activity={ASLEEP} clockScale={1} now={NOW} onDiary={onDiary} />
    );

    const pressed = await click(found(within.querySelector("a")));

    expect(diary.opened).toBe(1);
    expect(pressed.defaultPrevented).toBeTruthy();
  });

  it("leaves a click that asks for a new tab to the browser", async () => {
    const within = await draw(
      <Asleep activity={ASLEEP} clockScale={1} now={NOW} onDiary={onDiary} />
    );

    const pressed = await click(found(within.querySelector("a")), {
      metaKey: true,
    });

    expect(diary.opened).toBe(0);
    expect(pressed.defaultPrevented).toBeFalsy();
  });

  it("has the link alone for a Bigfish with no waking to name", async () => {
    const within = await draw(
      <Asleep
        activity={KEPT_IN_BED}
        clockScale={1}
        now={NOW}
        onDiary={onDiary}
      />
    );

    expect(within.textContent).toBe("读今天的日记");
  });

  it("has the wait alone while the diary is open", async () => {
    const within = await draw(
      <Asleep activity={ASLEEP} clockScale={1} now={NOW} onDiary={null} />
    );

    expect(within.textContent?.trim()).toBe("再过 20 分钟 醒来.");
    expect(within.querySelector("a")).toBeNull();
  });

  it("is not there with neither a waking to name nor a diary to open", async () => {
    const within = await draw(
      <Asleep activity={KEPT_IN_BED} clockScale={1} now={NOW} onDiary={null} />
    );

    expect(within.textContent).toBe("");
  });
});
