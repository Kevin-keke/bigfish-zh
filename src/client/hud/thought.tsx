/** One of the bubbles over Bigfish's head, and whether it is still up. */
export interface Shown {
  text: string;
  /** Whether it is up. Once it is not, it fades where it is. */
  open: boolean;
  /** Tells it from the one before it, even when the words are the same. */
  id: string | null;
}

interface BubbleProps {
  text: string;
  open: boolean;
  /**
   * Whether it is the one nearest Bigfish. That one's tail points at Bigfish.
   * The tail of one above it only joins it to the one below.
   */
  nearest: boolean;
}

/** A thought longer than this is one Bigfish sat down to think. */
const LONG = 160;

/** A long thought gets a wider bubble and smaller words, to stay a bubble. */
const ROOM = {
  long: "max-w-[min(24rem,calc(100vw-1.5rem))] text-sm/6",
  short: "max-w-[min(16.5rem,calc(100vw-1.5rem))] text-base/6",
};

/**
 * Where a bubble's tail is and how wide the bubble has to be. Whatever holds
 * the bubbles sets `--tail` to move the tail along, so that it still points
 * at Bigfish when they have had to move over. That is worked out for the
 * widest of them, so the one with the tail is always as wide as that.
 */
const TAIL = {
  joining: { bubble: "", gap: "pb-1.5", tail: "left-1/2" },
  pointing: {
    bubble: "min-w-full",
    gap: "justify-self-stretch pb-2.5",
    tail: "left-[calc(50%+var(--tail,0px))]",
  },
};

/**
 * The paper a bubble is cut from. It is let through enough that the face under
 * it can still be seen, for when there is no room above the head to hang it
 * clear, and kept opaque enough for the words to stay easy to read.
 */
const PAPER = "bg-paper-bright/70";

/** A piece of cut paper with words on it, and a tail under it. */
const Bubble = ({ text, open, nearest }: BubbleProps) => {
  const tail = nearest ? TAIL.pointing : TAIL.joining;

  return (
    <div className={tail.gap}>
      <blockquote
        className={`${PAPER} text-ink shadow-cut relative w-max ${tail.bubble} ${text.length > LONG ? ROOM.long : ROOM.short} origin-bottom rounded-3xl px-4 py-2.5 text-center font-semibold text-pretty transition-[opacity,scale] duration-200 ease-out data-closed:scale-95 data-closed:opacity-0 motion-reduce:data-closed:scale-100 starting:scale-90 starting:opacity-0 motion-reduce:starting:scale-100`}
        data-closed={open ? undefined : ""}
      >
        {text}
        <span
          aria-hidden="true"
          className={`${PAPER} absolute top-full ${tail.tail} size-3 -translate-1/2 rotate-45 rounded-xs`}
        />
      </blockquote>
    </div>
  );
};

interface OverheadProps {
  /** What Bigfish is thinking, if anything. */
  thought: Shown | null;
  /** What Bigfish has just said out loud, if anything. */
  said: Shown | null;
}

/**
 * What hangs over Bigfish's head: what Bigfish thinks, and under it what Bigfish
 * says out loud. A thought has no quotation marks round it, as the tail says
 * whose it is. Something said has them, which is how the two are told apart.
 */
export const Overhead = ({ thought, said }: OverheadProps) => (
  <div className="grid justify-items-center">
    {thought === null ? null : (
      <Bubble
        key={thought.id}
        nearest={said === null}
        open={thought.open}
        text={thought.text}
      />
    )}
    {said === null ? null : (
      <Bubble key={said.id} nearest open={said.open} text={`“${said.text}”`} />
    )}
  </div>
);
