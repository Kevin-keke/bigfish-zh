import type { AdminGift, AdminPage } from "../../src/world/admin.ts";
import { dayStartAt } from "../../src/world/clock.ts";

/** A real moment for the fixtures: 14 November 2023, 22:13:20 UTC. */
export const NOW = 1_700_000_000_000;

const MINUTE = 60_000;

/** A page as a Bigfish that is up and running answers it. */
export const A_PAGE: AdminPage = {
  island: {
    at: dayStartAt(NOW) + 485 * MINUTE,
    clockScale: 1,
    day: 2,
    doing: "Watching the frogs at the Hollow",
  },
  loop: {
    busy: ["gift"],
    cachedShare: 0.8,
    failed: [],
    failures: 0,
    lastTurn: {
      action: "watch",
      error: null,
      ms: 5000,
      ok: true,
      realAt: NOW - MINUTE,
    },
    nextBeatAt: 0,
    pending: null,
    standIn: false,
    tickedAt: NOW - 3000,
    turns: 76,
  },
  models: {
    judge: "gpt-6-luna",
    maker: "gpt-6-luna",
    mind: "gpt-6-luna",
    reader: "gpt-6-luna",
    sleep: "gpt-6.1-terra",
  },
  money: {
    budget: 10,
    dayEndsAt: NOW + 106 * MINUTE + 40_000,
    days: [],
    ever: 0.64,
    spent: false,
    spentToday: 0.084,
  },
  now: NOW,
  paused: null,
  running: {
    budget: 10,
    clockScale: 1,
    defaults: { budget: 10, clockScale: 1 },
  },
  sessions: { making: null, mind: null },
  watch: { tells: true, trouble: null },
};

/** A note Bigfish kept, which anyone can see. */
export const A_NOTE: AdminGift = {
  caption: null,
  from: "Sam",
  id: "0b9f6c1e-52a7-4d0c-9e8b-3a1f5c7d2e4b",
  kind: "note",
  leftAt: NOW,
  note: "Hello from the mainland!",
  pictured: false,
  place: "jetty",
  shown: true,
  state: "kept",
};

/** A picture Bigfish kept. */
export const A_PICTURE: AdminGift = {
  caption: "A capybara asleep in the sun.",
  from: "Kim",
  id: "7d2e4b0b-9f6c-41e5-a2a7-4d0c9e8b3a1f",
  kind: "picture",
  leftAt: NOW - 60 * MINUTE,
  note: null,
  pictured: true,
  place: "cove",
  shown: true,
  state: "kept",
};

/** Something the check turned away, of which nothing is kept. */
export const A_REFUSAL: AdminGift = {
  caption: null,
  from: "",
  id: "3a1f5c7d-2e4b-40b9-8f6c-1e52a74d0c9e",
  kind: "note",
  leftAt: NOW - 120 * MINUTE,
  note: null,
  pictured: false,
  place: null,
  shown: false,
  state: "refused",
};
