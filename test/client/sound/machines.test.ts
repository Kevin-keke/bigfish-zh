import { describe, expect, it } from "bun:test";

import { SECONDS, renderBed } from "../../../src/client/sound/beds.ts";
import {
  ANSWERED,
  COMPUTER_SECONDS,
  PHONE_SECONDS,
  PRODS,
  PROD_EVERY,
  SAYINGS,
} from "../../../src/client/sound/machines.ts";
import { OCTAVE, pitchOf } from "../../../src/client/sound/radio.ts";
import { RATE, loudness } from "../../../src/client/sound/samples.ts";

const PHONE = renderBed("phone");
const COMPUTER = renderBed("computer");

/** The five notes both machines keep to, counted up from C: D, E, G, A and B. */
const FIVE = new Set([2, 4, 7, 9, 11]);

/** The note the phone answers with, which is under every note of a prod. */
const ANSWER = 74;

const samplesAt = (seconds: number): number => Math.round(seconds * RATE);

const isKey = (key: number | null): key is number => key !== null;

/** How much of one pitch there is in a stretch of a sound. */
const pitchIn = (
  samples: Float32Array,
  from: number,
  to: number,
  pitch: number
): number => {
  const turn = 2 * Math.cos((2 * Math.PI * pitch) / RATE);
  let last = 0;
  let before = 0;

  for (let index = from; index < to; index += 1) {
    const next = (samples[index] ?? 0) + turn * last - before;
    before = last;
    last = next;
  }

  return last * last + before * before - turn * last * before;
};

/** Which of some notes there is most of in a stretch of a sound. */
const loudestOf = (
  samples: Float32Array,
  from: number,
  seconds: number,
  keys: readonly number[]
): number | undefined => {
  const to = from + samplesAt(seconds);

  const [loudest] = keys.toSorted(
    (one, other) =>
      pitchIn(samples, from, to, pitchOf(other)) -
      pitchIn(samples, from, to, pitchOf(one))
  );

  return loudest;
};

/** How many times a second a stretch of a sound crosses nothing. */
const crossings = (samples: Float32Array, from: number, to: number): number => {
  let count = 0;

  for (let index = from + 1; index < to; index += 1) {
    if ((samples[index] ?? 0) >= 0 !== (samples[index - 1] ?? 0) >= 0) {
      count += 1;
    }
  }

  return (count * RATE) / (to - from);
};

const peakOf = (samples: Float32Array): number => {
  let most = 0;

  for (const sample of samples) {
    most = Math.max(most, Math.abs(sample));
  }

  return most;
};

/** The stretch of the phone that one prod of the nose has to itself. */
const prodOf = (prod: number): Float32Array =>
  PHONE.left.subarray(
    samplesAt(prod * PROD_EVERY),
    samplesAt((prod + 1) * PROD_EVERY)
  );

/** Where in a stretch a note first comes in, counted in samples. */
const beginsAt = (samples: Float32Array): number =>
  samples.findIndex((sample) => Math.abs(sample) > 0.05);

/** A note has got to its pitch this long after it begins, in seconds. */
const SLID = 0.04;

/** The pitch of one of the old computer's notes as it begins, and once it has settled. */
const slideOf = (saying: number): [number, number] => {
  const at = samplesAt(SAYINGS[saying]?.at ?? 0);

  return [
    crossings(COMPUTER.left, at, at + samplesAt(0.03)),
    crossings(COMPUTER.left, at + samplesAt(0.07), at + samplesAt(0.13)),
  ];
};

describe("what the machines play", () => {
  it("keeps to five notes that sit together in any order", () => {
    const strays = [
      ...PRODS.filter(isKey),
      ANSWER,
      ...SAYINGS.flatMap((saying) => saying.keys),
    ].filter((key) => !FIVE.has(key % OCTAVE));

    expect(strays).toStrictEqual([]);
  });

  it("gives the phone the higher notes and the old computer the lower", () => {
    const lowestProd = Math.min(...PRODS.filter(isKey));
    const highestSaid = Math.max(...SAYINGS.flatMap((saying) => saying.keys));

    expect(lowestProd).toBeGreaterThan(highestSaid);
  });
});

describe("Bigfish writing on the phone", () => {
  it("comes round after a whole number of prods of the nose", () => {
    expect(PHONE_SECONDS).toBe(18);
    expect(SECONDS.phone).toBe(PHONE_SECONDS);
    expect(PRODS).toHaveLength(PHONE_SECONDS / PROD_EVERY);
  });

  it("sounds a note for each prod that is made, and none for one that is not", () => {
    const sounded = PRODS.map((_, prod) => loudness(prodOf(prod)) > 0.01);

    expect(sounded).toStrictEqual(PRODS.map(isKey));
    expect(sounded.filter(Boolean)).toHaveLength(15);
  });

  it("sounds the note written for each prod", () => {
    const keys = [...new Set(PRODS.filter(isKey)), ANSWER];

    const heard = PRODS.map((key, prod) => {
      if (key === null) {
        return null;
      }

      const stretch = prodOf(prod);

      return loudestOf(
        stretch,
        beginsAt(stretch) + samplesAt(SLID),
        0.07,
        keys
      );
    });

    expect(heard).toStrictEqual([...PRODS]);
  });

  it("answers a prod now and then with a lower note, and the quiet after it", () => {
    const keys = [...new Set(PRODS.filter(isKey)), ANSWER];

    const answers = [...ANSWERED].map((prod) => {
      const stretch = prodOf(prod);

      return loudestOf(
        stretch,
        beginsAt(stretch) + samplesAt(0.16 + SLID),
        0.1,
        keys
      );
    });

    expect(answers).toStrictEqual([...ANSWERED].map(() => ANSWER));
    expect([...ANSWERED].map((prod) => PRODS[prod + 1])).toStrictEqual(
      [...ANSWERED].map(() => null)
    );
  });

  it("starts and ends on nothing, and is the same in both ears", () => {
    const { left, right } = PHONE;

    expect(peakOf(left.subarray(0, RATE / 20))).toBeLessThan(0.001);
    expect(peakOf(left.subarray(left.length - RATE / 2))).toBeLessThan(0.001);
    expect(right).toStrictEqual(left);
  });
});

describe("the old computer at work", () => {
  it("says a few things, and is quiet for most of the time between", () => {
    const { left } = COMPUTER;
    const seconds: number[] = [];

    for (let start = 0; start + RATE <= left.length; start += RATE) {
      seconds.push(loudness(left.subarray(start, start + RATE)));
    }

    expect(SECONDS.computer).toBe(COMPUTER_SECONDS);
    expect(seconds).toHaveLength(COMPUTER_SECONDS);
    expect(
      seconds.filter((second) => second < 0.005).length
    ).toBeGreaterThanOrEqual(9);
    expect(seconds.filter((second) => second > 0.05).length).toBeGreaterThan(5);
  });

  it("sounds each note it was written, when that note is due", () => {
    const keys = [...new Set(SAYINGS.flatMap((saying) => saying.keys))];

    const heard = SAYINGS.map((saying) =>
      saying.keys.map((_, index) =>
        loudestOf(
          COMPUTER.left,
          samplesAt(
            saying.at +
              index * saying.every +
              (saying.slide === 0 ? 0.01 : 0.065)
          ),
          0.06,
          keys
        )
      )
    );

    expect(heard).toStrictEqual(SAYINGS.map((saying) => [...saying.keys]));
  });

  it("slides up into a bleep and falls into a bloop", () => {
    const bleeps = SAYINGS.findIndex((saying) => saying.slide < 0);
    const bloops = SAYINGS.findIndex((saying) => saying.slide > 0);
    const [bleepStarts, bleepEnds] = slideOf(bleeps);
    const [bloopStarts, bloopEnds] = slideOf(bloops);

    expect(bleepEnds).toBeGreaterThan(bleepStarts * 1.04);
    expect(bloopEnds).toBeLessThan(bloopStarts / 1.1);
  });

  it("leaves each thing it says room to die away before the next", () => {
    const ends = SAYINGS.map(
      (saying) => saying.at + (saying.keys.length - 1) * saying.every
    );

    const crowded = SAYINGS.filter(
      (saying, index) => index > 0 && saying.at < (ends[index - 1] ?? 0) + 0.15
    );

    expect(crowded).toStrictEqual([]);
    expect(ends.at(-1) ?? COMPUTER_SECONDS).toBeLessThan(COMPUTER_SECONDS - 2);
  });

  it("starts and ends on nothing, and is the same in both ears", () => {
    const { left, right } = COMPUTER;

    expect(peakOf(left.subarray(0, RATE / 20))).toBeLessThan(0.001);
    expect(peakOf(left.subarray(left.length - RATE / 2))).toBeLessThan(0.001);
    expect(right).toStrictEqual(left);
  });
});
