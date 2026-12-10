import { describe, expect, it } from "bun:test";

import type { Action, ActionResult } from "../../src/world/actions.ts";
import {
  HOME,
  SAY_MAX_LENGTH,
  WAIT_MAX_MINUTES,
  act,
  labelAction,
  putToBed,
  rouse,
  turnBack,
} from "../../src/world/actions.ts";
import {
  BROWSE_SECONDS,
  INSPECT_COOLDOWN_SECONDS,
  MAKE_SECONDS,
  POST_SECONDS,
  THINK_COOLDOWN_SECONDS,
  THINK_SECONDS,
  USES,
  WANDER_COOLDOWN_SECONDS,
  WANDER_SECONDS,
  WATCH_COOLDOWN_SECONDS,
  WATCH_SECONDS,
  isUnderCover,
  offeredAt,
} from "../../src/world/activities.ts";
import {
  AWAKE_MS,
  DAY_MS,
  HOUR,
  MINUTE,
  SECOND,
  SLEEP_MS,
  WAKE_EVERY_MS,
  dayIndex,
  dayStartAt,
  isSleepTime,
} from "../../src/world/clock.ts";
import { REFUSAL_HIT } from "../../src/world/creature.ts";
import type { LandmarkId } from "../../src/world/landmarks.ts";
import {
  LANDMARKS,
  dryFor,
  isUncovered,
  walkDuration,
} from "../../src/world/landmarks.ts";
import type { PlaceId } from "../../src/world/map.ts";
import { PLACE_IDS, findRoute, routeDuration } from "../../src/world/map.ts";
import type { World } from "../../src/world/world.ts";
import { advanceWorld, createWorld } from "../../src/world/world.ts";

const SEED = 11;

/** A morning, as Bigfish wakes. */
const START = dayStartAt(100 * DAY_MS);

const worldAt = (placeId: PlaceId, at = START): World => {
  const world = createWorld(SEED, at);

  return {
    ...world,
    creature: {
      ...world.creature,
      activity: { endsAt: null, kind: "idle", placeId, startedAt: at },
    },
  };
};

/** A world in which Bigfish is out at a landmark that has been found. */
const worldOutAt = (landmark: LandmarkId, at = START): World => {
  const world = worldAt(LANDMARKS[landmark].near, at);

  return {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, landmark },
    },
    found: [landmark],
  };
};

/** Does the action and returns the world once the activity has finished. */
const complete = (world: World, at: number) => {
  const endsAt = world.creature.activity.endsAt ?? at;

  return { at: endsAt, world: advanceWorld(world, endsAt).world };
};

/** Does one thing time after time, each as soon as Bigfish may do it again. */
const keepDoing = (
  from: World,
  action: Action,
  times: number,
  restMs: number
) => {
  let world = from;
  let at = START;
  const outcomes: boolean[] = [];

  for (let round = 0; round < times; round += 1) {
    const attempt = act(world, action, at);
    outcomes.push(attempt.result.ok);
    const done = complete(attempt.world, at);
    ({ world } = done);
    at = done.at + restMs;
  }

  return { at, outcomes, world };
};

describe("going somewhere", () => {
  it("starts a walk that takes time", () => {
    const { result, world } = act(
      worldAt("hollow"),
      { place: "patch", type: "go_to" },
      START
    );

    expect(result.ok).toBeTruthy();
    expect(world.creature.activity).toMatchObject({
      kind: "walking",
      placeId: "hollow",
      route: ["hollow", "patch"],
    });
    expect(world.creature.activity.endsAt).toBeGreaterThan(START + 5 * SECOND);
  });

  it("reports the arrival once the walk is over", () => {
    const { world } = act(
      worldAt("hollow"),
      { place: "patch", type: "go_to" },
      START
    );

    const { events } = advanceWorld(world, START + 5 * MINUTE);
    expect(events).toMatchObject([
      { kind: "arrived", text: "Bigfish 到达了绿荫地。" },
    ]);
  });

  it("refuses a place Bigfish is already at, and that stings", () => {
    const before = worldAt("soak");

    const { result, world, events } = act(
      before,
      { place: "soak", type: "go_to" },
      START
    );

    expect(result).toStrictEqual({
      ok: false,
      reason: "You are already at 水塘.",
    });
    expect(world.creature.moodBump).toBeCloseTo(-REFUSAL_HIT);
    expect(world.creature.activity).toStrictEqual(before.creature.activity);
    expect(events.map((event) => event.kind)).toStrictEqual(["refused"]);
  });

  it("refuses a place that doesn't exist", () => {
    // Read from JSON, as an action from outside is: nothing has checked it.
    const action: Parameters<typeof act>[1] = JSON.parse(
      '{"place":"the moon","type":"go_to"}'
    );

    const { result } = act(worldAt("soak"), action, START);
    expect(result.ok).toBeFalsy();
  });

  it("stops Bigfish going back and forth to the same place", () => {
    let world = worldAt("soak");
    let at = START;
    const outcomes: boolean[] = [];

    // Up to the Patch and back down to the Soak, three times over.
    const trips: PlaceId[] = [
      "patch",
      "soak",
      "patch",
      "soak",
      "patch",
      "soak",
    ];

    for (const place of trips) {
      const attempt = act(world, { place, type: "go_to" }, at);
      outcomes.push(attempt.result.ok);
      ({ at, world } = complete(attempt.world, at));
    }

    const again = act(world, { place: "patch", type: "go_to" }, at);

    expect(outcomes).toStrictEqual([true, true, true, true, true, true]);
    expect(again.result).toStrictEqual({
      ok: false,
      reason: "You keep going back to 绿荫地. Try somewhere else.",
    });
    expect(again.events.at(-1)).toMatchObject({
      kind: "refused",
      text: "Bigfish nearly went back to 绿荫地 again, then stopped.",
    });
    expect(again.world.creature.activity).toMatchObject({
      kind: "idle",
      placeId: "soak",
    });
  });

  it("refuses anything new while Bigfish is busy, except talking", () => {
    const { world } = act(
      worldAt("hollow"),
      { place: "patch", type: "go_to" },
      START
    );

    const soon = START + SECOND;
    expect(
      act(world, { place: "cove", type: "go_to" }, soon).result.ok
    ).toBeFalsy();
    expect(act(world, { type: "use_place" }, soon).result.ok).toBeFalsy();
    expect(
      act(world, { minutes: 5, type: "wait" }, soon).result.ok
    ).toBeFalsy();

    const said = act(world, { text: "Nearly there.", type: "say" }, soon);
    expect(said.result.ok).toBeTruthy();
    expect(said.world.creature.activity.kind).toBe("walking");
  });
});

describe("using a place", () => {
  it("fills the need the place is for", () => {
    const hungry = worldAt("patch");
    hungry.creature.needs.belly = 0.2;
    const started = act(hungry, { type: "use_place" }, START);
    expect(started.world.creature.activity).toMatchObject({
      kind: "eat",
      rewarding: true,
    });
    const done = complete(started.world, START);
    expect(done.world.creature.needs.belly).toBeCloseTo(0.8);
    expect(done.world.creature.moodBump).toBeGreaterThan(0);
  });

  it("gives no lift for eating on a full belly", () => {
    const full = worldAt("patch");
    full.creature.needs.belly = 0.95;
    const started = act(full, { type: "use_place" }, START);
    expect(started.result.ok).toBeTruthy();
    expect(started.world.creature.activity.rewarding).toBeFalsy();
    expect(complete(started.world, START).world.creature.moodBump).toBe(0);
  });

  it("makes Bigfish wait before doing the same thing again", () => {
    const first = complete(
      act(worldAt("patch"), { type: "use_place" }, START).world,
      START
    );

    const tooSoon = act(
      first.world,
      { type: "use_place" },
      first.at + 10 * MINUTE
    );

    expect(tooSoon.result).toStrictEqual({
      ok: false,
      reason: "You did that not long ago. Give it another 35 分钟.",
    });

    const later = act(
      first.world,
      { type: "use_place" },
      first.at + USES.eat.cooldownSeconds * SECOND
    );

    expect(later.result.ok).toBeTruthy();
  });

  it("stops Bigfish doing the same thing over and over", () => {
    let world = worldAt("patch");
    let at = START;
    const outcomes: boolean[] = [];

    for (let round = 0; round < 4; round += 1) {
      const attempt = act(world, { type: "use_place" }, at);
      outcomes.push(attempt.result.ok);
      const done = complete(attempt.world, at);
      ({ world } = done);
      at = done.at + USES.eat.cooldownSeconds * SECOND;
    }

    expect(outcomes).toStrictEqual([true, true, true, false]);
  });

  it("has one thing to do at each place, and none anywhere else", () => {
    // Read from JSON, as a place an older world kept is: nothing has checked it.
    const elsewhere: PlaceId = JSON.parse('"the moon"');

    expect(PLACE_IDS.map((place) => offeredAt(place))).toStrictEqual([
      "nap",
      "eat",
      "gaze",
      "drink",
      "tinker",
      "listen",
      "greet",
      "paddle",
    ]);
    expect(() => offeredAt(elsewhere)).toThrow(
      "No use is defined for the moon."
    );
  });
});

describe("sitting with the animals", () => {
  it("takes a few minutes and fills the social need a little", () => {
    const lonely = worldAt("soak");
    lonely.creature.needs.social = 0.4;
    const { result, world } = act(lonely, { type: "watch" }, START);

    expect(result).toStrictEqual({
      ok: true,
      summary: "在水塘看frogs.",
    });
    expect(world.creature.activity).toMatchObject({
      endsAt: START + WATCH_SECONDS * SECOND,
      kind: "watching",
      rewarding: true,
    });
    expect(complete(world, START).world.creature.needs.social).toBeCloseTo(
      0.65
    );
  });

  it("is told afterwards, with what they were up to for Bigfish alone", () => {
    const { world } = act(worldAt("patch"), { type: "watch" }, START);
    const { events } = advanceWorld(world, START + WATCH_SECONDS * SECOND);

    expect(events).toHaveLength(1);
    expect(events[0]?.kind).toBe("finished");
    expect(events[0]?.text).toBe("Bigfish 在绿荫地和rabbits待在一起。");
    expect(events[0]?.aside).toMatch(/^\S.+\.$/u);
  });

  it("cannot be done where no animals live", () => {
    const { result, events } = act(worldAt("jetty"), { type: "watch" }, START);

    expect(result).toStrictEqual({
      ok: false,
      reason: "There are no animals to watch at 码头.",
    });
    expect(events.at(-1)?.kind).toBe("refused");
  });

  it("leaves them shy for a while, but only the ones Bigfish sat with", () => {
    const done = complete(
      act(worldAt("lookout"), { type: "watch" }, START).world,
      START
    );

    const again = act(done.world, { type: "watch" }, done.at + MINUTE);
    const later = done.at + WATCH_COOLDOWN_SECONDS * SECOND;

    expect(again.result).toMatchObject({
      ok: false,
      reason: expect.stringContaining("The birds have gone shy"),
    });
    expect(act(done.world, { type: "watch" }, later).result.ok).toBeTruthy();
    expect(
      act(
        { ...done.world, creature: worldAt("cove").creature },
        { type: "watch" },
        done.at + MINUTE
      ).result.ok
    ).toBeTruthy();
  });

  it("stops Bigfish sitting with the same animals over and over", () => {
    const { at, outcomes, world } = keepDoing(
      worldAt("soak"),
      { type: "watch" },
      3,
      WATCH_COOLDOWN_SECONDS * SECOND
    );

    const again = act(world, { type: "watch" }, at);

    expect(outcomes).toStrictEqual([true, true, true]);
    expect(again.result).toStrictEqual({
      ok: false,
      reason:
        "You have spent a lot of time with the frogs lately. Try something different.",
    });
    expect(again.events.at(-1)).toMatchObject({
      kind: "refused",
      text: "Bigfish has sat with the frogs a lot lately and left them to it.",
    });
  });
});

describe("sitting down to think", () => {
  it("takes a while, wherever Bigfish is, and feeds curiosity a little", () => {
    const before = worldAt("jetty");
    const set = act(before, { type: "think" }, START);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? START);

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "在码头坐着思考.",
    });
    expect((activity.endsAt ?? 0) - START).toBe(THINK_SECONDS * SECOND);
    expect(done.events.map((event) => event.text)).toStrictEqual([
      "Bigfish 在码头坐着思考了很久。",
    ]);
    expect(done.world.creature.needs.curiosity).toBeGreaterThan(
      advanceWorld(before, activity.endsAt ?? START).world.creature.needs
        .curiosity
    );
  });

  it("is not done again straight away", () => {
    const done = complete(
      act(worldAt("jetty"), { type: "think" }, START).world,
      START
    );

    const soon = act(done.world, { type: "think" }, done.at + MINUTE);

    const later = act(
      done.world,
      { type: "think" },
      done.at + THINK_COOLDOWN_SECONDS * SECOND
    );

    expect(soon.result).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Give it another"),
    });
    expect(later.result.ok).toBeTruthy();
  });

  it("can be done out at a landmark, and leaves Bigfish there", () => {
    const set = act(worldOutAt("bench"), { type: "think" }, START);
    const done = complete(set.world, START);

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "在岸边的长椅坐着思考.",
    });
    expect(done.world.creature.activity.landmark).toBe("bench");
  });
});

describe("looking, talking and waiting", () => {
  it("looks around a place once, then finds nothing new for a while", () => {
    const first = act(worldAt("shed"), { type: "inspect" }, START);
    expect(first.world.creature.activity.kind).toBe("inspecting");
    const done = complete(first.world, START);
    expect(
      act(done.world, { type: "inspect" }, done.at + SECOND).result.ok
    ).toBeFalsy();
    expect(
      act(
        done.world,
        { type: "inspect" },
        done.at + INSPECT_COOLDOWN_SECONDS * SECOND
      ).result.ok
    ).toBeTruthy();
  });

  it("remembers what Bigfish said", () => {
    const { world, events } = act(
      worldAt("jetty"),
      { text: "  G'day!  ", type: "say" },
      START
    );

    expect(world.said).toStrictEqual({ at: START, text: "G'day!" });
    expect(events).toMatchObject([
      { kind: "said", text: "Bigfish said: “G'day!”" },
    ]);
  });

  it("refuses to say nothing, or too much", () => {
    const world = worldAt("jetty");
    expect(
      act(world, { text: "   ", type: "say" }, START).result.ok
    ).toBeFalsy();
    const long = "a".repeat(SAY_MAX_LENGTH + 1);
    expect(
      act(world, { text: long, type: "say" }, START).result.ok
    ).toBeFalsy();
  });

  it("waits for a sensible length of time, and can be interrupted", () => {
    const waiting = act(
      worldAt("cove"),
      { minutes: 5000, type: "wait" },
      START
    ).world;

    expect(waiting.creature.activity).toMatchObject({
      endsAt: START + WAIT_MAX_MINUTES * MINUTE,
      kind: "waiting",
    });

    const moved = act(
      waiting,
      { place: "soak", type: "go_to" },
      START + SECOND
    );

    expect(moved.result.ok).toBeTruthy();
  });
});

describe("wandering off the track", () => {
  it("comes across the landmark near a place, and is told what it is", () => {
    const set = act(worldAt("patch"), { type: "wander" }, START);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? START);
    const [arrived] = done.events;

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "从绿荫地偏离小路溜达.",
    });
    expect(activity).toMatchObject({ finding: true, kind: "walking" });
    expect(arrived?.text).toBe("Bigfish 从绿荫地偏离小路，途中遇到了老果园。");
    expect(arrived?.aside).toBe(LANDMARKS.orchard.blurb);
    expect(done.world.creature.activity).toMatchObject({
      kind: "idle",
      landmark: "orchard",
      placeId: "patch",
    });
  });

  it("is a lift to the spirits and to curiosity, the first time", () => {
    const before = worldAt("soak");
    const set = act(before, { type: "wander" }, START);
    const done = complete(set.world, START);

    expect(done.world.found).toStrictEqual(["hives"]);
    expect(done.world.creature.moodBump).toBeGreaterThan(
      before.creature.moodBump
    );
    expect(done.world.creature.needs.curiosity).toBeGreaterThan(
      before.creature.needs.curiosity
    );
  });

  it("comes across no more than one in a day", () => {
    const found = complete(
      act(worldAt("patch"), { type: "wander" }, START).world,
      START
    );

    const later = found.at + MINUTE;

    const elsewhere = {
      ...found.world,
      creature: worldAt("soak", later).creature,
    };

    const today = act(elsewhere, { type: "wander" }, later);
    const tomorrow = act(elsewhere, { type: "wander" }, later + DAY_MS);

    expect(today.world.creature.activity.kind).toBe("wandering");
    expect(today.world.found).toStrictEqual(["orchard"]);
    expect(tomorrow.world.creature.activity).toMatchObject({ finding: true });
    expect(tomorrow.world.found).toStrictEqual(["orchard", "hives"]);
  });

  it("goes back out to one Bigfish knows, as often as Bigfish likes", () => {
    const known = { ...worldAt("lookout"), found: ["cairn" as const] };
    const set = act(known, { type: "wander" }, START);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? START);

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "正往石堆走去.",
    });
    expect(activity.finding).toBeUndefined();
    expect(set.world.cooldowns).toStrictEqual(known.cooldowns);
    expect(done.events.map((event) => event.text)).toStrictEqual([
      "Bigfish 到达了石堆。",
    ]);
    expect(done.events[0]?.aside).toBeUndefined();
  });

  it("is a turn about the place where there is nothing to come across", () => {
    const set = act(worldAt("shed"), { type: "wander" }, START);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? START);
    const [told] = done.events;

    expect(activity.kind).toBe("wandering");
    expect((activity.endsAt ?? 0) - START).toBe(WANDER_SECONDS * SECOND);
    expect(told?.text).toBe("Bigfish 在棚屋四处溜达了一圈。");
    expect(told?.aside).toMatch(/^The wander took in /u);
    expect(done.world.creature.activity.landmark).toBeUndefined();
  });

  it("leaves a while between one turn about a place and the next", () => {
    const done = complete(
      act(worldAt("cafe"), { type: "wander" }, START).world,
      START
    );

    const soon = act(done.world, { type: "wander" }, done.at + MINUTE);

    const later = act(
      done.world,
      { type: "wander" },
      done.at + WANDER_COOLDOWN_SECONDS * SECOND
    );

    expect(soon.result).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Give it another"),
    });
    expect(later.result.ok).toBeTruthy();
  });

  it("stops Bigfish wandering off from the same place over and over", () => {
    const { at, outcomes, world } = keepDoing(
      worldAt("shed"),
      { type: "wander" },
      3,
      WANDER_COOLDOWN_SECONDS * SECOND
    );

    const again = act(world, { type: "wander" }, at);

    expect(outcomes).toStrictEqual([true, true, true]);
    expect(again.result).toStrictEqual({
      ok: false,
      reason:
        "You have wandered off from 棚屋 a lot lately. Try something different.",
    });
    expect(again.events.at(-1)).toMatchObject({
      kind: "refused",
      text: "Bigfish has wandered off from 棚屋 a lot lately and stayed put.",
    });
  });
});

/** Every five minutes of four days, while Bigfish is up. */
const WAKING = Array.from(
  { length: (4 * DAY_MS) / (5 * MINUTE) },
  (_, step) => START + step * 5 * MINUTE
).filter((at) => !isSleepTime(at));

/** A waking moment when the rock pools are as asked. */
const poolsWhen = (wanted: (dryMs: number) => boolean): number => {
  const found = WAKING.find((at) => wanted(dryFor("pools", at, SEED)));

  if (found === undefined) {
    throw new Error("The rock pools are never as asked.");
  }

  return found;
};

const HOUR_DRY = 60 * MINUTE;

/** Bigfish at the Cove, knowing of both the things off the track from it. */
const knowingCove = (at: number): World => ({
  ...worldAt("cove", at),
  found: ["boat", "pools"],
});

describe("wandering down to the rock pools", () => {
  const low = poolsWhen((dry) => dry > HOUR_DRY);
  const high = poolsWhen((dry) => dry === 0);

  it("comes across them from the Cove while the tide is out", () => {
    const set = act(worldAt("cove", low), { type: "wander" }, low);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? low);

    expect(activity).toMatchObject({ finding: true, landmark: "pools" });
    expect(done.events[0]?.text).toBe(
      "Bigfish 从海湾偏离小路，途中遇到了岩石池。"
    );
    expect(done.events[0]?.aside).toBe(LANDMARKS.pools.blurb);
    expect(done.world.found).toStrictEqual(["pools"]);
    expect(done.world.creature.activity).toMatchObject({ landmark: "pools" });
  });

  it("comes across the beached boat while the sea is over them", () => {
    const set = act(worldAt("cove", high), { type: "wander" }, high);

    expect(set.world.creature.activity).toMatchObject({
      finding: true,
      landmark: "boat",
    });
    expect(set.world.found).toStrictEqual(["boat"]);
  });

  it("goes back out to them at low water, and to the boat the rest of the time", () => {
    const out = act(knowingCove(low), { type: "wander" }, low);
    const up = act(knowingCove(high), { type: "wander" }, high);

    expect(out.result).toStrictEqual({
      ok: true,
      summary: "正往岩石池走去.",
    });
    expect(out.world.creature.activity.landmark).toBe("pools");
    expect(up.world.creature.activity.landmark).toBe("boat");
    expect(up.world.creature.activity.finding).toBeUndefined();
  });

  it("does not set off for them with the sea about to come back", () => {
    const closing = poolsWhen((dry) => dry > 0 && dry < 15 * MINUTE);

    // Bigfish knows the pools and has come across something already today.
    const world: World = {
      ...worldAt("cove", closing),
      found: ["pools"],
      foundOn: dayIndex(closing),
    };

    const set = act(world, { type: "wander" }, closing);

    expect(isUncovered("pools", closing, SEED)).toBeTruthy();
    expect(set.world.creature.activity.kind).toBe("wandering");
    expect(set.world.creature.activity.landmark).toBeUndefined();
  });
});

describe("the sea coming back over the rock pools", () => {
  const low = poolsWhen((dry) => dry > HOUR_DRY);
  const high = poolsWhen((dry) => dry === 0);

  it("walks Bigfish back up to the Cove, and says so", () => {
    const turned = turnBack(worldOutAt("pools", high), high);
    const walk = turned?.world.creature.activity;

    const back = advanceWorld(
      turned?.world ?? worldAt("cove"),
      walk?.endsAt ?? 0
    );

    expect(turned?.events).toStrictEqual([
      {
        at: high,
        kind: "happened",
        text: "The tide came in over 岩石池, and Bigfish went back up to 海湾.",
      },
    ]);
    expect(walk).toMatchObject({
      kind: "walking",
      leaving: "pools",
      route: ["cove"],
    });
    expect(walk?.endsAt).toBe(
      high + walkDuration({ leaving: "pools", route: ["cove"] })
    );
    expect(back.world.creature.activity).toMatchObject({
      kind: "idle",
      placeId: "cove",
    });
    expect(back.world.creature.activity.landmark).toBeUndefined();
  });

  it("leaves Bigfish be while the pools are dry, and anywhere else", () => {
    expect(turnBack(worldOutAt("pools", low), low)).toBeNull();
    expect(turnBack(worldOutAt("boat", high), high)).toBeNull();
    expect(turnBack(worldAt("cove", high), high)).toBeNull();
  });

  it("lets Bigfish finish what it is doing first", () => {
    const out = worldOutAt("pools", high);

    const busy: World = {
      ...out,
      creature: {
        ...out.creature,
        activity: {
          ...out.creature.activity,
          endsAt: high + 2 * MINUTE,
          kind: "inspecting",
        },
      },
    };

    expect(turnBack(busy, high)).toBeNull();
    expect(turnBack(busy, high + 2 * MINUTE)).not.toBeNull();
  });

  it("does not turn round a walk that is already on its way", () => {
    const turned = turnBack(worldOutAt("pools", high), high);

    expect(turned).not.toBeNull();
    expect(turnBack(turned?.world ?? worldAt("cove"), high)).toBeNull();
  });
});

describe("out at a landmark", () => {
  it("lets Bigfish look around, and tells what stands there", () => {
    const set = act(worldOutAt("hives"), { type: "inspect" }, START);
    const { activity } = set.world.creature;
    const done = advanceWorld(set.world, activity.endsAt ?? START);
    const [told] = done.events;

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "在蜂箱仔细打量着周围.",
    });
    expect(told?.text).toBe("Bigfish 在蜂箱仔细打量了周围。");
    expect(told?.aside).toMatch(/^There (?:is|are) /u);
    expect(told?.aside).not.toMatch(/frogs|rabbits|birds|fish/iu);
    expect(done.world.creature.activity.landmark).toBe("hives");
  });

  it("keeps a look round there apart from a look round the place", () => {
    const looked = complete(
      act(worldOutAt("hives"), { type: "inspect" }, START).world,
      START
    );

    const back = { ...looked.world, creature: worldAt("soak").creature };

    expect(
      act(looked.world, { type: "inspect" }, looked.at + SECOND).result.ok
    ).toBeFalsy();
    expect(
      act(back, { type: "inspect" }, looked.at + SECOND).result.ok
    ).toBeTruthy();
  });

  it("lets Bigfish sit a while and talk, and stay where Bigfish is", () => {
    const waited = act(
      worldOutAt("bench"),
      { minutes: 5, type: "wait" },
      START
    );

    const said = act(worldOutAt("bench"), { text: "Hm.", type: "say" }, START);

    expect(waited.world.creature.activity).toMatchObject({
      kind: "waiting",
      landmark: "bench",
    });
    expect(complete(waited.world, START).world.creature.activity.landmark).toBe(
      "bench"
    );
    expect(said.result.ok).toBeTruthy();
  });

  it("has nothing to use, nobody to sit with and no further to go", () => {
    const out = worldOutAt("boat");

    const away: ActionResult = {
      ok: false,
      reason: "You are out at 搁浅的船. That can only be done back at 海湾.",
    };

    expect(act(out, { type: "use_place" }, START).result).toStrictEqual(away);
    expect(act(out, { type: "watch" }, START).result).toStrictEqual(away);
    expect(act(out, { type: "wander" }, START).result).toMatchObject({
      ok: false,
      reason: expect.stringContaining("no further to go"),
    });
  });

  it("has no computer and no workbench, even beside where they are", () => {
    const beside = (placeId: PlaceId): World => ({
      ...worldAt(placeId),
      creature: {
        ...worldAt(placeId).creature,
        activity: {
          endsAt: null,
          kind: "idle",
          landmark: "wall",
          placeId,
          startedAt: START,
        },
      },
    });

    expect(
      act(beside("cafe"), { topic: "boats", type: "browse" }, START).result.ok
    ).toBeFalsy();
    expect(
      act(beside("shed"), { type: "make", what: "a boat" }, START).result.ok
    ).toBeFalsy();
  });

  it("is out in the open, whatever cover the place has", () => {
    const { activity } = worldOutAt("cairn").creature;

    expect(isUnderCover(worldAt("lookout").creature.activity)).toBeTruthy();
    expect(isUnderCover(activity)).toBeFalsy();
  });

  it("is a walk back to the place it is off the track from", () => {
    const set = act(
      worldOutAt("orchard"),
      { place: "patch", type: "go_to" },
      START
    );

    const { activity } = set.world.creature;
    const done = complete(set.world, START);

    expect(set.result).toStrictEqual({
      ok: true,
      summary: "正往绿荫地走去.",
    });
    expect((activity.endsAt ?? 0) - START).toBe(
      walkDuration({ landmark: "orchard", route: ["patch"] })
    );
    expect(done.world.creature.activity).toStrictEqual({
      endsAt: null,
      kind: "idle",
      placeId: "patch",
      startedAt: done.at,
    });
  });

  it("is a longer walk to anywhere else, back by way of the place", () => {
    const set = act(
      worldOutAt("orchard"),
      { place: "hollow", type: "go_to" },
      START
    );

    const { activity } = set.world.creature;
    const done = complete(set.world, START);

    expect((activity.endsAt ?? 0) - START).toBeGreaterThan(
      routeDuration(findRoute("patch", "hollow"))
    );
    expect(done.world.creature.activity).toMatchObject({
      kind: "idle",
      placeId: "hollow",
    });
    expect(done.world.creature.activity.landmark).toBeUndefined();
  });

  it("is where Bigfish walks home from at bedtime, even from beside the bed", () => {
    const bedtime = START + AWAKE_MS;
    const put = putToBed(worldOutAt("wall", bedtime), bedtime);
    const { activity } = put.world.creature;

    expect(activity).toMatchObject({
      kind: "walking",
      leaving: "wall",
      placeId: HOME,
    });
    expect((activity.endsAt ?? 0) - bedtime).toBe(
      walkDuration({ landmark: "wall", route: [HOME] })
    );
  });
});

describe("looking something up", () => {
  const browse = { topic: "why the tide goes out", type: "browse" } as const;

  it("sits Bigfish at the old computer for a while, which feeds curiosity", () => {
    const hungry = worldAt("cafe");
    hungry.creature.needs.curiosity = 0.2;
    const { result, world } = act(hungry, browse, START);
    const after = complete(world, START);

    expect(result).toStrictEqual({
      ok: true,
      summary: "在咖啡馆的旧电脑上查资料.",
    });
    expect(world.creature.activity).toMatchObject({
      endsAt: START + BROWSE_SECONDS * SECOND,
      kind: "browsing",
    });
    expect(after.world.creature.needs.curiosity).toBeCloseTo(0.6);
  });

  it("can only be done where the computer is", () => {
    const { events, result, world } = act(worldAt("shed"), browse, START);

    expect(result).toStrictEqual({
      ok: false,
      reason:
        "There is nothing to look things up on here. The old computer is at 咖啡馆.",
    });
    expect(events.map((event) => event.kind)).toStrictEqual(["refused"]);
    expect(world.creature.activity.kind).toBe("idle");
  });

  it("needs something to look up, and not too much of it", () => {
    const nothing = act(worldAt("cafe"), { ...browse, topic: "  " }, START);

    const tooMuch = act(
      worldAt("cafe"),
      { ...browse, topic: "tides ".repeat(20) },
      START
    );

    expect(nothing.result.ok).toBeFalsy();
    expect(tooMuch.result).toMatchObject({
      ok: false,
      reason:
        "That is too much to look up at once. Keep it to 80 characters or fewer.",
    });
  });

  it("gives the old computer a long rest between goes", () => {
    const first = complete(act(worldAt("cafe"), browse, START).world, START);

    const soon = act(first.world, browse, first.at + 15 * MINUTE);
    const later = act(first.world, browse, first.at + 60 * MINUTE);

    expect(soon.result).toStrictEqual({
      ok: false,
      reason:
        "The old computer is having a rest after last time. Give it another 45 分钟.",
    });
    expect(later.result.ok).toBeTruthy();
  });
});

describe("writing something for X", () => {
  const post = {
    text: "The tide went out and left a crab.",
    type: "post",
  } as const;

  const reply = {
    text: "It was a small one.",
    to: "@sam",
    type: "reply",
  } as const;

  const refused = (text: string) =>
    act(worldAt("cafe"), { ...post, text }, START);

  it("has Bigfish stop with the phone for a little while, which is a little company", () => {
    const lonely = worldAt("shed");
    lonely.creature.needs.social = 0.2;
    const { events, result, world } = act(lonely, post, START);
    const after = complete(world, START);

    expect(result).toStrictEqual({
      ok: true,
      summary: "在棚屋用手机写东西.",
    });
    expect(events).toStrictEqual([]);
    expect(world.creature.activity).toStrictEqual({
      endsAt: START + POST_SECONDS * SECOND,
      kind: "posting",
      placeId: "shed",
      startedAt: START,
    });
    expect(after.world.creature.needs.social).toBeCloseTo(0.35, 2);
  });

  it("can be done anywhere, and out at a landmark, where it leaves Bigfish", () => {
    for (const place of PLACE_IDS) {
      expect(act(worldAt(place), reply, START).result.ok).toBeTruthy();
    }

    const out = act(worldOutAt("bench"), post, START);
    const done = complete(out.world, START);

    expect(out.result.ok).toBeTruthy();
    expect(out.world.creature.activity.landmark).toBe("bench");
    expect(done.world.creature.activity.landmark).toBe("bench");
  });

  it("may be done again straight away, as far as the world is concerned", () => {
    const first = complete(act(worldAt("cafe"), post, START).world, START);

    expect(act(first.world, post, first.at).result.ok).toBeTruthy();
  });

  it("is written in the logs as what it is, with its words", () => {
    expect(labelAction(post)).toBe('post "The tide went out and left a crab."');
    expect(labelAction(reply)).toBe('reply @sam "It was a small one."');
  });

  it("is turned away whole if the words could not go out", () => {
    const muddled = refused(" \n ");

    expect(muddled.result).toStrictEqual({
      ok: false,
      reason: "You got your phone out with nothing to write.",
    });
    expect(muddled.events.map((event) => event.text)).toStrictEqual([
      "Bigfish got the phone out to write something and got in a muddle.",
    ]);
    expect(muddled.world.creature.activity.kind).toBe("idle");
    expect(refused("x".repeat(281)).result).toStrictEqual({
      ok: false,
      reason:
        "That is too long for one post. Keep it to 280 characters or fewer.",
    });
    expect(refused("More at pikku.world").result).toStrictEqual({
      ok: false,
      reason:
        "A post cannot carry a web address, or anything that looks like one. Leave it out, and put a space after every full stop.",
    });
  });

  it("is turned away as an answer if it names nobody who could be answered", () => {
    const { events, result } = act(
      worldAt("cafe"),
      { ...reply, to: "the one who wrote" },
      START
    );

    expect(result).toStrictEqual({
      ok: false,
      reason:
        "There is nobody by that name to answer. Name them as they are named to you.",
    });
    expect(events.map((event) => event.kind)).toStrictEqual(["refused"]);
  });
});

describe("bedtime", () => {
  const bedtime = START + AWAKE_MS;

  it("walks Bigfish home, then sleeps until the next waking", () => {
    const walkingHome = putToBed(worldAt("soak", bedtime), bedtime).world;
    expect(walkingHome.creature.activity).toMatchObject({
      kind: "walking",
      route: ["soak", "patch", HOME],
    });

    const arrival = walkingHome.creature.activity.endsAt ?? 0;
    const asleep = putToBed(walkingHome, arrival);
    expect(asleep.world.creature.activity).toStrictEqual({
      endsAt: bedtime + SLEEP_MS,
      kind: "sleeping",
      placeId: HOME,
      startedAt: arrival,
    });
    expect(asleep.events.map((event) => event.kind)).toStrictEqual([
      "arrived",
      "slept",
    ]);
  });

  it("changes nothing when Bigfish is already asleep or still busy", () => {
    const asleep = putToBed(worldAt(HOME, bedtime), bedtime).world;
    expect(
      putToBed(asleep, bedtime + MINUTE).world.creature.activity
    ).toStrictEqual(asleep.creature.activity);

    const eating = act(
      worldAt("patch", bedtime),
      { type: "use_place" },
      bedtime
    ).world;

    expect(
      putToBed(eating, bedtime + SECOND).world.creature.activity.kind
    ).toBe("eat");
  });

  it("wakes Bigfish half an hour on", () => {
    const asleep = putToBed(worldAt(HOME, bedtime), bedtime).world;
    const { world, events } = advanceWorld(asleep, bedtime + SLEEP_MS);
    expect(world.creature.activity.kind).toBe("idle");
    expect(events).toMatchObject([
      { kind: "woke", text: "Bigfish 醒了过来。" },
    ]);
  });

  it("keeps Bigfish in bed for as long as asked, to the first waking after", () => {
    const until = START + 2 * DAY_MS + HOUR;
    const asleep = putToBed(worldAt(HOME, bedtime), bedtime, until).world;

    expect(asleep.creature.activity.endsAt).toBe(
      START + 2 * DAY_MS + WAKE_EVERY_MS
    );
  });

  it("lets Bigfish up at once from a long sleep, if it is no time for sleep", () => {
    const midday = START + AWAKE_MS / 2;
    const kept = putToBed(worldAt(HOME, START), START, START + 9 * DAY_MS);
    const { world, events } = rouse(kept.world, midday);

    expect(kept.world.creature.activity.endsAt).toBe(
      START + 9 * DAY_MS + WAKE_EVERY_MS
    );
    expect(world.creature.activity).toMatchObject({
      kind: "idle",
      placeId: HOME,
    });
    expect(events).toStrictEqual([
      { at: midday, kind: "woke", text: "Bigfish 醒了过来。" },
    ]);
  });

  it("lets Bigfish up later, at the first waking after a moment that is given", () => {
    const midday = START + AWAKE_MS / 2;
    const kept = putToBed(worldAt(HOME, START), START, START + 9 * DAY_MS);
    const { world, events } = rouse(kept.world, midday, START + DAY_MS + HOUR);

    expect(world.creature.activity).toMatchObject({
      endsAt: START + DAY_MS + WAKE_EVERY_MS,
      kind: "sleeping",
    });
    expect(events).toStrictEqual([]);
  });

  it("lets a long sleep end with the sleep that is under way", () => {
    const sleeping = bedtime + 10 * MINUTE;
    const kept = putToBed(worldAt(HOME, START), START, START + 9 * DAY_MS);
    const { world, events } = rouse(kept.world, sleeping);

    expect(world.creature.activity).toMatchObject({
      endsAt: bedtime + SLEEP_MS,
      kind: "sleeping",
    });
    expect(events).toStrictEqual([]);
  });

  it("leaves an ordinary sleep, and a Bigfish who is up, alone", () => {
    const asleep = putToBed(worldAt(HOME, bedtime), bedtime).world;
    const up = worldAt("cove", START);

    expect(
      rouse(asleep, bedtime + MINUTE).world.creature.activity
    ).toStrictEqual(asleep.creature.activity);
    expect(rouse(up, START + MINUTE).world.creature.activity).toStrictEqual(
      up.creature.activity
    );
  });

  it("says so when Bigfish turns in before bedtime", () => {
    const midday = START + AWAKE_MS / 2;
    const { events } = putToBed(worldAt(HOME, midday), midday, midday + 1);

    expect(events).toMatchObject([
      { kind: "slept", text: "Bigfish was worn out and turned in early." },
    ]);
  });
});

describe("making something", () => {
  const make = { type: "make", what: "a kite out of leaves" } as const;

  it("sets Bigfish to work at the workbench for a good while", () => {
    const bored = worldAt("shed");
    bored.creature.needs.curiosity = 0.2;
    const { result, world } = act(bored, make, START);
    const after = advanceWorld(world, START + MAKE_SECONDS * SECOND);

    expect(result).toStrictEqual({
      ok: true,
      summary: "在棚屋的工作台上做东西.",
    });
    expect(world.creature.activity).toMatchObject({
      endsAt: START + MAKE_SECONDS * SECOND,
      kind: "making",
      rewarding: true,
    });
    expect(after.world.creature.needs.curiosity).toBeCloseTo(0.7);
    expect(after.events.map((event) => event.text)).toContain(
      "Bigfish 在棚屋的工作台上放下了工具。"
    );
  });

  it("can only be done where the workbench is", () => {
    const { events, result, world } = act(worldAt("cafe"), make, START);

    expect(result).toStrictEqual({
      ok: false,
      reason:
        "There is nothing to make things with here. The workbench is in 棚屋.",
    });
    expect(events.map((event) => event.kind)).toStrictEqual(["refused"]);
    expect(world.creature.activity.kind).toBe("idle");
  });

  it("needs something to make, said in a few words", () => {
    const nothing = act(worldAt("shed"), { ...make, what: "  " }, START);

    const tooMuch = act(
      worldAt("shed"),
      { ...make, what: "a kite ".repeat(20) },
      START
    );

    expect(nothing.result.ok).toBeFalsy();
    expect(tooMuch.result).toMatchObject({
      ok: false,
      reason:
        "That is too much to make at once. Say it in 80 characters or fewer.",
    });
  });

  it("has done a day's making with one thing, and keeps another idea for tomorrow", () => {
    const first = complete(act(worldAt("shed"), make, START).world, START);
    const sameDay = act(first.world, make, START + 10 * 60 * MINUTE);
    const nextDay = act(first.world, make, START + DAY_MS);

    expect(sameDay.result).toStrictEqual({
      ok: false,
      reason: "Today's making is done. This idea will keep until tomorrow.",
    });
    expect(sameDay.events.map((event) => event.text)).toStrictEqual([
      "Bigfish came to the workbench with another idea, and kept it for tomorrow.",
    ]);
    expect(nextDay.result.ok).toBeTruthy();
  });

  it("is a different thing from tinkering, which stays as it was", () => {
    const made = complete(act(worldAt("shed"), make, START).world, START);
    const tinkering = act(made.world, { type: "use_place" }, made.at);

    expect(tinkering.result).toStrictEqual({
      ok: true,
      summary: "在棚屋摆弄.",
    });
  });
});
