import { Suspense, lazy, useCallback, useState } from "react";

import { dayPhase } from "../../world/clock.ts";
import { advanceCreature } from "../../world/creature.ts";
import { placeOf } from "../../world/describe.ts";
import { energyOf, moodOf } from "../../world/feelings.ts";
import { waitingIn } from "../../world/gifts.ts";
import type { ViewerState } from "../../world/viewer.ts";
import { weatherAt } from "../../world/weather.ts";
import { Boundary } from "../hud/boundary.tsx";
import { Gauges } from "../hud/gauges.tsx";
import { InterfaceSwitch } from "../hud/interface-switch.tsx";
import { Menu } from "../hud/menu.tsx";
import { Panel } from "../hud/panel.tsx";
import { SoundSwitch } from "../hud/sound-switch.tsx";
import { Asleep, Doing, Time } from "../hud/status.tsx";
import { PAPER, TIPPED } from "../hud/surface.ts";
import { Overhead } from "../hud/thought.tsx";
import { PANEL_COVERS, useBeside } from "../hud/use-beside.ts";
import { usePanel } from "../hud/use-panel.ts";
import { shownOf, useThought } from "../hud/use-thought.ts";
import { Welcome, useWelcome } from "../hud/welcome.tsx";
import { useNow } from "../live/use-now.ts";
import { useBigfish } from "../live/use-pikku.ts";
import { Brain } from "../panels/brain.tsx";
import { Diary } from "../panels/diary.tsx";
import { Gallery } from "../panels/gallery.tsx";
import { Gifts } from "../panels/gifts.tsx";
import { Memories } from "../panels/memories.tsx";
import portrait from "../panels/stamps/pikku-portrait.webp?url";
import type { PanelId } from "../routes.ts";
import { useTitle } from "../shell.tsx";
import { pop } from "../sound/sound.ts";

/**
 * The island is drawn with a library big enough to be worth fetching apart
 * from the rest, so that the page's words are there first.
 */
const IslandScene = lazy(async () => {
  const scene = await import("../scene/island-scene.tsx");

  return { default: scene.IslandScene };
});

/** How often what is laid over the island catches up with it, in real ms. */
const REFRESH_MS = 250;

/** A line laid over the middle of the island, for when something is up. */
const NOTICE = `paper-slip px-4 py-2 text-center text-base/6 font-semibold text-pretty sm:text-sm/6 ${PAPER}`;

const TITLES: Readonly<Record<PanelId, string>> = {
  brain: "Bigfish 是谁",
  diary: "日记",
  gallery: "画廊",
  gifts: "礼物",
  memories: "记忆",
};

/** The stamp printed beside a panel's name, for the one that has one. */
const STAMPS: Readonly<Partial<Record<PanelId, string>>> = {
  brain: portrait,
};

const CONTENTS: Readonly<Record<PanelId, () => React.JSX.Element>> = {
  brain: Brain,
  diary: Diary,
  gallery: Gallery,
  gifts: Gifts,
  memories: Memories,
};

interface WorldProps {
  state: ViewerState;
  connected: boolean;
  getNow: () => number;
  /** How much of the right of the screen a panel is covering, in pixels. */
  covered: number;
  /** Whether everything laid over the island has been put away. */
  bare: boolean;
  /** Opens the diary over the island. Null while the diary is open. */
  onDiary: (() => void) | null;
  /**
   * Puts away the note for someone who has not been before. Null when the
   * note is not to show: it has been read, or a panel is open over it.
   */
  onMet: (() => void) | null;
}

/**
 * The island filling the screen, with how Bigfish is laid over it. With that
 * put away, two things stay. One is what Bigfish is thinking and saying, which
 * is Bigfish's and not the page's. The other is the word that touch with the island has
 * been lost, since from then on the picture may not be what is so.
 */
const World = ({
  state,
  connected,
  getNow,
  covered,
  bare,
  onDiary,
  onMet,
}: WorldProps) => {
  const now = useNow(getNow, REFRESH_MS);
  const { creature } = advanceCreature(state.creature, now, state.seed);

  // A thought explains one activity, so it goes once that activity is over.
  const stillDoingIt =
    creature.activity.startedAt === state.creature.activity.startedAt;

  const thought = shownOf(
    useThought(state.thought, state.creature.activity.startedAt, stillDoingIt)
  );

  // What Bigfish said goes with the thought of the turn it was said on.
  const said = shownOf(
    useThought(state.said?.text ?? null, state.said?.at ?? 0, stillDoingIt)
  );

  return (
    <>
      <div className="fixed inset-0">
        <Suspense fallback={<div className="size-full bg-sky-200" />}>
          <IslandScene
            activePlace={placeOf(creature.activity).id}
            covered={covered}
            getNow={getNow}
            overhead={
              thought === null && said === null ? null : (
                <Overhead said={said} thought={thought} />
              )
            }
            state={state}
            whole
          />
        </Suspense>
      </div>
      {bare ? null : (
        <div
          className={`pointer-events-none fixed top-(--edge-top) left-(--edge-left) flex gap-2.5 *:pointer-events-auto ${TIPPED}`}
        >
          <Time
            now={now}
            phase={dayPhase(now)}
            weather={weatherAt(now, state.seed)}
          />
          <SoundSwitch />
        </div>
      )}
      {bare ? null : (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--edge-top)+--spacing(13))] z-10 flex flex-col items-center gap-2 px-16 *:pointer-events-auto sm:px-4 lg:top-(--edge-top) lg:px-64">
          <Doing activity={creature.activity} />
          <Asleep
            activity={creature.activity}
            clockScale={state.clockScale}
            now={now}
            onDiary={onDiary}
          />
        </div>
      )}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-(--edge-bottom) flex flex-col items-center gap-3 px-3 *:pointer-events-auto ${TIPPED}`}
      >
        {connected ? null : (
          <output className={NOTICE}>
            Lost touch with the island. Trying again.
          </output>
        )}
        {onMet === null ? null : <Welcome onClose={onMet} />}
        {bare ? null : (
          <Gauges
            energy={energyOf(creature)}
            mood={moodOf(creature)}
            needs={creature.needs}
          />
        )}
      </div>
    </>
  );
};

/** How many gifts are in the letterbox, as far as is known yet. */
const inLetterbox = (state: ViewerState | null): number =>
  waitingIn(state?.gifts ?? []);

interface IslandProps {
  /** The panel the address asked for, if it asked for one. */
  opened: PanelId | null;
}

/**
 * The island, with Bigfish on it, as it is right now. It is the whole page:
 * everything else there is to see opens over it.
 */
export const Island = ({ opened }: IslandProps) => {
  const { connected, getNow, state } = useBigfish();
  const [panel, show] = usePanel(opened);

  // Opening a panel and shutting one each make their own little pop.
  const open = useCallback(
    (next: PanelId | null): void => {
      pop(next !== null);
      show(next);
    },
    [show]
  );

  const beside = useBeside();
  const [unmet, meet] = useWelcome();

  // A narrow screen has room for the island or for what is laid over it,
  // and not for both, so it begins with only the island. An open page brings
  // the rest back, to be read by.
  const [hidden, setHidden] = useState(!beside);
  const bare = hidden && panel === null;

  // The note for a first visit lies where the switch goes, so the switch
  // waits for it to be put away. A narrow screen has no note: there it
  // covered Bigfish, whom the visitor had come to see.
  const noted = unmet && beside && panel === null && !bare;
  const Contents = panel === null ? null : CONTENTS[panel];
  useTitle(panel === null ? null : TITLES[panel]);

  return (
    <div className="text-ink isolate">
      <h1 className="sr-only">Bigfish&rsquo;s World</h1>
      {state === null ? (
        <div className="fixed inset-0 grid place-items-center bg-sky-200 p-6">
          <output className={NOTICE}>Looking for Bigfish&hellip;</output>
        </div>
      ) : (
        <World
          bare={bare}
          connected={connected}
          covered={panel !== null && beside ? PANEL_COVERS : 0}
          getNow={getNow}
          onDiary={
            panel === "diary"
              ? null
              : () => {
                  open("diary");
                }
          }
          onMet={noted ? meet : null}
          state={state}
        />
      )}
      {/* On a narrow screen an open panel covers most of the menu. */}
      {bare ? null : (
        <div
          className={`fixed top-(--edge-top) right-(--edge-right) data-open:max-sm:hidden ${TIPPED}`}
          data-open={panel === null ? undefined : ""}
        >
          <Menu onOpen={open} open={panel} waiting={inLetterbox(state)} />
        </div>
      )}
      {/*
        In the bottom corner, level with the rings, which keep clear of it.
        It does not move when it is pressed, so it can be pressed again. On
        a narrow screen an open panel covers it.
      */}
      {noted ? null : (
        <div
          className={`fixed bottom-(--edge-bottom) left-(--edge-left) data-open:max-sm:hidden sm:bottom-[calc(var(--edge-bottom)+--spacing(1.5))] ${TIPPED}`}
          data-open={panel === null ? undefined : ""}
        >
          <InterfaceSwitch
            bare={bare}
            onSwitch={() => {
              if (bare) {
                setHidden(false);

                return;
              }

              setHidden(true);

              if (panel !== null) {
                open(null);
              }
            }}
          />
        </div>
      )}
      {panel === null || Contents === null ? null : (
        <Panel
          onClose={() => {
            open(null);
          }}
          stamp={STAMPS[panel] ?? null}
          title={TITLES[panel]}
        >
          {/* A new one for each page, so that one page's trouble is not the next's. */}
          <Boundary key={panel}>
            <Contents />
          </Boundary>
        </Panel>
      )}
    </div>
  );
};
