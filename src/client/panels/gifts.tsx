import { useCallback, useState } from "react";

import type {
  GiftsPage,
  KeptGift,
  OwnGift,
  OwnGiftsPage,
} from "../../world/pages.ts";
import { LeaveForm } from "../gifts/leave-form.tsx";
import {
  NOTHING_OWN,
  REFUSALS,
  describeArrival,
  describeKept,
  describeOwn,
  describeLeft,
  describeWaiting,
  nameOfKind,
} from "../gifts/words.ts";
import { usePage } from "../live/use-page.ts";
import type { Loaded } from "../live/use-page.ts";
import { Note } from "../shell.tsx";
import { Count, Heading, Intro, LINE, Rule, SMALL } from "./page.tsx";
import envelope from "./stamps/envelope.webp?url";

const REFRESH_MS = 30_000;

interface KeptProps {
  gift: KeptGift;
}

const Kept = ({ gift }: KeptProps) => (
  <li className="flex flex-col gap-2">
    {gift.kind === "picture" ? (
      <>
        <div className="bg-ink/8 flex aspect-4/3 items-center justify-center overflow-hidden rounded-md">
          <img
            alt=""
            className="max-h-full max-w-full object-contain"
            loading="lazy"
            src={`/api/gifts/${gift.id}.jpg`}
          />
        </div>
        <p className={`${LINE} text-ink`}>{gift.caption}</p>
      </>
    ) : (
      <blockquote className={`${LINE} text-ink`}>
        &ldquo;{gift.note}&rdquo;
      </blockquote>
    )}
    <p className={`${SMALL} text-ink/70 tabular-nums`}>{describeKept(gift)}</p>
  </li>
);

interface OwnProps {
  mine: Loaded<OwnGiftsPage>;
  /** Whether anything can be left at the moment. */
  open: boolean;
}

/**
 * The visitor's own gifts, which nobody else is shown. How many more may be
 * left today is said only while anything can be left at all.
 */
const Own = ({ mine, open }: OwnProps) => {
  const page = mine.status === "ready" ? mine.data : null;

  return (
    <section aria-labelledby="yours" className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-4">
        <Heading id="yours">你的礼物</Heading>
        {page === null || !open ? null : (
          <Count>{describeLeft(page.left)}</Count>
        )}
      </div>
      {page === null || page.gifts.length === 0 ? (
        <p className={`${LINE} text-ink/85`}>{NOTHING_OWN[mine.status]}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {page.gifts.map((gift) => (
            <li className={`${LINE} text-ink/85`} key={gift.id}>
              <span className="text-ink font-medium">
                {nameOfKind(gift.kind)}.
              </span>{" "}
              {describeOwn(gift)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

interface ShelfProps {
  page: GiftsPage;
}

/** What Bigfish has kept, for anyone to see. */
const Shelf = ({ page }: ShelfProps) => (
  <section aria-labelledby="kept" className="flex flex-col gap-3">
    <div className="flex flex-col gap-1.5">
      <Heading id="kept">Bigfish 留了些什么</Heading>
      <p className={`${LINE} text-ink/85`}>{describeWaiting(page.waiting)}</p>
    </div>
    {page.kept.length === 0 ? (
      <p className={`${LINE} text-ink/85`}>Bigfish 还没有留下任何东西。</p>
    ) : (
      <ul className="grid gap-y-8 pt-2">
        {page.kept.map((gift) => (
          <Kept gift={gift} key={gift.id} />
        ))}
      </ul>
    )}
  </section>
);

interface LeavingProps {
  page: GiftsPage;
  mine: Loaded<OwnGiftsPage>;
  /** What was last left from this page, if anything has been. */
  last: OwnGift | null;
  onLeft: (gift: OwnGift) => void;
}

/**
 * The form to leave something with, or why there is none. It is held back
 * until it is known whether the visitor has anything left to leave today, so
 * that nobody writes a note only to have it turned away.
 *
 * The form goes when the day's last thing has been left, and what it said of
 * that thing would go with it. So it is said again here, above the word that
 * there is no more to leave today.
 */
const Leaving = ({ page, mine, last, onLeft }: LeavingProps) => {
  if (!page.open || page.siteKey === null) {
    return <p className={`${LINE} text-ink/85`}>{REFUSALS.closed}</p>;
  }

  if (mine.status === "loading") {
    return null;
  }

  if (mine.status === "ready" && mine.data.left === 0) {
    return (
      <>
        {last === null ? null : (
          <output className={`${LINE} text-ink block`}>
            {describeArrival(last)}
          </output>
        )}
        <p className={`${LINE} text-ink/85`}>{REFUSALS.limit}</p>
      </>
    );
  }

  return (
    <div className="pt-2">
      <LeaveForm onLeft={onLeft} siteKey={page.siteKey} />
    </div>
  );
};

interface DoorProps {
  page: GiftsPage;
  /** What has been left from this page since it was opened, latest last. */
  left: readonly OwnGift[];
  onLeft: (gift: OwnGift) => void;
}

const Door = ({ page, left, onLeft }: DoorProps) => {
  // Asked again each time something is left, so the list is never behind.
  // The address changes only to get past the browser's own copy of it.
  const mine = usePage<OwnGiftsPage>(
    `/api/gifts/mine?left=${left.length}`,
    REFRESH_MS,
    "/api/gifts/mine"
  );

  return (
    <div className="flex flex-col gap-5">
      {/* A notice pinned to the page, with a coral edge. */}
      <section
        aria-labelledby="leave"
        className="border-coral flex flex-col gap-2 rounded-r-lg border-l-[3px] bg-[#f9e6c5] px-4 py-3.5"
      >
        <Heading id="leave">留下点什么</Heading>
        <Leaving
          last={left.at(-1) ?? null}
          mine={mine}
          onLeft={onLeft}
          page={page}
        />
      </section>
      <Own mine={mine} open={page.open && page.siteKey !== null} />
      <Rule />
      <Shelf page={page} />
    </div>
  );
};

/** Where a visitor leaves something for Bigfish, and sees what Bigfish kept. */
export const Gifts = () => {
  const [left, setLeft] = useState<readonly OwnGift[]>([]);

  const loaded = usePage<GiftsPage>(
    `/api/gifts?left=${left.length}`,
    REFRESH_MS,
    "/api/gifts"
  );

  const onLeft = useCallback((gift: OwnGift) => {
    setLeft((was) => [...was, gift]);
  }, []);

  return (
    <>
      <Intro stamp={envelope}>
        给 Bigfish
        留一张小纸条或一张图，一天一件。它会放进洼地的邮箱里，一直等到 Bigfish
        下次回家醒来。Bigfish
        留下自己喜欢的，放走其余的。只收纸条和图片，不收吃的。
      </Intro>
      {loaded.status === "loading" ? <Note>正在查看&hellip;</Note> : null}
      {loaded.status === "failed" || loaded.status === "missing" ? (
        <Note>无法联系上小岛。请稍后再试。</Note>
      ) : null}
      {loaded.status === "ready" ? (
        <Door left={left} onLeft={onLeft} page={loaded.data} />
      ) : null}
    </>
  );
};
