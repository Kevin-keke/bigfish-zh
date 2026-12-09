import { useEffect, useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import type { AdminPage, SpendDay, XSeen } from "../../world/admin.ts";
import { HAPPENING_MAX_LENGTH } from "../../world/admin.ts";
import { formatClock } from "../../world/clock.ts";
import { useAdmin } from "../admin/use-admin.ts";
import type { AdminTools, Locked } from "../admin/use-admin.ts";
import {
  ago,
  dayLabel,
  describeBusy,
  describeIsland,
  describeSpent,
  describeState,
  describeTick,
  describeWatch,
  describeTurn,
  describeX,
  describeXDay,
  describeXTrouble,
  dollars,
  returnedFromX,
  share,
  until,
} from "../admin/words.ts";
import { Note, PageHeading } from "../shell.tsx";

const HEADING = "text-base font-medium text-balance text-stone-950 sm:text-sm";
const LINE = "text-base/7 text-pretty sm:text-sm/6";
const LABEL = "text-base/7 font-medium text-stone-950 sm:text-sm/6";

const FIELD =
  "block w-full rounded-lg bg-white px-3 py-1.5 text-base/7 text-stone-950 outline -outline-offset-1 outline-stone-950/15 placeholder:text-stone-400 focus:outline-2 focus:-outline-offset-1 focus:outline-stone-950 sm:text-sm/6";

const BUTTON =
  "rounded-lg px-3 py-1.5 text-sm/6 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950";

const PRIMARY = `${BUTTON} bg-stone-950 text-white hover:bg-stone-800 disabled:bg-stone-950/40`;
const SOFT = `${BUTTON} bg-stone-950/5 text-stone-950 hover:bg-stone-950/10 disabled:text-stone-950/40`;

const WHY: Readonly<Record<Locked, string | null>> = {
  failed: "The island could not be reached. Try again in a moment.",
  none: null,
  off: "There is no admin page here, because no admin secret is set.",
  wrong: "That is not the secret.",
};

interface SignInProps {
  why: Locked;
  onOpen: (secret: string) => void;
}

const SignIn = ({ why, onOpen }: SignInProps) => {
  const id = useId();
  const [secret, setSecret] = useState("");

  const submit = (event: FormEvent): void => {
    event.preventDefault();

    if (secret !== "") {
      onOpen(secret);
    }
  };

  return (
    <form
      className="flex flex-col gap-4 border-t border-stone-950/10 pt-6 *:max-w-xs"
      onSubmit={submit}
    >
      <div className="flex flex-col gap-2">
        <label className={LABEL} htmlFor={id}>
          Admin secret
        </label>
        <input
          autoComplete="current-password"
          className={FIELD}
          id={id}
          name="secret"
          onChange={(event) => {
            setSecret(event.target.value);
          }}
          type="password"
          value={secret}
        />
      </div>
      <div className="flex">
        <button className={PRIMARY} disabled={secret === ""} type="submit">
          Open
        </button>
      </div>
      <output className={`${LINE} block text-stone-950 empty:hidden`}>
        {WHY[why]}
      </output>
    </form>
  );
};

interface SectionProps {
  title: string;
  children: ReactNode;
}

const Section = ({ title, children }: SectionProps) => {
  const id = useId();

  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-4 border-t border-stone-950/10 pt-6"
    >
      <h2 className={HEADING} id={id}>
        {title}
      </h2>
      {children}
    </section>
  );
};

interface StatProps {
  title: string;
  children: ReactNode;
}

const Stat = ({ title, children }: StatProps) => (
  <div className="flex min-w-0 flex-col gap-1">
    <dt className="truncate text-sm/6 text-stone-500">{title}</dt>
    <dd className="text-lg/7 font-semibold tracking-tight text-pretty text-stone-950 tabular-nums">
      {children}
    </dd>
  </div>
);

interface RowProps {
  term: string;
  children: ReactNode;
}

const Row = ({ term, children }: RowProps) => (
  <div className="flex flex-col py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:gap-8">
    <dt className={`${LINE} font-medium text-stone-950 sm:w-48 sm:shrink-0`}>
      {term}
    </dt>
    <dd className={`${LINE} min-w-0 wrap-anywhere text-stone-600 tabular-nums`}>
      {children}
    </dd>
  </div>
);

interface ListProps {
  children: ReactNode;
}

const Rows = ({ children }: ListProps) => (
  <dl className="flex flex-col divide-y divide-stone-950/5">{children}</dl>
);

interface SeenProps {
  page: AdminPage;
}

const Loop = ({ page }: SeenProps) => {
  const { loop, now } = page;

  return (
    <Section title="The loop">
      <Rows>
        <Row term="Last turn">{describeTurn(loop.lastTurn, now)}</Row>
        <Row term="Next heartbeat">
          {formatClock(loop.nextBeatAt)}, island time
        </Row>
        <Row term="Turns taken">{loop.turns}</Row>
        <Row term="Failures in a row">{loop.failures}</Row>
        <Row term="Turn under way">
          {loop.pending === null
            ? "None"
            : `Turn ${loop.pending.heartbeat}, started ${loop.pending.attempts} times`}
        </Row>
        <Row term="Under way now">{describeBusy(loop.busy)}</Row>
        <Row term="Input from the cache">{share(loop.cachedShare)}</Row>
        <Row term="Watch">{describeWatch(page)}</Row>
      </Rows>
      {loop.failed.length === 0 ? null : (
        <div className="flex flex-col gap-2 pt-2">
          <h3 className={`${LINE} font-medium text-stone-950`}>
            Latest turns that failed
          </h3>
          <ul className="flex flex-col gap-1">
            {loop.failed.map((turn) => (
              <li
                className={`${LINE} wrap-anywhere text-stone-600 tabular-nums`}
                key={turn.realAt}
              >
                {ago(now, turn.realAt)}: {turn.error ?? "no reason given"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
};

const NUMBER = "py-2 pl-6 text-right tabular-nums";

interface SpentProps {
  day: SpendDay;
}

const Spent = ({ day }: SpentProps) => (
  <tr className="border-t border-stone-950/5 text-stone-600">
    <td className="py-2 font-medium text-stone-950">
      {dayLabel(day.dayStart)}
    </td>
    <td className={NUMBER}>{dollars(day.mind)}</td>
    <td className={NUMBER}>{dollars(day.sleep)}</td>
    <td className={NUMBER}>{dollars(day.reading)}</td>
    <td className={NUMBER}>{dollars(day.gifts)}</td>
    <td className={NUMBER}>{dollars(day.making)}</td>
    <td className={`${NUMBER} text-stone-950`}>{dollars(day.total)}</td>
    <td className={NUMBER}>{day.turns}</td>
  </tr>
);

const COLUMNS = [
  "Mind",
  "Sleep",
  "Reading",
  "Gifts",
  "Making",
  "Total",
  "Turns",
] as const;

const Money = ({ page }: SeenProps) => {
  const { money, now } = page;

  return (
    <Section title="Money">
      <p className={`${LINE} max-w-[65ch] text-stone-600`}>
        Money is counted by the real day, in UTC. Today ends{" "}
        {until(now, money.dayEndsAt)}. Everything spent since Pikku was born
        comes to {dollars(money.ever)}.
      </p>
      {money.days.length === 0 ? (
        <p className={`${LINE} text-stone-500`}>Nothing has been spent yet.</p>
      ) : (
        <div className="-mx-4 -my-2 overflow-x-auto whitespace-nowrap sm:-mx-6 lg:-mx-8">
          <div className="inline-block min-w-full px-4 py-2 align-middle sm:px-6 lg:px-8">
            <table className="w-full text-left text-base/7 sm:text-sm/6">
              <thead>
                <tr>
                  <th className="py-2 font-medium whitespace-nowrap text-stone-950">
                    Day
                  </th>
                  {COLUMNS.map((column) => (
                    <th
                      className={`${NUMBER} font-medium whitespace-nowrap text-stone-950`}
                      key={column}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {money.days.map((day) => (
                  <Spent day={day} key={day.dayStart} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Section>
  );
};

const Sessions = ({ page }: SeenProps) => {
  const { models, sessions } = page;

  return (
    <Section title="Sessions and models">
      <Rows>
        <Row term="Mind's session">
          {sessions.mind === null
            ? "None open"
            : `${sessions.mind.id}, opened on day ${sessions.mind.day ?? "?"}${sessions.mind.stale ? ", not to be used again" : ""}`}
        </Row>
        <Row term="Maker's session">
          {sessions.making === null
            ? "None open"
            : `${sessions.making.id}, making “${sessions.making.what}”`}
        </Row>
        <Row term="Mind">{models.mind}</Row>
        <Row term="Sleep">{models.sleep}</Row>
        <Row term="Reader">{models.reader}</Row>
        <Row term="Judge of gifts">{models.judge}</Row>
        <Row term="Maker">{models.maker}</Row>
      </Rows>
    </Section>
  );
};

interface OnXProps {
  x: XSeen;
  /** The real time the page was read. */
  now: number;
  /** Begins a sign-in, and answers with where at X to go. */
  onConnect: () => Promise<string | null>;
  onDisconnect: () => Promise<void>;
}

/**
 * Pikku's name on X: whether Pikku is signed in, what has been written
 * there today, and the way in and out. Signing in leaves this page for X,
 * which sends the browser back here once its owner has said yes or no.
 */
const OnX = ({ x, now, onConnect, onDisconnect }: OnXProps) => {
  const [changing, setChanging] = useState(false);
  const signedIn = x.account !== null;
  const trouble = describeXTrouble(x, now);

  const change = async (): Promise<void> => {
    setChanging(true);

    if (signedIn) {
      await onDisconnect();
    } else {
      const address = await onConnect();

      if (address !== null) {
        window.location.assign(address);
      }
    }

    setChanging(false);
  };

  return (
    <Section title="X">
      <Rows>
        <Row term="Account">{describeX(x, now)}</Row>
        <Row term="Today">{describeXDay(x)}</Row>
        {trouble === null ? null : <Row term="Last trouble">{trouble}</Row>}
      </Rows>
      {x.handle === null ? null : (
        <div>
          <button
            className={SOFT}
            disabled={changing}
            onClick={change}
            type="button"
          >
            {signedIn ? "Sign out of X" : `Sign in to X as @${x.handle}`}
          </button>
        </div>
      )}
    </Section>
  );
};

const SAID = {
  empty: "Say what happens first.",
  failed: "The island could not be reached. Try again in a moment.",
  long: `That is too long. Keep it to ${HAPPENING_MAX_LENGTH} characters or fewer.`,
  unfit: "That is not something that can happen on the island.",
} as const;

interface HappenProps {
  onHappen: AdminTools["happen"];
}

const Happen = ({ onHappen }: HappenProps) => {
  const id = useId();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setSending(true);
    const answer = await onHappen(text);
    setSending(false);

    if (answer?.ok) {
      setText("");
      setSaid(`It happened: “${answer.text}”`);
    } else {
      setSaid(SAID[answer?.why ?? "failed"]);
    }
  };

  return (
    <Section title="Make something happen">
      <form className="flex max-w-xl flex-col gap-4" onSubmit={submit}>
        <div className="flex flex-col gap-2">
          <label className={LABEL} htmlFor={id}>
            What happens on the island
          </label>
          <textarea
            className={FIELD}
            id={id}
            maxLength={HAPPENING_MAX_LENGTH}
            name="text"
            onChange={(event) => {
              setText(event.target.value);
            }}
            placeholder="A crate washed up at the Cove."
            rows={2}
            value={text}
          />
          <p className={`${LINE} text-stone-500`}>
            It is written in the diary for everyone to read, and Pikku is told
            of it at the next turn.
          </p>
        </div>
        <div className="flex">
          <button
            className={PRIMARY}
            disabled={sending || text.trim() === ""}
            type="submit"
          >
            {sending ? "Making it happen…" : "Make it happen"}
          </button>
        </div>
        <output className={`${LINE} block text-stone-950 empty:hidden`}>
          {said}
        </output>
      </form>
    </Section>
  );
};

interface OpenProps {
  page: AdminPage;
  admin: AdminTools;
  /** Whether the server could not be reached the last time it was asked. */
  lost: boolean;
}

const Open = ({ page, admin, lost }: OpenProps) => {
  const { connectX, disconnectX, happen, lock, pause, resume } = admin;
  const [changing, setChanging] = useState(false);
  const paused = page.paused !== null;

  const toggle = async (): Promise<void> => {
    setChanging(true);
    await (paused ? resume() : pause());
    setChanging(false);
  };

  return (
    <>
      {lost ? (
        <output className={`${LINE} block max-w-[65ch] text-stone-950`}>
          The island could not be reached just now. This is what it last said,
          and the page will catch up when it answers again.
        </output>
      ) : null}
      <div className="flex flex-col gap-4 border-t border-stone-950/10 pt-6 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
        <p className={`${LINE} max-w-[65ch] text-stone-950`}>
          {describeState(page)}
        </p>
        <div className="flex shrink-0 gap-3">
          <button
            className={SOFT}
            disabled={changing}
            onClick={toggle}
            type="button"
          >
            {paused ? "Resume Pikku" : "Pause Pikku"}
          </button>
          <button className={SOFT} onClick={lock} type="button">
            Lock
          </button>
        </div>
      </div>
      <div className="@container">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-6 @md:grid-cols-2 @4xl:grid-cols-4">
          <Stat title="Island time">{describeIsland(page.island)}</Stat>
          <Stat title="Right now">{page.island.doing}</Stat>
          <Stat title="Spent today">{describeSpent(page.money)}</Stat>
          <Stat title="Last tick">{describeTick(page)}</Stat>
        </dl>
      </div>
      <Loop page={page} />
      <Money page={page} />
      <Sessions page={page} />
      {page.x === undefined ? null : (
        <OnX
          now={page.now}
          onConnect={connectX}
          onDisconnect={disconnectX}
          x={page.x}
        />
      )}
      <Happen onHappen={happen} />
    </>
  );
};

/** Keeps this page out of search engines, for as long as it is shown. */
const useUnlisted = (): void => {
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);

    return () => {
      meta.remove();
    };
  }, []);
};

/** How Pikku is running, for whoever holds the admin secret. */
export const Admin = () => {
  const admin = useAdmin();
  const { door, open } = admin;
  // What X sent the browser back with, if it has just come from a sign-in.
  const returned = returnedFromX(window.location.search);
  useUnlisted();

  return (
    <>
      <PageHeading title="管理">
        Pikku 的运行状况和花费，以及暂停 Pikku、让小岛上发生点什么的方法。
      </PageHeading>
      {returned === null ? null : (
        <output className={`${LINE} block max-w-[65ch] text-stone-950`}>
          {returned}
        </output>
      )}
      {door.status === "opening" ? <Note>Opening&hellip;</Note> : null}
      {door.status === "locked" ? (
        <SignIn onOpen={open} why={door.why} />
      ) : null}
      {door.status === "open" ? (
        <Open admin={admin} lost={door.lost} page={door.page} />
      ) : null}
    </>
  );
};
