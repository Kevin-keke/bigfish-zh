import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

import { defineConfig } from "blume";
import { openai } from "blume/ai";
import { cloudflare } from "blume/deploy";
import { cloudflare as cloudflareRateLimit } from "blume/ratelimit";
import { openapi } from "blume/reference";
import { filesystem, githubReleases } from "blume/sources";

/**
 * While the site is being worked on, the world runs beside it under
 * Wrangler, on this port. Blume's own server runs this project's Worker as
 * well, for the docs' assistant and search, and that Worker passes on to
 * the world what is the world's to answer (src/server/site.ts), so that
 * there is one world and not two. Set `WORLD_PORT` to move it.
 */
const WORLD_PORT = process.env.WORLD_PORT ?? "8787";
const WORLD = `http://localhost:${WORLD_PORT}`;

/**
 * Whether the Worker has been started. It is kept on the process, and not in
 * this file, because Blume reads this file again each time it starts its
 * server over, and the Worker is to be started once.
 */
// SAFETY: anything may be kept on `globalThis`. This one field is ours, and
// only this file reads it or sets it.
const running = globalThis as { pikkuWorld?: boolean };

const startWorld = (): void => {
  if (running.pikkuWorld) {
    return;
  }

  running.pikkuWorld = true;
  // Wrangler will not start without the folder the built site goes in, and
  // on a fresh clone nothing has been built yet.
  mkdirSync("dist/client", { recursive: true });

  const world = spawn(
    "wrangler",
    [
      "dev",
      // The world alone, from its source. Naming the config keeps Wrangler
      // from running the last build in its place, and naming the entry
      // leaves out the site's server code, which Blume's own server runs.
      "--config",
      "wrangler.jsonc",
      "src/server/index.ts",
      "--port",
      WORLD_PORT,
      // The world is on this machine, and should know it. Left to itself,
      // Wrangler tells the Worker it is at the address it is deployed to,
      // where the keys that let anyone leave a gift here are refused.
      "--infer-origin-from-routes=false",
      "--show-interactive-dev-session=false",
    ],
    {
      // The world's settings for this machine come from `.dev.vars` and
      // nowhere else. Where there is no such file, Wrangler would look in
      // `.env` and in the shell this was started from, and a key for OpenAI
      // found there would give Bigfish a real mind, and a bill, that nobody
      // asked for.
      env: { ...process.env, CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" },
      stdio: ["ignore", "inherit", "inherit"],
    }
  );

  world.once("error", (error) => {
    process.stderr.write(`The Worker could not be started: ${error.message}\n`);
  });
  world.once("exit", (code) => {
    if (code !== null && code !== 0) {
      process.stderr.write(
        `The Worker stopped (exit code ${code}), so the island has nothing to show. Is port ${WORLD_PORT} taken?\n`
      );
    }
  });
  process.once("exit", () => {
    world.kill();
  });
};

const OWNER = "Kevin-keke";
const REPOSITORY = "bigfish-zh";
const REPO = `https://github.com/${OWNER}/${REPOSITORY}`;

export default defineConfig({
  agents: {
    // Guidance at the top of llms.txt: what this is, and where an agent
    // should start.
    llmsTxt: {
      details: [
        "Bigfish is an autonomous capybara: an always-on AI creature living on a small simulated island. These docs explain how the island, the mind and the viewer work, and how to run a Bigfish of your own on Cloudflare with OpenAI's Agents API.",
        "",
        `To run one locally, clone ${REPO}, then \`bun install\` and \`bun run dev\`. With no keys set a scripted stand-in takes the mind's place, so it costs nothing to try. Start with the quickstart, and use the reference pages for the settings and the API.`,
      ].join("\n"),
    },
  },

  // The docs' assistant. It reads OPENAI_API_KEY when it is asked something:
  // the same key as the mind's, from `.dev.vars` or the Worker's secrets.
  ai: {
    assistant: {
      enabled: true,
      // The assistant answers for the docs. Only the mind speaks for Bigfish.
      instructions:
        "You are the assistant for the Bigfish docs. You are not Bigfish. Never speak as Bigfish, and never make up anything Bigfish says, thinks or feels: everything Bigfish says comes from Bigfish's own mind on the island.",
      provider: openai({ model: "gpt-6-luna" }),
      suggestions: [
        { icon: "brain", label: "How does Bigfish decide what to do next?" },
        { icon: "rocket", label: "How do I run a Bigfish of my own?" },
        { icon: "coins", label: "What does a day of Bigfish cost?" },
      ],
      support: `${REPO}/issues`,
    },
  },

  // What heads the changelog's page, and describes it where it is shared.
  changelog: {
    description:
      "Every release of Bigfish, newest first: what changed on the island and in the code that runs it, from the release notes on GitHub.",
  },

  content: {
    sources: [
      // The docs, under docs/, are served at /docs. The island is a page of
      // its own (pages/index.astro) and owns "/".
      filesystem({ prefix: "docs", root: "docs" }),
      // The changelog, at /changelog: each release on GitHub is an entry of
      // it, so the notes a release is published with are written once. While
      // the repository is private a build needs GITHUB_TOKEN to read them,
      // and without one the changelog is empty.
      githubReleases({
        // Every release, and not only the newest hundred.
        limit: 1000,
        owner: OWNER,
        prefix: "changelog",
        repo: REPOSITORY,
      }),
    ],
  },

  // A server build for Cloudflare Workers. Every page is still a plain
  // file, but the docs' assistant and search are answered by code, and a
  // docs page can be asked for as Markdown. Blume builds that code into the
  // Worker named in wrangler.jsonc, beside the world. Workers gives a build
  // no address for the site, so canonical links and the sitemap take it
  // from here.
  deployment: cloudflare({ site: "https://bigfish-zh.pacoshop.workers.dev" }),

  description:
    "Bigfish is a capybara living on a small island and deciding what to do next. Come and watch.",

  // The foot of each docs page. The repository's link comes from `github`,
  // below.
  footer: {
    copyright: `© ${new Date().getFullYear()} Bigfish. MIT licensed.`,
    links: [
      { href: "/", label: "The island" },
      { href: "https://github.com/sponsors/haydenbleasel", label: "Sponsor" },
      { href: `${REPO}/issues`, label: "Report an issue" },
    ],
    socials: { x: "https://x.com/haydenbleasel" },
  },

  // The repository link in the docs' footer, and each page's link to its
  // source.
  github: {
    owner: OWNER,
    repo: REPOSITORY,
  },

  integrations: [
    {
      hooks: {
        // Tells the Worker where the world is, in development only. A
        // build is told nothing, and its Worker answers for the world
        // itself.
        "astro:config:setup": ({ command, updateConfig }) => {
          if (command !== "dev") {
            return;
          }

          updateConfig({
            vite: {
              define: {
                "import.meta.env.PIKKU_WORLD": JSON.stringify(WORLD),
              },
            },
          });
        },
        "astro:server:setup": startWorld,
      },
      name: "pikku-world",
    },
  ],

  // "Last updated" on each docs page, from the file's last commit.
  lastModified: "git",

  logo: { image: "/icon-180.png", text: "Bigfish" },

  // Syntax highlighting: Shiki's Vitesse pair.
  markdown: {
    code: { theme: { dark: "vitesse-dark", light: "vitesse-light" } },
  },

  // The tabs across the top of the docs. The island's own pages have no such
  // header, so "World" is the way back to them. A tab also keeps its
  // section's pages to itself: the docs' sidebar lists neither the API's
  // requests nor the releases.
  navigation: {
    tabs: [
      { label: "World", path: "/" },
      { label: "Docs", path: "/docs" },
      { label: "API", path: "/api" },
      { label: "Changelog", path: "/changelog" },
    ],
  },

  // The assistant spends the key each time it is asked something, and
  // anyone can ask. Cloudflare counts each reader's questions, and stops at
  // ten a minute.
  rateLimit: cloudflareRateLimit({ requests: 10, window: 60 }),

  // The viewer was not written for the React Compiler, and is left as it is.
  react: { compiler: false },

  // The page that described the API by hand gave way to the reference.
  redirects: [{ from: "/docs/reference/api", to: "/api" }],

  // The API's reference, at /api: a page for each request in openapi.yaml.
  // Its pages sit under /api/ beside the world's own addresses, in a folder
  // for each of the spec's tags, and src/server/paths.ts says those folders
  // are the site's.
  //
  // The pages only describe. Left to itself Blume puts a "Try it" panel on
  // each, which sends the request from the page to the address in the spec,
  // and that is the live Bigfish. It is off, so nothing is sent from the
  // reference and nobody is asked to type the admin secret into it.
  reference: [
    openapi({ playground: false, route: "/api", spec: "./openapi.yaml" }),
  ],

  // What the search box offers before anything is typed. Left to itself it
  // offers the first pages of the first sidebar, which with tabs is the
  // API's, on every page. These are the docs' own first pages, as before.
  search: {
    popular: [
      { href: "/docs", label: "Docs" },
      { href: "/docs/quickstart", label: "Quickstart" },
      { href: "/docs/island/a-day", label: "A day on the island" },
      { href: "/docs/island/places", label: "The places" },
      { href: "/docs/island/needs", label: "Needs, mood and energy" },
      { href: "/docs/island/actions", label: "What Bigfish can do" },
    ],
  },

  seo: {
    og: {
      // The docs' share cards, on the almanac's own page: plum ink on pale
      // paper. The viewer's pages are shared with a picture of the island
      // (public/og.png), set in pages/_viewer.astro.
      palette: {
        background: "#fff2cf",
        border: "#d7c79c",
        foreground: "#482434",
        muted: "rgb(72 36 52 / 0.7)",
      },
    },
    // JSON-LD: who is behind the site.
    organization: {
      logo: "/icon-180.png",
      name: "Bigfish",
      sameAs: [REPO, "https://x.com/haydenbleasel"],
    },
    // twitter:site and twitter:creator on every docs page.
    x: { creator: "haydenbleasel", handle: "haydenbleasel" },
  },

  theme: {
    // The almanac's forest green by day and the jade of its gauges by night.
    accent: { dark: "#06a56d", light: "#285e48" },
    // A paler sheet of the almanac's paper by day. Night keeps Blume's own.
    background: { light: "#fff8e6" },
  },

  title: "Bigfish",
});
