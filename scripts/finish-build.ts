/**
 * Finishes a build of the site, which `blume build` leaves three things
 * short of a Worker that can be run and deployed. Run by `bun run build`.
 *
 * The Worker's entry. Blume ends a build by writing a small Worker of its
 * own in front of this project's (dist/server/blume-worker.mjs). It answers
 * a few things itself, such as a docs page asked for as Markdown, and hands
 * the rest on. But it hands on only requests. Cloudflare looks on the entry
 * it is given for everything else a Worker has, and two things were not
 * there:
 *
 * - The Durable Object's class. Without it a deploy is refused.
 * - What answers the cron. Without it a deploy goes through and the cron
 *   finds nothing to run, so the watch kept over Bigfish is never kept and no
 *   word of trouble is ever sent.
 *
 * So an entry is written here to go in front of Blume's
 * (dist/server/pikku-worker.mjs), and the built config is pointed at it. It
 * is Blume's Worker with everything this project's Worker answers that
 * Blume's does not, and the class.
 *
 * What goes with every page. The site's pages are plain files, which
 * Cloudflare serves with the headers a file in the built site lists
 * (dist/client/_headers). Blume writes that file, and a file of this
 * project's own in `public/` would take the place of Blume's rules, not be
 * added to them. So this project's rules are added here: a browser is told
 * to take each file for what it says it is, and no other site may show a
 * page of this one inside a page of its own, where a visitor could be led to
 * press what they cannot see. What the world answers is not a file, and
 * carries its own (src/server/headers.ts).
 *
 * The settings for this machine. `bun run preview` reads `.dev.vars` where
 * development does, at the top of the project, and needs nothing from here.
 * But a build copies the file's secrets beside the built Worker, and Wrangler
 * reads that copy when it is pointed at the built config itself. The rest of
 * the file is copied here, so that a Worker run that way keeps the clock and
 * the mind that development has: `MIND_MODEL=none` left behind would be a
 * real mind, and a bill, that nobody asked for. Nothing in the file is
 * deployed.
 */
import { copyFile, readFile, writeFile } from "node:fs/promises";

const BUILT = "dist/server";
const CONFIG = `${BUILT}/wrangler.json`;
const WRAPPER = "blume-worker.mjs";
const ENTRY = "pikku-worker.mjs";
const CLASS = "CreatureAgent";
const HEADERS = "dist/client/_headers";

/**
 * What goes with every page of the site, as Cloudflare reads it.
 *
 * The island's sound is heard on an iPhone that is on silent because the page
 * tells Safari what kind of sound it is (`src/client/sound/sound.ts`), and
 * Safari heeds that only from a page that may ask for the microphone. It
 * does not read `Permissions-Policy` yet, so `microphone=()` costs nothing
 * there. If it comes to read it, the sound will go quiet on a silent iPhone
 * again until this says `microphone=(self)`.
 */
const WITH_EVERY_PAGE = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "  X-Frame-Options: SAMEORIGIN",
  "  Referrer-Policy: strict-origin-when-cross-origin",
  "  Permissions-Policy: camera=(), geolocation=(), microphone=()",
  "  Content-Security-Policy: frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'",
].join("\n");

const SETTINGS = ".dev.vars";

/** The line the wrapper brings this project's Worker in with. */
const BRINGS_IN = /^import server from (?<from>"[^"\n]+");$/mu;

const config: { main?: string } = JSON.parse(await readFile(CONFIG, "utf-8"));

/**
 * The entry that goes in front of Blume's. What Blume's Worker answers comes
 * last, so a request still goes to it first, and whatever it does not answer
 * is this project's Worker's own.
 */
const entryFor = (from: string): string =>
  [
    "// Written by scripts/finish-build.ts, which says why.",
    `import site from "./${WRAPPER}";`,
    `import worker from ${from};`,
    "",
    `export { ${CLASS} } from ${from};`,
    "",
    "export default { ...worker, ...site };",
    "",
  ].join("\n");

const exportWorld = async (): Promise<string> => {
  if (config.main === ENTRY) {
    return `The built Worker's entry is ${ENTRY} already.`;
  }

  if (config.main !== WRAPPER) {
    // Blume wrote no Worker of its own, so the entry is this project's.
    return `The built Worker's entry is ${config.main ?? "not set"}: nothing to add.`;
  }

  const path = `${BUILT}/${WRAPPER}`;
  const source = await readFile(path, "utf-8");
  const from = BRINGS_IN.exec(source)?.groups?.from;

  if (from === undefined) {
    throw new Error(
      `${path} no longer brings the Worker in as it did, so an entry cannot be written to go in front of it. Read it, and bring scripts/finish-build.ts up to date.`
    );
  }

  await writeFile(`${BUILT}/${ENTRY}`, entryFor(from), "utf-8");
  await writeFile(CONFIG, JSON.stringify({ ...config, main: ENTRY }), "utf-8");

  return `Wrote ${BUILT}/${ENTRY} as the built Worker's entry: ${WRAPPER}, with the cron and ${CLASS}.`;
};

const guardPages = async (): Promise<string> => {
  const rules = await readFile(HEADERS, "utf-8");

  if (rules.includes(WITH_EVERY_PAGE)) {
    return `${HEADERS} already says what goes with every page.`;
  }

  await writeFile(HEADERS, `${rules.trimEnd()}\n${WITH_EVERY_PAGE}\n`, "utf-8");

  return `Added to ${HEADERS} what goes with every page.`;
};

const carrySettings = async (): Promise<string> => {
  try {
    await copyFile(SETTINGS, `${BUILT}/${SETTINGS}`);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return `No ${SETTINGS} here: a preview runs on the settings in wrangler.jsonc.`;
    }

    throw error;
  }

  return `Copied ${SETTINGS} to ${BUILT}, for a Worker run from there to read.`;
};

process.stdout.write(
  `${await exportWorld()}\n${await guardPages()}\n${await carrySettings()}\n`
);
