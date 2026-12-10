import type { MemoriesPage, MemoryView } from "../../world/pages.ts";
import { usePage } from "../live/use-page.ts";
import { Note } from "../shell.tsx";
import { Count, Heading, Intro, LINE, SMALL, Stamp } from "./page.tsx";
import sleeping from "./stamps/sleeping-pikku.webp?url";

const PERCENT = 100;

/** Below this a memory is close to being lost, and is picked out. */
const FAINT = 0.15;
const REFRESH_MS = 60_000;

const TIERS = [
  {
    blurb: "保存了很久。它们会在数百天里慢慢淡去。",
    id: "long",
    label: "长久",
  },
  {
    blurb: "来自最近几天。除非再次被想起，否则会很快淡去。",
    id: "short",
    label: "近期",
  },
] as const;

/** How long ago a memory was kept, in the island's days. */
const keptText = (days: number): string => {
  if (days <= 0) {
    return "今天保存的";
  }

  return days === 1 ? "昨天保存的" : `${days} 天前保存的`;
};

/** How a small count of times is said. */
const TIMES: ReadonlyMap<number, string> = new Map([
  [1, "一次"],
  [2, "两次"],
]);

/**
 * How often a memory has come back to mind since it was kept. It is counted
 * once for each day it does, which is as often as it is made firmer.
 */
const timesText = (recalls: number): string =>
  recalls === 0
    ? "还没有再次被想起"
    : `已被想起过 ${TIMES.get(recalls) ?? `${recalls} 次`}`;

/**
 * What is said under a memory: when it was kept, and how often it has come
 * back since. One kept today has had no time to, so nothing is said of that.
 */
const lineFor = (memory: MemoryView, today: number): string => {
  const days = today - memory.madeOn;
  const kept = keptText(days);

  return days <= 0 && memory.recalls === 0
    ? `${kept}.`
    : `${kept}. ${timesText(memory.recalls)}.`;
};

interface SlotsProps {
  memories: readonly MemoryView[];
  room: number;
}

const SLOT = "aspect-square rounded-[3px_4px_3px_3px] border-[1.3px]";

/**
 * One square for each memory there is room for, sixteen to a row. An empty
 * one is a blank left for a stamp, and a full one is stamped in green,
 * darker the firmer the memory is.
 */
const Slots = ({ memories, room }: SlotsProps) => (
  <div aria-hidden="true" className="grid grid-cols-16 gap-1">
    {Array.from({ length: room }, (_, slot) => {
      const memory = memories[slot];

      return memory ? (
        <div
          className={`${SLOT} border-forest bg-forest opacity-(--held)`}
          key={memory.id}
          style={{
            "--held": `${Math.round(Math.max(memory.strength, FAINT) * PERCENT)}%`,
          }}
        />
      ) : (
        <div
          className={`${SLOT} border-[#ad9c79] bg-[#f8e9c7]`}
          key={`empty-${slot}`}
        />
      );
    })}
  </div>
);

interface MemoryProps {
  memory: MemoryView;
  /** The day it is on the island, which says how long ago it was kept. */
  today: number;
}

const Memory = ({ memory, today }: MemoryProps) => {
  const percent = Math.round(memory.strength * PERCENT);
  const faint = memory.strength < FAINT;

  return (
    <li className="flex flex-col gap-1.5">
      <p className={`${LINE} text-ink`} id={`memory-${memory.id}`}>
        {memory.text}
      </p>
      <meter
        aria-labelledby={`memory-${memory.id}`}
        className="sr-only"
        max={PERCENT}
        min={0}
        value={percent}
      />
      <div
        aria-hidden="true"
        className="bg-ink/12 h-1.5 overflow-hidden rounded-full"
      >
        <div
          className="bg-forest data-faint:bg-coral h-full w-(--level) rounded-full"
          data-faint={faint ? "" : undefined}
          style={{ "--level": `${percent}%` }}
        />
      </div>
      <p className={`${SMALL} text-ink/70 tabular-nums`}>
        {faint ? "快要消失了。 " : ""}
        {lineFor(memory, today)}
      </p>
    </li>
  );
};

interface HeldProps {
  page: MemoriesPage;
}

const Held = ({ page }: HeldProps) => {
  // Firmest first, so the last is the one closest to being lost.
  const faintest = page.memories.at(-1);

  return (
    <div className="flex flex-col gap-6">
      <div className="bg-sage grid grid-cols-[5.5rem_1fr] items-center gap-3.5 rounded-[7px_15px_10px_13px] px-3.5 py-3">
        <Stamp className="h-20 w-21.5" src={sleeping} />
        {faintest ? (
          <p className={`${SMALL} text-ink/85`}>
            <span className="text-ink font-semibold">最接近消失的：</span>{" "}
            &ldquo;{faintest.text}&rdquo;
          </p>
        ) : (
          <p className={`${SMALL} text-ink/85`}>
            Bigfish 还没有留下任何东西。记忆是在 Bigfish 睡觉时形成的。
          </p>
        )}
      </div>
      <div className="flex flex-col gap-6">
        {TIERS.map((tier) => {
          const memories = page.memories.filter(
            (memory) => memory.tier === tier.id
          );

          return (
            <section
              aria-labelledby={`tier-${tier.id}`}
              className="flex flex-col gap-2"
              key={tier.id}
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-4">
                  <Heading id={`tier-${tier.id}`}>{tier.label}</Heading>
                  <Count>
                    {memories.length} / {page.slots[tier.id]}
                  </Count>
                </div>
                <p className={`${SMALL} text-ink/70`}>{tier.blurb}</p>
              </div>
              <Slots memories={memories} room={page.slots[tier.id]} />
              {memories.length === 0 ? null : (
                <ul className="flex flex-col gap-5 pt-3">
                  {memories.map((memory) => (
                    <Memory
                      key={memory.id}
                      memory={memory}
                      today={page.today}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};

/** What Bigfish remembers, and how firmly. */
export const Memories = () => {
  const loaded = usePage<MemoriesPage>("/api/memories", REFRESH_MS);

  return (
    <>
      <Intro stamp={null}>
        Bigfish
        只能记住有限的记忆。每一条都会慢慢淡去，除非再次被想起；而最淡的那些会最先消失。
      </Intro>
      {loaded.status === "loading" ? <Note>正在回忆&hellip;</Note> : null}
      {loaded.status === "failed" || loaded.status === "missing" ? (
        <Note>无法读取 Bigfish 的记忆。请稍后再试。</Note>
      ) : null}
      {loaded.status === "ready" ? <Held page={loaded.data} /> : null}
    </>
  );
};
