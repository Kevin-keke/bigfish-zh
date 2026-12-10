import { AtSign, Hammer, MessageCircle, Search, Send } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";

import { formatClock } from "../../world/clock.ts";
import { describeMood } from "../../world/describe.ts";
import { nameOf } from "../../world/landmarks.ts";
import type { DiaryEntry, DiaryPage, Errand } from "../../world/pages.ts";
import { PARTS, PART_LABELS, partOf } from "../diary/parts.ts";
import type { Part } from "../diary/parts.ts";
import { describeDay } from "../diary/words.ts";
import { usePage } from "../live/use-page.ts";
import { Note } from "../shell.tsx";
import { Source } from "../source.tsx";
import { Intro, SMALL } from "./page.tsx";
import lookout from "./stamps/lookout.webp?url";

/** How often today's page asks for what is new, in real milliseconds. */
const REFRESH_MS = 15_000;

/**
 * What came of an idea is marked, so that it is found among the rest, and
 * so is what was written to Bigfish on X and what Bigfish wrote there.
 */
const MARKS: ReadonlyMap<DiaryEntry["kind"], LucideIcon> = new Map([
  ["made", Hammer],
  ["mention", AtSign],
  ["posted", Send],
  ["read", Search],
  ["said", MessageCircle],
]);

interface MarkProps {
  icon: LucideIcon;
}

/** A small mark at the start of a line, in the margin's green. */
const Mark = ({ icon: Icon }: MarkProps) => (
  <Icon
    aria-hidden="true"
    className="text-forest mr-1.5 inline size-3.5 -translate-y-px stroke-[2.25]"
  />
);

/** What a thought led to, said as anyone watching would say it. */
const ERRANDS: Readonly<Record<Errand["kind"], string>> = {
  browse: "坐下来查了",
  make: "动手做了",
};

const ERRAND_MARKS: Readonly<Record<Errand["kind"], LucideIcon>> = {
  browse: Search,
  make: Hammer,
};

interface LedToProps {
  errand: Errand;
}

/** What a thought had Bigfish look up or make, under the thought itself. */
const LedTo = ({ errand }: LedToProps) => (
  <p className="text-ink/85 text-pretty">
    <Mark icon={ERRAND_MARKS[errand.kind]} />
    {ERRANDS[errand.kind]} &ldquo;{errand.words}&rdquo;
  </p>
);

interface HappenedProps {
  entry: DiaryEntry;
}

/** Something that happened, with a mark on it if it came of an idea. */
const Happened = ({ entry }: HappenedProps) => {
  const mark = MARKS.get(entry.kind);

  return (
    <p className="text-ink/85 min-w-0 text-pretty">
      {mark === undefined ? null : <Mark icon={mark} />}
      {entry.text}
      {entry.link === null ? null : (
        <>
          {" "}
          <Source link={entry.link} />
        </>
      )}
    </p>
  );
};

interface EntryProps {
  entry: DiaryEntry;
}

/** A line of the diary: the time down a margin in green, then what it was. */
const Entry = ({ entry }: EntryProps) => (
  <li
    className={`border-rule grid grid-cols-[4.75rem_1fr] gap-2.25 border-b py-2 sm:grid-cols-[4.0625rem_1fr] ${SMALL}`}
  >
    <time
      className="text-forest text-sm/7 font-semibold tabular-nums sm:text-[0.8125rem]/5"
      dateTime={new Date(entry.at).toISOString()}
    >
      {formatClock(entry.at)}
    </time>
    {entry.kind === "thought" ? (
      <div className="flex min-w-0 flex-col">
        <blockquote className="text-ink font-medium text-pretty">
          &ldquo;{entry.text}&rdquo;
        </blockquote>
        {entry.mood === null || entry.place === null ? null : (
          <p className="text-ink/70 text-pretty">
            {describeMood(entry.mood)}，在{nameOf(entry.place)}
          </p>
        )}
        {entry.errand === null ? null : <LedTo errand={entry.errand} />}
      </div>
    ) : (
      <Happened entry={entry} />
    )}
  </li>
);

interface PartsProps {
  /** The part that is showing. */
  part: Part;
  onPart: (part: Part) => void;
}

/**
 * The two parts of a day, as tabs along the top of its page: what was on
 * Bigfish's mind, and everything that happened.
 */
const Parts = ({ part, onPart }: PartsProps) => (
  <div className="border-rule mt-3 flex gap-5 border-b">
    {PARTS.map((each) => (
      <button
        aria-pressed={each === part}
        className="font-hand text-ink/60 hover:text-ink aria-pressed:border-forest aria-pressed:text-forest -mb-px border-b-2 border-transparent pb-1 text-lg/[1.2] font-bold sm:text-base/[1.2]"
        key={each}
        onClick={() => {
          onPart(each);
        }}
        type="button"
      >
        {PART_LABELS[each]}
      </button>
    ))}
  </div>
);

/** What to say of a part of a day that has nothing in it. */
const NOTHING: Readonly<Record<Part, string>> = {
  events: "这一天没有写下任何事。",
  thoughts: "这一天没有写下任何想法。",
};

interface DayProps {
  entries: readonly DiaryEntry[];
  part: Part;
}

/** One part of a day, newest first. */
const Day = ({ entries, part }: DayProps) => {
  const lines = partOf(entries, part).toReversed();

  if (lines.length === 0) {
    return <p className={`${SMALL} text-ink/70 pt-2`}>{NOTHING[part]}</p>;
  }

  return (
    <ol className="flex flex-col">
      {lines.map((entry) => (
        <Entry entry={entry} key={`${entry.at}:${entry.kind}:${entry.text}`} />
      ))}
    </ol>
  );
};

interface DaysProps {
  page: DiaryPage;
  /** Asks for another day, or for today with null. */
  onDay: (day: number | null) => void;
}

const TURN = "text-ink/70 hover:text-ink";

/**
 * The day that is open, on a tab stuck on a little askew, and the way to
 * the day before and the day after.
 */
const Days = ({ page, onDay }: DaysProps) => (
  <nav
    aria-label="日期"
    className="flex items-center gap-5 text-base/7 font-semibold sm:text-sm/5"
  >
    <span className="bg-forest text-page -rotate-2 rounded-[5px_8px_5px_7px] px-3.25 py-1 tabular-nums">
      {describeDay(page.today - page.day)}
    </span>
    {page.day > 1 ? (
      <button
        className={TURN}
        onClick={() => {
          onDay(page.day - 1);
        }}
        type="button"
      >
        前一天
      </button>
    ) : null}
    {page.day < page.today ? (
      <button
        className={TURN}
        onClick={() => {
          onDay(page.day + 1 === page.today ? null : page.day + 1);
        }}
        type="button"
      >
        后一天
      </button>
    ) : null}
  </nav>
);

interface TodayProps {
  /** Asks for another day, or for today with null. */
  onDay: (day: number | null) => void;
}

/** The way back to today, from a day that could not be shown. */
const Today = ({ onDay }: TodayProps) => (
  <button
    className="hover:text-ink underline"
    onClick={() => {
      onDay(null);
    }}
    type="button"
  >
    回到今天。
  </button>
);

/**
 * What Bigfish thought and what happened, a day at a time, and kept apart:
 * the thoughts show first, and the events are a tab away.
 */
export const Diary = () => {
  const [asked, setAsked] = useState<number | null>(null);
  const [part, setPart] = useState<Part>("thoughts");

  const loaded = usePage<DiaryPage>(
    asked === null ? "/api/diary" : `/api/diary?day=${asked}`,
    asked === null ? REFRESH_MS : null
  );

  return (
    <>
      <Intro stamp={lookout}>
        用 Bigfish
        自己的话写下它想了什么，以及它查了什么、做了什么。周围发生的事单独放。最新的在最上面。
      </Intro>
      {loaded.status === "loading" ? <Note>正在打开日记&hellip;</Note> : null}
      {loaded.status === "failed" && asked === null ? (
        <Note>无法读取日记。请稍后再试。</Note>
      ) : null}
      {loaded.status === "failed" && asked !== null ? (
        <Note>
          那一天无法读取。 <Today onDay={setAsked} />
        </Note>
      ) : null}
      {loaded.status === "missing" ? (
        <Note>
          还没有这一天。 <Today onDay={setAsked} />
        </Note>
      ) : null}
      {loaded.status === "ready" ? (
        <div className="flex flex-col gap-2">
          <Days onDay={setAsked} page={loaded.data} />
          <Parts onPart={setPart} part={part} />
          <Day entries={loaded.data.entries} part={part} />
        </div>
      ) : null}
    </>
  );
};
