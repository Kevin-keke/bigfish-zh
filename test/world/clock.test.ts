import { describe, expect, it } from "bun:test";

import {
  AWAKE_MS,
  DAY_MS,
  HOUR,
  MINUTE,
  SECOND,
  SLEEP_MS,
  WAKE_EVERY_MS,
  bedtimeAt,
  dayIndex,
  dayPhase,
  dayStartAt,
  describeSpan,
  formatClock,
  hourOfDay,
  isLastSleep,
  isSleepTime,
  nextDayAt,
  nextWakeAt,
  toWorldTime,
  utcOffsetAt,
} from "../../src/world/clock.ts";

/** Six on a winter morning on the island, when it is eight hours behind UTC. */
const MORNING = Date.UTC(2026, 11, 3, 14);

/** Six on a summer morning, when it is seven behind. */
const SUMMER_MORNING = Date.UTC(2027, 6, 1, 13);

/** Two in the morning on 14 March 2027, the second Sunday of the month. */
const FORWARD = Date.UTC(2027, 2, 14, 10);

/** Two in the morning on 7 November 2027, the first Sunday of the month. */
const BACK = Date.UTC(2027, 10, 7, 9);

describe("clock", () => {
  it("starts each day at six in the morning, island time", () => {
    expect(dayStartAt(MORNING + 5 * HOUR)).toBe(MORNING);
    expect(hourOfDay(MORNING)).toBe(6);
    expect(formatClock(MORNING)).toBe("6:00 am");
    expect(dayPhase(MORNING)).toBe("dawn");
  });

  it("makes a day for Bigfish last a real day", () => {
    expect(dayIndex(MORNING + DAY_MS - 1)).toBe(dayIndex(MORNING));
    expect(dayIndex(MORNING + DAY_MS)).toBe(dayIndex(MORNING) + 1);
    expect(dayIndex(MORNING - 1)).toBe(dayIndex(MORNING) - 1);
    expect(formatClock(MORNING + 6 * HOUR)).toBe("12:00 pm");
    expect(formatClock(MORNING + 18 * HOUR + 5 * MINUTE)).toBe("12:05 am");
  });

  it("moves through the phases of the day in order", () => {
    const phases = [0, 2, 6, 9, 12, 15].map((hours) =>
      dayPhase(MORNING + hours * HOUR)
    );

    expect(phases).toStrictEqual([
      "dawn",
      "morning",
      "midday",
      "afternoon",
      "dusk",
      "night",
    ]);
  });

  it("sleeps for half an hour, from half past eleven until twelve", () => {
    const bedtime = MORNING + AWAKE_MS;

    expect(formatClock(bedtime)).toBe("11:30 am");
    expect(bedtimeAt(MORNING + MINUTE)).toBe(bedtime);
    expect(isSleepTime(bedtime - 1)).toBeFalsy();
    expect(isSleepTime(bedtime)).toBeTruthy();
    expect(nextWakeAt(bedtime)).toBe(bedtime + SLEEP_MS);
  });

  it("sleeps four times a day, six hours apart, and is up between", () => {
    const sleeps = [0, 1, 2, 3].map((nth) => {
      const bedtime = bedtimeAt(MORNING + nth * WAKE_EVERY_MS);

      return [
        formatClock(bedtime),
        formatClock(nextWakeAt(bedtime)),
        isSleepTime(bedtime + SLEEP_MS - 1),
        isSleepTime(bedtime + SLEEP_MS),
      ];
    });

    expect(sleeps).toStrictEqual([
      ["11:30 am", "12:00 pm", true, false],
      ["5:30 pm", "6:00 pm", true, false],
      ["11:30 pm", "12:00 am", true, false],
      ["5:30 am", "6:00 am", true, false],
    ]);
  });

  it("is asleep for two hours of a day in all", () => {
    let asleep = 0;

    for (let at = MORNING; at < MORNING + DAY_MS; at += MINUTE) {
      asleep += isSleepTime(at) ? MINUTE : 0;
    }

    expect(asleep).toBe(2 * HOUR);
  });

  it("ends the day with the last of the four sleeps", () => {
    const last = MORNING + DAY_MS - SLEEP_MS;

    expect(nextDayAt(MORNING)).toBe(MORNING + DAY_MS);
    expect(nextDayAt(last)).toBe(MORNING + DAY_MS);
    expect(isLastSleep(last - 1)).toBeFalsy();
    expect(isLastSleep(last)).toBeTruthy();
    expect(isLastSleep(MORNING + AWAKE_MS)).toBeFalsy();
  });

  it("speeds world time up by the clock scale", () => {
    expect(toWorldTime(1000)).toBe(1000);
    expect(toWorldTime(1000, 20)).toBe(20_000);
  });
});

describe("the island's clock, which is California's", () => {
  it("is eight hours behind UTC in winter and seven in summer", () => {
    expect(utcOffsetAt(MORNING)).toBe(-8 * HOUR);
    expect(utcOffsetAt(SUMMER_MORNING)).toBe(-7 * HOUR);
    expect(formatClock(SUMMER_MORNING)).toBe("6:00 am");
    expect(dayStartAt(SUMMER_MORNING + 5 * HOUR)).toBe(SUMMER_MORNING);
    expect(bedtimeAt(SUMMER_MORNING)).toBe(SUMMER_MORNING + AWAKE_MS);
  });

  it("goes forward an hour in March, with an hour less up before six", () => {
    const midnight = nextWakeAt(FORWARD - 6 * HOUR);
    const bedtime = bedtimeAt(midnight);

    expect(formatClock(FORWARD - MINUTE)).toBe("1:59 am");
    expect(formatClock(FORWARD)).toBe("3:00 am");
    expect(formatClock(midnight)).toBe("12:00 am");
    expect(bedtime).toBe(midnight + AWAKE_MS - HOUR);
    expect(formatClock(bedtime)).toBe("5:30 am");
  });

  it("goes back an hour in November, with an hour more up before six", () => {
    const midnight = nextWakeAt(BACK - 6 * HOUR);
    const bedtime = bedtimeAt(midnight);

    expect(formatClock(BACK - MINUTE)).toBe("1:59 am");
    expect(formatClock(BACK)).toBe("1:00 am");
    expect(formatClock(midnight)).toBe("12:00 am");
    expect(bedtime).toBe(midnight + AWAKE_MS + HOUR);
    expect(formatClock(bedtime)).toBe("5:30 am");
  });

  it("keeps a night whole, whichever way the clocks went in it", () => {
    const nights = [FORWARD, BACK].map((change) => {
      const before = dayIndex(change - HOUR);

      return [
        dayIndex(change) - before,
        dayIndex(change + 2 * HOUR) - before,
        isSleepTime(change),
        formatClock(nextWakeAt(change)),
      ];
    });

    expect(nights).toStrictEqual([
      [0, 0, false, "6:00 am"],
      [0, 0, false, "6:00 am"],
    ]);
  });

  it("starts every day of a year at six, and counts each of them once", () => {
    const newYear = Date.UTC(2027, 0, 1, 14);
    const wrong: number[] = [];
    let at = newYear;

    for (let day = 0; day < 365; day += 1) {
      const next = nextDayAt(at + HOUR);

      const counted =
        dayIndex(next) === dayIndex(at) + 1 &&
        dayIndex(next - 1) === dayIndex(at);

      if (!counted || formatClock(next) !== "6:00 am") {
        wrong.push(day);
      }

      at = next;
    }

    expect(wrong).toStrictEqual([]);
    expect(at).toBe(Date.UTC(2028, 0, 1, 14));
    expect(dayStartAt(at + 9 * HOUR)).toBe(at);
  });
});

describe("waking through a year", () => {
  it("wakes Bigfish at six and at twelve, four times every day", () => {
    const newYear = Date.UTC(2027, 0, 1, 14);
    const hours = new Set<string>();
    let wakings = 0;

    for (let at = newYear; at < Date.UTC(2028, 0, 1, 14); wakings += 1) {
      at = nextWakeAt(at);
      hours.add(formatClock(at));
    }

    expect(wakings).toBe(365 * 4);
    expect([...hours].toSorted()).toStrictEqual([
      "12:00 am",
      "12:00 pm",
      "6:00 am",
      "6:00 pm",
    ]);
  });
});

describe("a length of time in words", () => {
  it("is in seconds when it is short", () => {
    expect(describeSpan(0)).toBe("0 秒");
    expect(describeSpan(SECOND)).toBe("1 秒");
    expect(describeSpan(40 * SECOND + 1)).toBe("41 秒");
  });

  it("is in minutes for most things", () => {
    expect(describeSpan(90 * SECOND)).toBe("2 分钟");
    expect(describeSpan(MINUTE * 10)).toBe("10 分钟");
    expect(describeSpan(MINUTE * 45)).toBe("45 分钟");
  });

  it("is in hours, to the nearest half, when it is long", () => {
    expect(describeSpan(2 * HOUR)).toBe("2 小时");
    expect(describeSpan(HOUR * 7 + MINUTE * 40)).toBe("7.5 小时");
    expect(describeSpan(HOUR * 16)).toBe("16 小时");
  });
});
