/**
 * Which Bigfish the admin commands ask, and with what secret. The secret never
 * goes over a connection that anyone between here and there could read, and
 * the secret of the Bigfish on this machine never leaves this machine: an
 * address anywhere else is only asked with `--live`, which reads the
 * deployed Bigfish's own file.
 */

/** The settings the commands read, from the environment or from a file. */
export interface Settings {
  /** The admin secret of the Bigfish being asked. */
  ADMIN_SECRET?: string;
  /** Where that Bigfish is. */
  PIKKU_URL?: string;
  /** The port the world is on, on this machine. */
  WORLD_PORT?: string;
}

/** The file of settings for the Bigfish on this machine. */
export const LOCAL_FILE = ".dev.vars";

/** The file of settings for a deployed Bigfish. Git ignores it. */
export const LIVE_FILE = ".env.live";

/** The port the world is on unless it has been moved. */
const WORLD_PORT = "8787";

/** What was asked of the commands about where to send them. */
export interface Asked {
  /** The address given with `--to`, if one was. */
  to: string | undefined;
  /** Whether the deployed Bigfish was asked for, with `--live`. */
  live: boolean;
  /** Settings from the environment. They come before the file's. */
  env: Settings;
  /** Settings from the file. */
  vars: Settings;
}

/** A Bigfish to ask, and the secret to ask it with. */
export interface Target {
  /** Its address, with no path. */
  origin: string;
  secret: string;
}

export type Found = { ok: true; target: Target } | { ok: false; why: string };

/** A setting that is there and is not empty. */
const set = (value: string | undefined): string | undefined =>
  value === undefined || value.trim() === "" ? undefined : value.trim();

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const isLocal = (hostname: string): boolean =>
  LOCAL_HOSTS.has(hostname) || hostname.endsWith(".localhost");

/** An address that says how it is to be reached, as `https://` does. */
const WHOLE = /^[a-z][a-z\d+.-]*:\/\//iu;

/** The first character that can be printed, and the one after the last. */
const SPACE = 0x20;
const DELETE = 0x7f;

/**
 * Whether a character is one that cannot go in a request's header, such as
 * a line break. A secret with one in it cannot be sent, and what fails to
 * send it may print it.
 */
const isUnsendable = (character: string): boolean => {
  const code = character.codePointAt(0) ?? 0;

  return code < SPACE || code === DELETE;
};

/** The file the settings for this are read from. */
export const fileFor = (live: boolean): string =>
  live ? LIVE_FILE : LOCAL_FILE;

/** Where to ask, before it has been checked. */
const addressOf = (asked: Asked): string | undefined => {
  const given =
    set(asked.to) ?? set(asked.env.PIKKU_URL) ?? set(asked.vars.PIKKU_URL);

  if (given !== undefined || asked.live) {
    return given;
  }

  const port =
    set(asked.env.WORLD_PORT) ?? set(asked.vars.WORLD_PORT) ?? WORLD_PORT;

  return `http://localhost:${port}`;
};

/**
 * Works out which Bigfish to ask. With nothing said it is the one on this
 * machine. A deployed one has to be asked for with `--live`, and named, in
 * its file or with `--to`.
 */
export const findTarget = (asked: Asked): Found => {
  const file = fileFor(asked.live);
  const address = addressOf(asked);

  if (address === undefined) {
    return {
      ok: false,
      why: `Say where the deployed Bigfish is: set PIKKU_URL in ${file}, or pass --to.`,
    };
  }

  // Without `https://` or the like in front, `localhost:8787` reads as an
  // address of a kind called "localhost", which is nowhere.
  if (!(WHOLE.test(address) && URL.canParse(address))) {
    return {
      ok: false,
      why: `${address} is not an address. Give it whole, as in https://your-bigfish.example.`,
    };
  }

  const url = new URL(address);
  const local = isLocal(url.hostname);

  const safe = url.protocol === "https:" || (url.protocol === "http:" && local);

  if (!safe) {
    return {
      ok: false,
      why: `${url.origin} is not asked: the admin secret only goes over https, or to this machine.`,
    };
  }

  // The secret read without `--live` is this machine's own.
  if (!(asked.live || local)) {
    return {
      ok: false,
      why: `${url.origin} is not on this machine. Add --live to ask it, with its ADMIN_SECRET in ${LIVE_FILE}.`,
    };
  }

  const secret = set(asked.env.ADMIN_SECRET) ?? set(asked.vars.ADMIN_SECRET);

  if (secret === undefined) {
    return {
      ok: false,
      why: `There is no admin secret to ask with. Set ADMIN_SECRET in ${file}.`,
    };
  }

  if ([...secret].some(isUnsendable)) {
    return {
      ok: false,
      why: "The admin secret has a line break in it, or another character that cannot be sent. Set ADMIN_SECRET on one line.",
    };
  }

  return { ok: true, target: { origin: url.origin, secret } };
};
