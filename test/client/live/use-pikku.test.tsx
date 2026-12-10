import { afterEach, beforeAll, describe, expect, it, spyOn } from "bun:test";

import type {
  Live,
  useBigfish as UseBigfish,
} from "../../../src/client/live/use-pikku.ts";
import { toWorldTime } from "../../../src/world/clock.ts";
import { CLOCK_MESSAGE, CREATURE_NAME } from "../../../src/world/viewer.ts";
import {
  closeLine,
  listening,
  openLine,
  sendClock,
  sendMessage,
  sendState,
} from "../agent-stand-in.ts";
import { draw, withPage } from "../page.ts";
import { MORNING, worldAt } from "../pages/world.ts";

/** What this device takes the time to be, in real ms, while a test says so. */
const DEVICE = 5_000_000;

/** How much later the device is asked the time again. */
const LATER = 750;

/** What can arrive that is not the island's clock, each a little nearer to it. */
const NOT_THE_CLOCK: readonly (readonly [string, string | ArrayBuffer])[] = [
  ["words that are not JSON", "not JSON at all"],
  ["a number", "5"],
  ["nothing at all", "null"],
  ["a message of no kind", "{}"],
  [
    "a message of another kind",
    JSON.stringify({ now: MORNING, type: "something:else" }),
  ],
  ["a clock with no time on it", JSON.stringify({ type: CLOCK_MESSAGE })],
  [
    "a clock whose time is not a number",
    JSON.stringify({ now: "ten in the morning", type: CLOCK_MESSAGE }),
  ],
  ["something that is not words", new ArrayBuffer(8)],
];

/** The hook, which is loaded once the stand-in for the connection is there. */
let useBigfish: typeof UseBigfish;

/** What the hook gave each time the page was drawn, latest last. */
const seen: Live[] = [];

/** A page with nothing on it, which listens to the island. */
const Watcher = (): null => {
  seen.push(useBigfish());

  return null;
};

/** What the page was given last. */
const latest = (): Live => {
  const live = seen.at(-1);

  if (live === undefined) {
    throw new Error("The page has not been drawn.");
  }

  return live;
};

/** Has this device say the time is what a test gives it. */
const deviceClock = () => spyOn(Date, "now");

let device: ReturnType<typeof deviceClock> | undefined;

withPage();

beforeAll(async () => {
  ({ useBigfish } = await import("../../../src/client/live/use-pikku.ts"));
});

afterEach(() => {
  seen.length = 0;
  device?.mockRestore();
  device = undefined;
});

describe("listening to the island", () => {
  it("asks for the one world there is, by its name", async () => {
    await draw(<Watcher />);

    expect(
      listening().map(({ agent, name }) => ({ agent, name }))
    ).toStrictEqual([{ agent: "CreatureAgent", name: CREATURE_NAME }]);
  });

  it("is out of touch until the island takes the connection, and again when it drops", async () => {
    await draw(<Watcher />);
    const atFirst = latest().connected;
    await openLine();
    const taken = latest().connected;
    await closeLine();

    expect(atFirst).toBeFalsy();
    expect(taken).toBeTruthy();
    expect(latest().connected).toBeFalsy();
  });

  it("has no world to show until the island has sent its clock as well", async () => {
    const world = worldAt(MORNING);
    await draw(<Watcher />);
    await sendState(world);
    const before = latest().state;
    await sendClock(MORNING);

    expect(before).toBeNull();
    expect(latest().state).toBe(world);
  });

  it("has no world to show when only the clock has come", async () => {
    await draw(<Watcher />);
    await sendClock(MORNING);

    expect(latest().state).toBeNull();
  });

  it("has no world to show while the island has none of its own", async () => {
    await draw(<Watcher />);
    await sendClock(MORNING);
    await sendState(null);

    expect(latest().state).toBeNull();
  });

  it("shows the world as the island last sent it", async () => {
    const world = worldAt(MORNING);
    const next = { ...world, thought: "A thought for a test." };
    await draw(<Watcher />);
    await sendClock(MORNING);
    await sendState(world);
    await sendState(next);

    expect(latest().state).toBe(next);
  });
});

describe("the time on the island", () => {
  it("is this device's own guess until the island has said", async () => {
    device = deviceClock().mockReturnValue(DEVICE);
    await draw(<Watcher />);

    expect(latest().getNow()).toBe(toWorldTime(DEVICE));
  });

  it("is counted on from what the island said, whatever this device thinks", async () => {
    device = deviceClock().mockReturnValue(DEVICE);
    await draw(<Watcher />);
    await sendClock(MORNING);
    const heard = latest().getNow();
    device.mockReturnValue(DEVICE + LATER);

    expect(heard).toBe(MORNING);
    expect(latest().getNow()).toBe(MORNING + LATER);
  });

  it("runs as fast as the island's own clock does", async () => {
    const fast = { ...worldAt(MORNING), clockScale: 60 };
    device = deviceClock().mockReturnValue(DEVICE);
    await draw(<Watcher />);
    await sendState(fast);
    await sendClock(MORNING);
    device.mockReturnValue(DEVICE + LATER);

    expect(latest().getNow()).toBe(MORNING + LATER * fast.clockScale);
  });

  it("keeps its speed when the island has no world to send", async () => {
    const fast = { ...worldAt(MORNING), clockScale: 60 };
    device = deviceClock().mockReturnValue(DEVICE);
    await draw(<Watcher />);
    await sendState(fast);
    await sendClock(MORNING);
    await sendState(null);
    device.mockReturnValue(DEVICE + LATER);

    expect(latest().getNow()).toBe(MORNING + LATER * fast.clockScale);
  });

  it.each(NOT_THE_CLOCK)("is not taken from %s", async (_what, data) => {
    device = deviceClock().mockReturnValue(DEVICE);
    await draw(<Watcher />);
    await sendState(worldAt(MORNING));
    await sendMessage(data);

    expect(latest().state).toBeNull();
    expect(latest().getNow()).toBe(toWorldTime(DEVICE));
  });
});
