import { describe, expect, it } from "bun:test";

import {
  DAYS_TO_LAST,
  INTEREST_HALF_LIFE_DAYS,
  INTEREST_SLOTS,
  LASTING_HALF_LIFE_DAYS,
  SUBJECTS_PER_SLEEP,
  feed,
  isLasting,
  keenest,
  lastingOf,
  takenFrom,
  tidySubject,
  weightOn,
} from "../../src/server/memory/interests.ts";

describe("a subject Bigfish is curious about", () => {
  it("is kept as a couple of plain lower-case words", () => {
    expect(tidySubject("  Tide Pools! ")).toBe("tide pools");
    expect(tidySubject("giant river otters of Peru")).toBe("giant river");
    expect(tidySubject("sea-shells")).toBe("sea-shells");
  });

  it("is not kept if nothing usable is left of it", () => {
    expect(tidySubject("42")).toBeNull();
    expect(tidySubject("1920s music")).toBeNull();
    expect(tidySubject("ok")).toBeNull();
    expect(tidySubject("https://example.com/")).toBeNull();
    expect(
      tidySubject("pneumonoultramicroscopicsilicovolcanoconiosis")
    ).toBeNull();
  });

  it("loses half its pull in a half-life", () => {
    const interest = {
      days: 1,
      fedOn: 3,
      subject: "tides",
      touchedOn: 3,
      weight: 1,
    };

    expect(weightOn(interest, 3)).toBe(1);
    expect(weightOn(interest, 3 + INTEREST_HALF_LIFE_DAYS)).toBeCloseTo(0.5);
    expect(weightOn(interest, 1)).toBe(1);
  });
});

describe("what Bigfish has been curious about", () => {
  it("grows with each thing read about it", () => {
    const once = feed([], ["tides", "crabs"], 1);
    const twice = feed(once, ["tides"], 1);

    expect(keenest(twice, 1, 5)).toStrictEqual(["tides", "crabs"]);
    expect(twice.find((interest) => interest.subject === "tides")?.weight).toBe(
      2
    );
  });

  it("follows what is recent over what is old", () => {
    const old = feed(feed([], ["tides"], 1), ["tides"], 1);
    const later = feed(old, ["radios"], 1 + 3 * INTEREST_HALF_LIFE_DAYS);

    expect(keenest(later, 1 + 3 * INTEREST_HALF_LIFE_DAYS, 2)).toStrictEqual([
      "radios",
      "tides",
    ]);
  });

  it("lets go of a subject that has faded away", () => {
    const long = 1 + 6 * INTEREST_HALF_LIFE_DAYS;
    const later = feed(feed([], ["tides"], 1), ["radios"], long);

    expect(later.map((interest) => interest.subject)).toStrictEqual(["radios"]);
    expect(keenest(feed([], ["tides"], 1), long, 3)).toStrictEqual([]);
  });

  it("counts a subject once however often one page names it", () => {
    const fed = feed([], ["tides", "tides"], 1);

    expect(fed).toStrictEqual([
      { days: 1, fedOn: 1, subject: "tides", touchedOn: 1, weight: 1 },
    ]);
  });

  it("never grows without end, in size or in number", () => {
    let interests = feed([], [], 1);

    for (let count = 0; count < 10; count += 1) {
      interests = feed(interests, ["tides"], 1);
    }

    const many = Array.from(
      { length: 40 },
      (_, index) =>
        `subject ${"abcdefghij"[index % 10]}${"klmnopqrst"[Math.floor(index / 10)]}`
    );

    expect(interests[0]?.weight).toBe(4);
    expect(feed(interests, many, 1)).toHaveLength(INTEREST_SLOTS);
    expect(feed(interests, many, 1)[0]?.subject).toBe("tides");
  });
});

/** Feeds one subject once on each of some days. */
const fedOn = (days: readonly number[], subject = "tides") => {
  let interests = feed([], [], 0);

  for (const day of days) {
    interests = feed(interests, [subject], day);
  }

  return interests;
};

describe("a subject Bigfish keeps coming back to", () => {
  it("is one that has come up on four different days", () => {
    const three = fedOn([1, 2, 3]);
    const four = fedOn([1, 2, 3, 5]);

    expect(DAYS_TO_LAST).toBe(4);
    expect(three.map(isLasting)).toStrictEqual([false]);
    expect(four.map(isLasting)).toStrictEqual([true]);
    expect(lastingOf(three, 3, 3)).toStrictEqual([]);
    expect(lastingOf(four, 5, 3)).toStrictEqual(["tides"]);
  });

  it("counts a day once, however often it comes up on it", () => {
    const busy = feed(feed(feed([], ["tides"], 1), ["tides"], 1), ["tides"], 1);

    expect(busy).toMatchObject([{ days: 1, fedOn: 1, weight: 3 }]);
  });

  it("fades slowly: half in a month, where another loses half in three days", () => {
    const kept = fedOn([1, 2, 3, 4]);
    const [interest] = kept;
    const month = 4 + LASTING_HALF_LIFE_DAYS;

    expect(interest && weightOn(interest, month)).toBeCloseTo(
      (interest?.weight ?? 0) / 2
    );
    expect(lastingOf(kept, month, 3)).toStrictEqual(["tides"]);
    expect(keenest(fedOn([1, 2, 3]), month, 3)).toStrictEqual([]);
  });

  it("is still let go in the end, if it never comes up again", () => {
    const kept = fedOn([1, 2, 3, 4]);

    expect(lastingOf(kept, 4 + 8 * LASTING_HALF_LIFE_DAYS, 3)).toStrictEqual(
      []
    );
    expect(
      feed(kept, ["radios"], 4 + 8 * LASTING_HALF_LIFE_DAYS).map(
        (interest) => interest.subject
      )
    ).toStrictEqual(["radios"]);
  });

  it("starts again from one day if it was let go and comes back", () => {
    const again = feed(fedOn([1, 2, 3]), ["tides"], 60);

    expect(again).toMatchObject([{ days: 1, subject: "tides" }]);
  });
});

describe("the subjects a night takes from the day", () => {
  const diary =
    '9:00 am: Bigfish went to the Cove. "The tide pools are full of crabs today."\n4:00 pm: Bigfish made Leaf Kite at the workbench.';

  it("are the ones the day's own diary has the words for", () => {
    expect(
      takenFrom(["Tide Pools", "kites", "radios", "crab"], diary)
    ).toStrictEqual(["tide pools", "kites", "crab"]);
  });

  it("are none that are not a subject at all", () => {
    expect(
      takenFrom(["42", "the", "https://example.com/"], diary)
    ).toStrictEqual([]);
  });

  it("are a few at the most, and each one once", () => {
    const many = ["tide", "tide", "pools", "crabs", "kite", "leaf", "cove"];

    expect(takenFrom(many, diary)).toHaveLength(SUBJECTS_PER_SLEEP);
    expect(takenFrom(["tide", "Tide"], diary)).toStrictEqual(["tide"]);
  });
});
