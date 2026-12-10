import { readFile } from "node:fs/promises";
import process from "node:process";
import { parseEnv } from "node:util";

import { ADMIN_GIFTS_SHOWN } from "../src/world/admin.ts";
import { COMMANDS, isCommand, run } from "./admin/commands.ts";
import type { Typed } from "./admin/flags.ts";
import { readArgs } from "./admin/flags.ts";
import type { Settings } from "./admin/target.ts";
import { fileFor, findTarget, LIVE_FILE, LOCAL_FILE } from "./admin/target.ts";

/**
 * Looks after a running Bigfish from the command line: how it is doing, what
 * visitors have left, and the few things an admin can do about either.
 *
 *   bun run admin status            the Bigfish on this machine
 *   bun run admin gifts --live      the deployed one
 *
 * Each command is one of the admin requests, so it needs that Bigfish's admin
 * secret. See docs/running/admin.mdx.
 */

const HELP = `Usage: bun run admin <command> [options]

  status               How Bigfish is doing: the loop, the money and what is under way
  gifts                The latest gifts, whatever became of them, with their IDs
  remove-gift <id>     Take a gift off the island for good
  pause                Put Bigfish to bed until resumed. Nothing that costs is started
  resume               Let Bigfish up
  happen "<sentence>"  Make something happen on the island. Bigfish is told as news
  test-alert           Send a test line to where word of trouble goes
  look-back <hours>    Have Bigfish read what was written to it on X in the hours
                       before it was signed in, which it never reads otherwise

  --live               Ask the deployed Bigfish, with PIKKU_URL and ADMIN_SECRET
                       from ${LIVE_FILE}. Without it, the Bigfish on this machine
                       is asked, with ADMIN_SECRET from ${LOCAL_FILE}
  --to <url>           Ask the Bigfish at this address instead. One that is not
                       on this machine needs --live as well
  --limit <n>          How many gifts to show. Default: ${ADMIN_GIFTS_SHOWN}
  --json               Print the answer as JSON
  --help               Show this

The environment's PIKKU_URL, ADMIN_SECRET and WORLD_PORT come before a file's.`;

/** The settings in a file, or none if the file is not there. */
const readSettings = async (file: string): Promise<Settings> => {
  try {
    return parseEnv(await readFile(file, "utf-8"));
  } catch {
    return {};
  }
};

const say = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

const main = async ({ command, words, ...flags }: Typed): Promise<boolean> => {
  if (flags.help || command === undefined) {
    say(HELP);

    return true;
  }

  if (!isCommand(command)) {
    say(`There is no command "${command}". There are: ${COMMANDS.join(", ")}.`);

    return false;
  }

  // Declared as always there, but each is only there if it has been set.
  const env: Settings = {
    ADMIN_SECRET: process.env.ADMIN_SECRET,
    PIKKU_URL: process.env.PIKKU_URL,
    WORLD_PORT: process.env.WORLD_PORT,
  };

  const found = findTarget({
    env,
    live: flags.live,
    to: flags.to,
    vars: await readSettings(fileFor(flags.live)),
  });

  if (!found.ok) {
    say(found.why);

    return false;
  }

  const outcome = await run(
    command,
    { limit: flags.limit, words },
    { send: fetch, target: found.target }
  );

  say(
    flags.json && outcome.answer !== undefined
      ? JSON.stringify(outcome.answer, null, 2)
      : outcome.said
  );

  return outcome.ok;
};

const read = readArgs(process.argv.slice(2));

if (read.ok) {
  process.exitCode = (await main(read.typed)) ? 0 : 1;
} else {
  say(read.why);
  process.exitCode = 1;
}
