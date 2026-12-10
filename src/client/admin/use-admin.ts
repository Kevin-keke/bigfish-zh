import { useCallback, useEffect, useState } from "react";

import type { Json } from "../../server/json.ts";
import type {
  AdminPage,
  HappeningAnswer,
  XConnect,
} from "../../world/admin.ts";

const REFRESH_MS = 10_000;

/** Why the admin page is not open. */
export type Locked =
  /** Nobody has given a secret yet. */
  | "none"
  /** The secret that was given is not the right one. */
  | "wrong"
  /** The server has no secret set, so there is no admin page. */
  | "off"
  /** The server could not be reached. */
  | "failed";

/** How far the admin page has got. */
export type Door =
  | { status: "locked"; why: Locked }
  | { status: "opening" }
  | {
      status: "open";
      page: AdminPage;
      /**
       * Whether the server could not be reached the last time it was asked.
       * The page is then what it last said, and may be well out of date.
       */
      lost: boolean;
    };

interface Asking {
  secret: string;
  path: string;
  /** What to send. A request that sends nothing only reads. */
  body?: Json;
  post?: boolean;
}

/** Asks the server, carrying the secret. Null if it could not be reached. */
const ask = async (asking: Asking): Promise<Response | null> => {
  const sends = asking.post === true || asking.body !== undefined;

  try {
    return await fetch(`/api/admin${asking.path}`, {
      body: asking.body === undefined ? undefined : JSON.stringify(asking.body),
      headers: { Authorization: `Bearer ${asking.secret}` },
      method: sends ? "POST" : "GET",
    });
  } catch {
    return null;
  }
};

/** Why the server would not show the page, by the status it answered with. */
const REFUSALS: ReadonlyMap<number, Locked> = new Map([
  [401, "wrong"],
  [404, "off"],
]);

const isLocked = (answer: AdminPage | Locked): answer is Locked =>
  typeof answer === "string";

/** Reads the page, or says why it cannot be read. */
const read = async (secret: string): Promise<AdminPage | Locked> => {
  const response = await ask({ path: "", secret });

  if (response === null) {
    return "failed";
  }

  if (!response.ok) {
    return REFUSALS.get(response.status) ?? "failed";
  }

  // SAFETY: this is our own server's answer, and it builds the page as the
  // same `AdminPage`, from `src/world/admin.ts`.
  return (await response.json()) as AdminPage;
};

/**
 * A secret as it was given. Each giving is a try of its own, so the same
 * secret given again is asked of the server again at once, and not when the
 * page next comes round to asking.
 */
interface Given {
  secret: string;
}

/** What the admin page is given to work with. */
export interface AdminTools {
  door: Door;
  /** Tries a secret. */
  open: (secret: string) => void;
  /** Forgets the secret. */
  lock: () => void;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  /**
   * Changes how the island runs: how fast its clock goes, and the most a day
   * may cost. A field left out is left as it was.
   */
  configure: (asked: {
    clockScale?: number | null;
    budget?: number | null;
  }) => Promise<void>;
  /** Asks for something to happen. Null if no answer came back. */
  happen: (text: string) => Promise<HappeningAnswer | null>;
  /**
   * Begins signing Bigfish in to X, and answers with the address at X to go
   * to. Null if X is not set up, or no answer came back.
   */
  connectX: () => Promise<string | null>;
  /** Signs Bigfish out of X. */
  disconnectX: () => Promise<void>;
}

/**
 * Keeps the admin page: the secret for as long as the page is open, and what
 * the server last said, asked again every few seconds.
 *
 * The secret is held here, in the page's memory, and written down nowhere:
 * not in the tab's storage, the browser's or a cookie, where it would lie in
 * clear text and outlast the page. A page that is loaded again asks for it
 * again, and a password manager can fill it in.
 */
export const useAdmin = (): AdminTools => {
  const [given, setGiven] = useState<Given | null>(null);
  const [door, setDoor] = useState<Door>({ status: "locked", why: "none" });
  const secret = given?.secret ?? null;

  useEffect(() => {
    if (given === null) {
      return;
    }

    const tried = given.secret;
    let stopped = false;

    const load = async (): Promise<void> => {
      const answer = await read(tried);

      if (stopped) {
        return;
      }

      if (!isLocked(answer)) {
        setDoor({ lost: false, page: answer, status: "open" });
      } else if (answer === "failed") {
        // What was last heard stays on the page until the server is back,
        // and the page says that it has lost touch.
        setDoor((current) =>
          current.status === "open"
            ? { ...current, lost: true }
            : { status: "locked", why: "failed" }
        );
      } else {
        setGiven(null);
        setDoor({ status: "locked", why: answer });
      }
    };

    load();

    const timer = setInterval(() => {
      load();
    }, REFRESH_MS);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [given]);

  const open = useCallback((tried: string): void => {
    setDoor({ status: "opening" });
    setGiven({ secret: tried });
  }, []);

  const lock = useCallback((): void => {
    setGiven(null);
    setDoor({ status: "locked", why: "none" });
  }, []);

  const change = useCallback(
    async (path: string, body?: Json): Promise<void> => {
      const response =
        secret === null ? null : await ask({ body, path, post: true, secret });

      if (response?.ok) {
        // SAFETY: as in `read`. The server answers a change with the page.
        const page = (await response.json()) as AdminPage;
        // The page may have been locked while this was asked. An answer
        // that comes after that is not shown: it would open the page again
        // with no secret behind it.
        setDoor((current) =>
          current.status === "open"
            ? { lost: false, page, status: "open" }
            : current
        );
      }
    },
    [secret]
  );

  const pause = useCallback(() => change("/pause"), [change]);
  const resume = useCallback(() => change("/resume"), [change]);

  const configure = useCallback(
    (asked: { clockScale?: number | null; budget?: number | null }) =>
      change("/settings", asked),
    [change]
  );

  const happen = useCallback(
    async (text: string): Promise<HappeningAnswer | null> => {
      const response =
        secret === null
          ? null
          : await ask({ body: { text }, path: "/event", secret });

      const answered = response?.status === 200 || response?.status === 422;

      // SAFETY: the server answers with these two statuses only from
      // `placeEvent`, which gives a `HappeningAnswer` from the same file.
      return response && answered
        ? ((await response.json()) as HappeningAnswer)
        : null;
    },
    [secret]
  );

  const disconnectX = useCallback(() => change("/x/disconnect"), [change]);

  const connectX = useCallback(async (): Promise<string | null> => {
    const response =
      secret === null
        ? null
        : await ask({ path: "/x/connect", post: true, secret });

    if (!response?.ok) {
      return null;
    }

    // SAFETY: the server answers this with a 200 only from `connectX`, which
    // gives an `XConnect` from the same file.
    const answer = (await response.json()) as XConnect;

    return answer.ok ? answer.url : null;
  }, [secret]);

  return {
    configure,
    connectX,
    disconnectX,
    door,
    happen,
    lock,
    open,
    pause,
    resume,
  };
};
