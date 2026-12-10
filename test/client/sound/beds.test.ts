import { describe, expect, it } from "bun:test";

import {
  SECONDS,
  renderBed,
  renderPop,
} from "../../../src/client/sound/beds.ts";
import { BEDS } from "../../../src/client/sound/mix.ts";
import { RATE, loudness } from "../../../src/client/sound/samples.ts";
import type { Sound } from "../../../src/client/sound/samples.ts";

const RENDERED = new Map(BEDS.map((bed) => [bed, renderBed(bed)] as const));

const bedOf = (bed: (typeof BEDS)[number]): Sound => {
  const sound = RENDERED.get(bed);

  if (!sound) {
    throw new Error(`No ${bed} was rendered.`);
  }

  return sound;
};

const peakOf = (samples: Float32Array): number => {
  let most = 0;

  for (const sample of samples) {
    most = Math.max(most, Math.abs(sample));
  }

  return most;
};

/** The biggest step from one sample to the next anywhere in a sound. */
const biggestStep = (samples: Float32Array): number => {
  let most = 0;

  for (let index = 1; index < samples.length; index += 1) {
    most = Math.max(
      most,
      Math.abs((samples[index] ?? 0) - (samples[index - 1] ?? 0))
    );
  }

  return most;
};

/** How loud each second of a sound is. */
const bySecond = (samples: Float32Array): number[] => {
  const seconds: number[] = [];

  for (let start = 0; start + RATE <= samples.length; start += RATE) {
    seconds.push(loudness(samples.subarray(start, start + RATE)));
  }

  return seconds;
};

/** How many times a second a sound crosses nothing, which goes up with pitch. */
const crossings = (samples: Float32Array): number => {
  let count = 0;

  for (let index = 1; index < samples.length; index += 1) {
    if ((samples[index] ?? 0) >= 0 !== (samples[index - 1] ?? 0) >= 0) {
      count += 1;
    }
  }

  return (count * RATE) / samples.length;
};

/** How many whole seconds of a sound there is next to nothing in. */
const quiet = (bed: "frogs" | "birds"): number =>
  bySecond(bedOf(bed).left).filter((second) => second < 0.005).length;

/** How long a stretch chews are looked for in, in samples: a 20th of a second. */
const MOMENT = RATE / 20;

/** When each chew begins, in seconds: each time the sound comes up from quiet. */
const chews = (): number[] => {
  const { left } = bedOf("munching");
  const begun: number[] = [];
  let chewing = false;

  for (let start = 0; start + MOMENT <= left.length; start += MOMENT) {
    const loud = loudness(left.subarray(start, start + MOMENT)) > 0.05;

    if (loud && !chewing) {
      begun.push(start / RATE);
    }

    chewing = loud;
  }

  return begun;
};

/** The pitch of a pop near its start, and a little later. */
const halves = (rising: boolean): [number, number] => {
  const { left } = renderPop(rising);
  const middle = Math.floor(left.length / 4);

  return [
    crossings(left.subarray(0, middle)),
    crossings(left.subarray(middle, middle * 2)),
  ];
};

describe.each(BEDS)("the sound of the %s", (bed) => {
  it("runs for as long as it says, in both ears", () => {
    const { left, right } = bedOf(bed);

    expect(left).toHaveLength(SECONDS[bed] * RATE);
    expect(right).toHaveLength(SECONDS[bed] * RATE);
  });

  it("can be heard, and is never louder than a speaker can play", () => {
    const { left, right } = bedOf(bed);

    expect(loudness(left)).toBeGreaterThan(0.03);
    expect(loudness(right)).toBeGreaterThan(0.03);
    expect(Math.max(peakOf(left), peakOf(right))).toBeLessThanOrEqual(0.9);
    expect(left.filter((sample) => !Number.isFinite(sample))).toHaveLength(0);
  });

  it("comes round to its start without a click", () => {
    const { left } = bedOf(bed);
    const join = Math.abs((left[0] ?? 0) - (left.at(-1) ?? 0));

    expect(join).toBeLessThanOrEqual(biggestStep(left));
  });

  it("comes out the same every time", () => {
    expect(renderBed(bed).left).toStrictEqual(bedOf(bed).left);
  });
});

describe("the sea", () => {
  it("comes in waves", () => {
    const seconds = bySecond(bedOf("surf").left);

    expect(Math.max(...seconds)).toBeGreaterThan(Math.min(...seconds) * 2);
  });

  it("is lower than the rain", () => {
    expect(crossings(bedOf("surf").left)).toBeLessThan(
      crossings(bedOf("rain").left) / 2
    );
  });
});

describe("the wind in the leaves", () => {
  it("comes in gusts", () => {
    const seconds = bySecond(bedOf("leaves").left);

    expect(Math.max(...seconds)).toBeGreaterThan(Math.min(...seconds) * 1.8);
  });
});

describe("the rain", () => {
  it("keeps on steadily", () => {
    const seconds = bySecond(bedOf("rain").left);

    expect(Math.max(...seconds)).toBeLessThan(Math.min(...seconds) * 1.5);
  });
});

describe("the animals", () => {
  it("leave gaps between what they have to say", () => {
    expect(quiet("frogs")).toBeGreaterThan(3);
    expect(quiet("birds")).toBeGreaterThan(3);
  });
});

describe("Bigfish eating", () => {
  it("is a few chews, a breath, and a few more", () => {
    const begun = chews();
    const gaps = begun.slice(1).map((at, index) => at - (begun[index] ?? 0));

    expect(begun).toHaveLength(11);
    // A chew every 0.42 seconds or so, as Bigfish's head bobs.
    expect(Math.min(...gaps)).toBeGreaterThan(0.3);
    expect(gaps.filter((gap) => gap < 0.55)).toHaveLength(9);
    expect(Math.max(...gaps)).toBeGreaterThan(0.9);
  });

  it("starts and ends on nothing, and is the same in both ears", () => {
    const { left, right } = bedOf("munching");

    expect(peakOf(left.subarray(0, MOMENT))).toBeLessThan(0.001);
    expect(peakOf(left.subarray(left.length - RATE / 2))).toBeLessThan(0.001);
    expect(right).toStrictEqual(left);
  });
});

describe("a pop", () => {
  it("is over in a moment, and ends on nothing", () => {
    const { left } = renderPop(true);

    expect(left.length / RATE).toBeLessThan(0.2);
    expect(Math.abs(left.at(-1) ?? 1)).toBeLessThan(0.001);
    expect(peakOf(left)).toBeLessThanOrEqual(0.9);
  });

  it("slides up for something opened and down for something shut", () => {
    const [openStarts, openEnds] = halves(true);
    const [shutStarts, shutEnds] = halves(false);

    expect(openEnds).toBeGreaterThan(openStarts);
    expect(shutEnds).toBeLessThan(shutStarts);
  });
});
