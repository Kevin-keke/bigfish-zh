import { describe, expect, it } from "bun:test";

import {
  reportGifts,
  reportRemoval,
  reportStatus,
} from "../../scripts/admin/report.ts";
import { A_NOTE, A_PAGE, A_PICTURE, A_REFUSAL, NOW } from "./fixtures.ts";

const LAYOUT = { origin: "https://bigfish.example", zone: "UTC" };

describe("the gifts, as the admin commands list them", () => {
  it("come newest first, each with what it says and the ID to remove it by", () => {
    const gifts = [A_NOTE, A_PICTURE, A_REFUSAL];

    expect(reportGifts({ gifts, total: 41 }, LAYOUT)).toBe(
      [
        "The latest 3 of 41 left at https://bigfish.example, newest first:",
        "",
        "Kept: a note from Sam at 码头, left 14 Nov, 22:13, on the gifts page for anyone to see",
        "  “Hello from the mainland!”",
        "  ID 0b9f6c1e-52a7-4d0c-9e8b-3a1f5c7d2e4b",
        "",
        "Kept: a picture from Kim at 海湾, left 14 Nov, 21:13, on the gifts page for anyone to see",
        "  It shows: A capybara asleep in the sun.",
        "  https://bigfish.example/api/gifts/7d2e4b0b-9f6c-41e5-a2a7-4d0c9e8b3a1f.jpg",
        "  ID 7d2e4b0b-9f6c-41e5-a2a7-4d0c9e8b3a1f",
        "",
        "Refused at the door: a note, left 14 Nov, 20:13",
        "  ID 3a1f5c7d-2e4b-40b9-8f6c-1e52a74d0c9e",
      ].join("\n")
    );
  });

  it("say when that is all of them, and when there are none", () => {
    const all = reportGifts({ gifts: [A_REFUSAL], total: 1 }, LAYOUT);

    expect(all.split("\n")[0]).toBe(
      "All 1 left at https://bigfish.example, newest first:"
    );
    expect(reportGifts({ gifts: [], total: 0 }, LAYOUT)).toBe(
      "Nothing has been left at https://bigfish.example."
    );
  });

  it("give no address for a picture that nobody can see", () => {
    const waiting = { ...A_PICTURE, shown: false, state: "waiting" as const };
    const said = reportGifts({ gifts: [waiting], total: 1 }, LAYOUT);

    expect(said).toContain("Waiting to be found: a picture from Kim");
    expect(said).not.toContain(".jpg");
  });
});

describe("a gift that has been removed", () => {
  it("is told as it was, with how much of the diary went with it", () => {
    expect(reportRemoval(A_NOTE, 1, LAYOUT)).toBe(
      [
        "Removed from https://bigfish.example: a note from Sam at 码头. It was kept.",
        "  “Hello from the mainland!”",
        "The line that told of it went from the diary.",
      ].join("\n")
    );
    expect(reportRemoval(A_REFUSAL, 0, LAYOUT)).toBe(
      [
        "Removed from https://bigfish.example: a note. It was refused at the door.",
        "Nothing in the diary told of it.",
      ].join("\n")
    );
  });

  it("is told with how many lines went, when more than one did", () => {
    expect(reportRemoval(A_PICTURE, 3, LAYOUT)).toBe(
      [
        "Removed from https://bigfish.example: a picture from Kim at 海湾. It was kept.",
        "  It shows: A capybara asleep in the sun.",
        "The 3 lines that told of it went from the diary.",
      ].join("\n")
    );
  });
});

describe("how Bigfish is doing, as the admin commands say it", () => {
  it("is the island, the loop and the money, a line each", () => {
    expect(reportStatus(A_PAGE, LAYOUT)).toBe(
      [
        "Bigfish at https://bigfish.example",
        "Running.",
        "Island time: 2:05 pm, day 2, clock at 1×",
        "Doing: Watching the frogs at the Hollow",
        "Mind: gpt-6-luna, 76 turns so far",
        "Last tick: 3 s ago",
        "Last turn: 1 min ago, took 5 s: watch",
        "Under way now: looking at a gift",
        "Watch: All is well. Word is sent if that changes.",
        "Spent today: $0.084 of $10.00, until 15 Nov, 00:00",
        "Spent ever: $0.64",
      ].join("\n")
    );
  });

  it("says when Bigfish is paused, and when turns are going wrong", () => {
    const said = reportStatus(
      {
        ...A_PAGE,
        loop: { ...A_PAGE.loop, failures: 3 },
        paused: { since: NOW - 120_000 },
      },
      LAYOUT
    );

    expect(said).toContain(
      "Paused 2 min ago. Bigfish sleeps until resumed, and nothing that costs money is started."
    );
    expect(said).toContain("Turns failed in a row: 3");
  });

  it("says what the watch makes of things, and when nobody is told", () => {
    const trouble = "Bigfish's mind has failed 5 turns in a row.";

    const lines = [
      { tells: true, trouble },
      { tells: false, trouble },
      { tells: false, trouble: null },
      undefined,
    ].map((watch) => reportStatus({ ...A_PAGE, watch }, LAYOUT).split("\n")[8]);

    expect(lines).toStrictEqual([
      "Watch: Bigfish's mind has failed 5 turns in a row.",
      "Watch: Bigfish's mind has failed 5 turns in a row. Nobody is told: ALERT_WEBHOOK_URL is not set.",
      "Watch: All is well. Nobody is told if that changes: ALERT_WEBHOOK_URL is not set.",
      "Watch: This Bigfish keeps no watch yet.",
    ]);
  });

  it("says how Bigfish is getting on at X, where Bigfish has a name there", () => {
    const x = {
      account: { handle: "bigfish_world", since: NOW - 3 * 3_600_000 },
      handle: "bigfish_world",
      posts: 1,
      read: 4,
      replies: 2,
      trouble: null,
      waiting: 1,
    };

    const well = reportStatus({ ...A_PAGE, x }, LAYOUT).split("\n");

    const badly = reportStatus(
      {
        ...A_PAGE,
        x: {
          ...x,
          account: null,
          trouble: { at: NOW - 300_000, why: "X answered 401." },
        },
      },
      LAYOUT
    ).split("\n");

    expect(well[9]).toBe(
      "X: Signed in as @bigfish_world, 3 h ago. 1 of 3 posts and 2 of 100 answers written. 1 waiting for an answer. 4 read from X."
    );
    expect(well).toHaveLength(12);
    expect(badly.slice(9, 11)).toStrictEqual([
      "X: Not signed in. Bigfish is to be @bigfish_world there. 1 of 3 posts and 2 of 100 answers written. 1 waiting for an answer. 4 read from X.",
      "Trouble at X: X answered 401. (5 min ago)",
    ]);
  });

  it("says nothing of X for a Bigfish that has no name there", () => {
    const off = {
      account: null,
      handle: null,
      posts: 0,
      read: 0,
      replies: 0,
      trouble: null,
      waiting: 0,
    };

    expect(reportStatus({ ...A_PAGE, x: off }, LAYOUT)).toBe(
      reportStatus(A_PAGE, LAYOUT)
    );
    expect(reportStatus(A_PAGE, LAYOUT)).not.toContain("X:");
  });

  it("says that a paused Bigfish is not watched", () => {
    const said = reportStatus(
      { ...A_PAGE, paused: { since: NOW - 120_000 } },
      LAYOUT
    );

    expect(said).toContain("Watch: Not kept while Bigfish is paused.");
  });
});
