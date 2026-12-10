import {
  BookOpen,
  Brain,
  FileText,
  Gift,
  Heart,
  History,
  Images,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { DOCS, PANELS, SUPPORT } from "../routes.ts";
import type { Panel, PanelId } from "../routes.ts";
import { GitHubLink } from "./github-link.tsx";
import { FOCUS, ICON, PAPER, PRESSED } from "./surface.ts";
import { Tip } from "./tip.tsx";
import { isForBrowser } from "./use-panel.ts";

const ICONS: Readonly<Record<PanelId, LucideIcon>> = {
  brain: Brain,
  diary: BookOpen,
  gallery: Images,
  gifts: Gift,
  memories: History,
};

/** How far each button's paper is turned, in degrees, along the row. */
const TURNS = [-9, 17, 4, -22, 11, -15, 7];

const turned = (place: number): CSSProperties => ({
  "--paper-turn": `${TURNS[place] ?? 0}deg`,
});

const DISC = `group/link paper-disc grid size-11 place-items-center aria-[current=page]:[--paper-colour:var(--color-ink)] sm:size-12 ${PAPER} ${PRESSED} ${FOCUS}`;

interface FaceProps {
  icon: LucideIcon;
}

/** What is printed on a button, and the room round it for a finger. */
const Face = ({ icon: Icon }: FaceProps) => (
  <>
    <span
      aria-hidden="true"
      className="absolute top-1/2 left-1/2 size-[max(100%,3rem)] -translate-1/2 pointer-fine:hidden"
    />
    <Icon
      aria-hidden="true"
      className={`group-aria-[current=page]/link:stroke-paper size-5.5 sm:size-6 ${ICON}`}
    />
  </>
);

/** How many things are in the letterbox, on a dot at the button's corner. */
const COUNT =
  "paper paper-disc absolute -top-1.5 -right-1.5 grid h-5.5 min-w-5.5 place-items-center px-1.5 text-sm/5 font-extrabold text-paper-bright tabular-nums [--paper-colour:var(--color-brick)] [--paper-turn:9deg]";

interface WayProps {
  panel: Panel;
  /** Where the button is along the row. */
  place: number;
  /** Whether this is the panel that is open. */
  current: boolean;
  /** A number to print at its corner, or nothing for none. */
  count: number;
  onOpen: (panel: PanelId | null) => void;
}

/** The way to one panel: a link to its own address, which opens it here. */
const Way = ({ panel, place, current, count, onOpen }: WayProps) => (
  <div className="group relative">
    <a
      aria-current={current ? "page" : undefined}
      aria-label={
        count > 0 ? `${panel.label}，邮箱里有 ${count} 件` : panel.label
      }
      className={DISC}
      href={panel.href}
      style={turned(place)}
      onClick={(event) => {
        if (isForBrowser(event)) {
          return;
        }

        event.preventDefault();
        onOpen(current ? null : panel.id);
      }}
    >
      <Face icon={ICONS[panel.id]} />
      {count > 0 ? (
        <span aria-hidden="true" className={COUNT}>
          {count}
        </span>
      ) : null}
    </a>
    {current ? null : (
      <div className="max-sm:hidden">
        <Tip side="below">
          {count > 0 ? `${panel.label}：邮箱里有 ${count} 件` : panel.label}
        </Tip>
      </div>
    )}
  </div>
);

interface MenuProps {
  /** The panel that is open, if one is. */
  open: PanelId | null;
  /** Asks for a panel to be opened, or for the open one to be shut. */
  onOpen: (panel: PanelId | null) => void;
  /** How many gifts are in the letterbox, for Bigfish to take out. */
  waiting: number;
}

/**
 * The way to everything else there is to see about Bigfish. Each is a link to
 * its own address, which opens it over the island. The way to the gifts has
 * how many are in the letterbox printed at its corner. The last three are
 * apart from the island and open in a tab of their own: the docs, the way
 * to help pay for Bigfish's keep, and Bigfish's code. The button for the code
 * is in the row only on a narrow screen, and has a corner to itself
 * anywhere wider.
 */
export const Menu = ({ open, onOpen, waiting }: MenuProps) => (
  <nav aria-label="更多关于 Bigfish" className="flex gap-2.5 max-sm:flex-col">
    {PANELS.map((panel, index) => (
      <Way
        count={panel.id === "gifts" ? waiting : 0}
        current={panel.id === open}
        key={panel.id}
        onOpen={onOpen}
        panel={panel}
        place={index}
      />
    ))}
    <div className="group relative">
      <a
        aria-label={`${DOCS.label}，在新标签页打开`}
        className={DISC}
        href={DOCS.href}
        rel="noopener noreferrer"
        style={turned(PANELS.length)}
        target="_blank"
      >
        <Face icon={FileText} />
      </a>
      <div className="max-sm:hidden">
        <Tip side="below">{DOCS.label}</Tip>
      </div>
    </div>
    <div className="group relative">
      <a
        aria-label={`${SUPPORT.label}，在新标签页打开`}
        className={DISC}
        href={SUPPORT.href}
        rel="noopener noreferrer"
        style={turned(PANELS.length + 1)}
        target="_blank"
      >
        <Face icon={Heart} />
      </a>
      <div className="max-sm:hidden">
        <Tip edge="page-end" side="below">
          {SUPPORT.label}
        </Tip>
      </div>
    </div>
    <GitHubLink />
  </nav>
);
