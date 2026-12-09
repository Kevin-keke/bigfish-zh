import { describe, expect, it } from "bun:test";

import type { Activity } from "../../src/world/activities.ts";
import { DAY_MS, HOUR, MINUTE } from "../../src/world/clock.ts";
import {
  describeDoing,
  describeDone,
  describeSeen,
  describeEnergy,
  describeMood,
  describeSky,
  describeWaking,
  describeWeather,
  placeOf,
} from "../../src/world/describe.ts";
import { RESTING_MOOD } from "../../src/world/feelings.ts";

const walk: Activity = {
  endsAt: 20_000,
  kind: "walking",
  placeId: "hollow",
  route: ["hollow", "patch", "lookout"],
  startedAt: 0,
};

const nap: Activity = {
  endsAt: 30_000,
  kind: "nap",
  placeId: "hollow",
  startedAt: 0,
};

describe("describing what Pikku is doing", () => {
  it("names where a walk is heading, not where it began", () => {
    expect(placeOf(walk).id).toBe("lookout");
    expect(describeDoing(walk)).toBe("正往瞭望台走去");
    expect(describeDone(walk)).toBe("Pikku 到达了瞭望台。");
  });

  it("names the place where anything else happens", () => {
    expect(placeOf(nap).id).toBe("hollow");
    expect(describeDoing(nap)).toBe("在洼地打盹");
  });

  it("says that Pikku is on the phone, and where, and when it is put away", () => {
    const posting: Activity = { ...nap, kind: "posting", placeId: "cove" };

    expect(describeDoing(posting)).toBe("在海湾用手机写东西");
    expect(describeDone(posting)).toBe("Pikku 在海湾收起了手机。");
  });

  it("names the animals Pikku is sitting with", () => {
    const watching: Activity = { ...nap, kind: "watching", placeId: "cove" };

    expect(describeDoing(watching)).toBe("在海湾看fish");
    expect(describeDone(watching)).toBe("Pikku 在海湾和fish待在一起。");
  });

  it("keeps what the animals were up to for Pikku alone", () => {
    const watching: Activity = { ...nap, kind: "watching", placeId: "cove" };

    expect(describeSeen(watching, 1)).toMatch(/^\S.+\.$/u);
    expect(describeDone(watching)).not.toContain(describeSeen(watching, 1));
    expect(describeSeen(nap, 1)).toBeNull();
  });

  it("keeps what a look round turned up for Pikku alone", () => {
    const looking: Activity = { ...nap, kind: "inspecting", placeId: "cove" };

    expect(describeSeen(looking, 1)).toMatch(/^There is .+\.$/u);
    expect(describeDone(looking)).toBe("Pikku 在海湾仔细打量了周围。");
  });

  it("names the landmark Pikku is out at, or is walking out to", () => {
    const out: Activity = {
      ...walk,
      landmark: "cairn",
      placeId: "lookout",
      route: ["lookout"],
    };

    const looking: Activity = {
      ...nap,
      kind: "inspecting",
      landmark: "cairn",
      placeId: "lookout",
    };

    expect(describeDoing(out)).toBe("正往石堆走去");
    expect(describeDone(out)).toBe("Pikku 到达了石堆。");
    expect(describeSeen(out, 1)).toBeNull();
    expect(describeDoing(looking)).toBe("在石堆仔细打量着周围");
    expect(describeSeen(looking, 1)).toMatch(/^There is .+\.$/u);
  });

  it("does not say where a wander ends until Pikku has come across it", () => {
    const finding: Activity = {
      ...walk,
      finding: true,
      landmark: "boat",
      placeId: "cove",
      route: ["cove"],
    };

    expect(describeDoing(finding)).toBe("从海湾偏离小路溜达");
    expect(describeDoing(finding)).not.toContain("boat");
    expect(describeDone(finding)).toBe(
      "Pikku 从海湾偏离小路，途中遇到了搁浅的船。"
    );
    expect(describeSeen(finding, 1)).toBe(
      "一条蓝色的旧船，被拖上沙滩，留在那里。"
    );
  });

  it("keeps what a wander round a place took in for Pikku alone", () => {
    const wandering: Activity = { ...nap, kind: "wandering", placeId: "shed" };

    expect(describeDoing(wandering)).toBe("在棚屋四处溜达");
    expect(describeDone(wandering)).toBe("Pikku 在棚屋四处溜达了一圈。");
    expect(describeSeen(wandering, 1)).toMatch(/^The wander took in .+\.$/u);
  });

  it("has nothing to say about pottering", () => {
    const idle: Activity = { ...nap, endsAt: null, kind: "idle" };

    expect(describeDone(idle)).toBeNull();
  });

  it("says when Pikku is at a loose end, and when Pikku is asleep", () => {
    const idle: Activity = { ...nap, endsAt: null, kind: "idle" };
    const asleep: Activity = { ...nap, kind: "sleeping" };

    expect(describeDoing(idle)).toBe("在洼地闲逛");
    expect(describeDoing(asleep)).toBe("在洼地酣睡");
    expect(describeDone(asleep)).toBe("Pikku 醒了过来。");
  });
});

describe("describing when Pikku will wake", () => {
  const BEDTIME = 1000 * DAY_MS;

  const asleepFor = (ms: number): Activity => ({
    endsAt: BEDTIME + ms,
    kind: "sleeping",
    placeId: "hollow",
    startedAt: BEDTIME,
  });

  it("says how long is left of a night's sleep", () => {
    const night = asleepFor(8 * HOUR);

    expect(describeWaking(night, BEDTIME)).toBe("再过 8 小时 醒来");
    expect(describeWaking(night, BEDTIME + 4.5 * HOUR)).toBe(
      "再过 3.5 小时 醒来"
    );
    expect(describeWaking(night, BEDTIME + 8 * HOUR - 12 * MINUTE)).toBe(
      "再过 12 分钟 醒来"
    );
  });

  it("gives the wait as the watcher's own where the clock runs fast", () => {
    expect(describeWaking(asleepFor(8 * HOUR), BEDTIME, 24)).toBe(
      "再过 20 分钟 醒来"
    );
  });

  it("covers a rest for want of money, which is longer than a night", () => {
    expect(describeWaking(asleepFor(38 * HOUR), BEDTIME)).toBe(
      "再过 38 小时 醒来"
    );
  });

  it("says nothing of a Pikku kept in bed with no morning set", () => {
    expect(describeWaking(asleepFor(30 * DAY_MS), BEDTIME)).toBeNull();
  });

  it("says nothing of a Pikku that is up, or due up", () => {
    expect(describeWaking(nap, 0)).toBeNull();
    expect(describeWaking(walk, 0)).toBeNull();
    expect(describeWaking(asleepFor(8 * HOUR), BEDTIME + 8 * HOUR)).toBeNull();
  });
});

describe("describing how Pikku feels", () => {
  it("calls the resting mood cheerful", () => {
    expect(describeMood(RESTING_MOOD)).toBe("愉快");
  });

  it("has a word for every mood from best to worst", () => {
    const words = [1, 0.5, 0.2, 0, -0.3, -1].map(describeMood);

    expect(words).toStrictEqual([
      "兴高采烈",
      "愉快",
      "满足",
      "有点低落",
      "闷闷不乐",
      "难过",
    ]);
  });

  it("has a word for every energy from most to least", () => {
    const words = [1, 0.4, 0, -0.3, -1].map(describeEnergy);

    expect(words).toStrictEqual([
      "精力充沛",
      "活泼",
      "平稳",
      "疲倦",
      "筋疲力尽",
    ]);
  });
});

describe("describing the sky", () => {
  it("puts the weather and the time of day together", () => {
    expect(describeSky("breezy", "afternoon")).toBe("微风 afternoon");
    expect(describeSky("rain", "night")).toBe("有雨 night");
  });

  it("has a word for each kind of weather", () => {
    const words = (["breezy", "clear", "hot", "rain"] as const).map((weather) =>
      describeWeather(weather)
    );

    expect(words).toStrictEqual(["微风", "晴朗", "炎热", "有雨"]);
  });
});
