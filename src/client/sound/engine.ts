import { BEDS, SILENCE } from "./mix.ts";
import type { Bed, Mix } from "./mix.ts";
import type { Rendered } from "./render.worker.ts";

/**
 * Plays the island's sounds: each goes round and round at whatever level it
 * is asked for, and a pop is played over the top when one is wanted.
 */

export interface Engine {
  /** Brings each sound to a new level, over a moment and never at a jump. */
  mix: (levels: Mix) => void;
  /** A little pop: rising for something opened, falling for something shut. */
  pop: (rising: boolean) => void;
  /**
   * Gets the sound going again if the browser is holding it back. It only
   * works from inside a click, a tap or a key.
   */
  wake: () => void;
  /** Fades everything out, and lets go of it. */
  stop: () => void;
}

/**
 * How loud everything is together, where 1 is as loud as it was made. It is
 * kept low: this is the island in the background, not something to listen to.
 */
const MASTER = 0.15;

/**
 * How loud each sound is at its loudest, beside the others. The ones that
 * sing are kept well under the ones that hiss: an ear picks a note out of
 * a hiss easily, and a note that is too loud soon grates.
 */
const LOUDEST: Readonly<Record<Bed, number>> = {
  birds: 0.4,
  // A machine's notes are the easiest of all to pick out, so the old
  // computer and the phone are kept under everything else that sings.
  computer: 0.18,
  crickets: 0.25,
  frogs: 0.5,
  leaves: 0.7,
  // Only just there: it is Bigfish with its nose in a bowl, heard from a way
  // off. Its chews are about as loud as the crickets and well under a bird.
  munching: 0.22,
  phone: 0.16,
  radio: 0.4,
  rain: 0.8,
  surf: 0.9,
};

const POP = 0.5;

/** No two pops are quite the same pitch: each is off by up to this much. */
const POP_STRAYS = 0.06;

/** How long a sound takes to get most of the way to a new level, in seconds. */
const EASES = 0.7;
const FADES_OUT = 0.15;
const MS_PER_SECOND = 1000;

/** How many fades-out to wait before letting go. */
const LET_GO_AFTER = 5;

const BED_NAMES = new Set<string>(BEDS);

const isBed = (name: Rendered["name"]): name is Bed => BED_NAMES.has(name);

/**
 * Starts playing. The sounds are made in a worker, and `onFailed` is called
 * if the worker's own script does not arrive or breaks, as it may in a tab
 * left open while the site changed under it: nothing would ever play.
 */
export const startEngine = (
  context: AudioContext,
  onFailed: () => void
): Engine => {
  const master = context.createGain();
  master.gain.value = MASTER;
  master.connect(context.destination);

  const beds = new Map<Bed, GainNode>();
  const pops = new Map<boolean, AudioBuffer>();
  let levels: Mix = SILENCE;

  const level = (bed: Bed, gain: GainNode): void => {
    gain.gain.setTargetAtTime(
      levels[bed] * LOUDEST[bed],
      context.currentTime,
      EASES
    );
  };

  const worker = new Worker(new URL("render.worker.ts", import.meta.url), {
    type: "module",
  });

  worker.addEventListener("error", () => {
    onFailed();
  });

  worker.addEventListener("message", (event: MessageEvent<Rendered>) => {
    const { last, left, name, rate, right } = event.data;
    const buffer = context.createBuffer(2, left.length, rate);
    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);

    if (isBed(name)) {
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(master);
      source.start();
      beds.set(name, gain);
      level(name, gain);
    } else {
      pops.set(name === "open", buffer);
    }

    if (last) {
      worker.terminate();
    }
  });

  return {
    mix: (next) => {
      levels = next;

      for (const [bed, gain] of beds) {
        level(bed, gain);
      }
    },
    pop: (rising) => {
      const buffer = pops.get(rising);

      if (!buffer) {
        return;
      }

      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.playbackRate.value = 1 + (Math.random() * 2 - 1) * POP_STRAYS;
      gain.gain.value = POP;
      source.connect(gain).connect(master);
      source.start();
    },
    wake: () => {
      if (context.state !== "running") {
        // oxlint-disable-next-line promise/prefer-await-to-then -- nobody waits for it.
        context.resume().catch(() => null);
      }
    },
    stop: () => {
      worker.terminate();
      master.gain.setTargetAtTime(0, context.currentTime, FADES_OUT);
      setTimeout(
        () => {
          // oxlint-disable-next-line promise/prefer-await-to-then -- nobody waits for it.
          context.close().catch(() => null);
        },
        FADES_OUT * LET_GO_AFTER * MS_PER_SECOND
      );
    },
  };
};
