# Contributing to Bigfish

Thank you for your interest in contributing! Bug reports, fixes and improvements to the docs are all welcome. For anything bigger, like a new place on the island, a new thing Bigfish can do or a change to how the mind takes its turns, please [open an issue](https://github.com/haydenbleasel/pikku/issues/new/choose) first so we can agree on the approach before you write the code.

## Scope

Bigfish is one capybara on one small island, and some things are left out on purpose. Pull requests that add them won't be merged:

- Crypto, tokens, or anything to buy, sell or trade
- Visitor accounts or sign-in. A visitor is a random ID in a signed cookie, and leaving a gift is the one thing a visitor can do that changes anything.
- Bigfish publishing to GitHub, or anywhere else off the island
- Lines written for Bigfish to say. Everything Bigfish says comes from the mind, and a turn with nothing to say is silent.
- Another host or another brain. Everything runs on Cloudflare, as one Worker and one Durable Object, and the mind runs on OpenAI's Agents API.
- Names, characters, art, places or text taken from other works. Bigfish is its own character and its own world.

## Source Code

Bigfish's source code is hosted on GitHub at [haydenbleasel/pikku](https://github.com/haydenbleasel/pikku). The [docs](../docs) explain how each part works, and it is worth reading the page for the part you mean to change before you start.

- `src/world/` - The simulation: places, needs, weather and the clock. Plain TypeScript with no dependencies, shared by the Worker and the viewer.
- `src/server/` - The Worker and the Durable Object, which keeps the world, runs the heartbeat and gives the mind its turns
  - `mind/` - The mind itself
  - `memory/` - The rules for what is remembered
  - `jobs/` - The work done beside the mind: going over the day, judging gifts, making things and reading the web
- `src/client/` - The viewer
  - `scene/` - The island in three dimensions
  - `sound/` - What is heard
  - `hud/` and `panels/` - What is laid over the island, and what opens beside it
- `pages/` - The viewer's addresses, as pages of the site
- `docs/` - The docs, in Markdown
- `openapi.yaml` - The world's API, described by hand, which the site builds its reference from
- `blume.config.ts` - The site's settings. The site is built with [Blume](https://useblume.dev).
- `test/` - Tests for each of these, in matching folders. They run with `bun test`, but for those in `test/agent/`, which run inside workerd, the Workers runtime, under Vitest.

## Getting Started

1. Fork the repository on GitHub
2. Clone your fork: `git clone https://github.com/YOUR_USERNAME/bigfish-zh.git`
3. Install dependencies: `bun install`. You need [Bun](https://bun.sh) and Node.js 22.23.4 or newer.
4. Run it: `bun run dev`. The site is at `http://localhost:4321`, and the Worker runs beside it.
5. Create a new branch for your feature or bug fix: `git checkout -b feature/your-feature-name`
6. Make your changes
7. Run the checks: `bun run fix`, `bun run check`, `bun run types`, `bun run test`
8. Commit your changes with clear, descriptive commit messages
9. Push to your fork
10. Submit a Pull Request

The husky pre-commit hook runs `check`, `test` and `types`, and stops the commit if any of them fail.

### Running Without a Key

Bigfish runs with no keys or accounts. A scripted stand-in takes the mind's place: it moves Bigfish about the island and says nothing. That is enough to work on the world, the viewer and the loop. Gifts, making things and reading the web need an OpenAI key, because each is checked or done by a model.

Settings for your own machine go in a `.dev.vars` file, which git ignores:

```sh
# A whole day in an hour
CLOCK_SCALE=24
# Think with a model. This costs money, though not much.
OPENAI_API_KEY=sk-...
```

The docs cover the rest: [development](../docs/running/development.mdx), [what a mind costs](../docs/running/costs.mdx), [gifts](../docs/running/gifts.mdx) and [the admin page](../docs/running/admin.mdx).

### Looking at the Island

In development, `/studio` shows the island with Bigfish doing any one thing, at any hour and in any weather. Use it to look at a change to the scene by day and by night without waiting for Bigfish to get there.

## Checks

| Command | What it does |
| --- | --- |
| `bun run fix` | Formats and fixes lint issues with [Ultracite](https://www.ultracite.ai) |
| `bun run check` | Lints and checks formatting |
| `bun run types` | Regenerates the Worker's types and typechecks |
| `bun run test` | Runs the tests |
| `bun run build` | Builds the site into `dist/` |
| `bun run preview` | Builds the site and serves it from the Worker, as a deployed Bigfish does |

## Making Changes

- **The world:** keep `src/world/` deterministic and free of dependencies. The Worker and every viewer work the world out separately and have to agree, so time comes in as an argument and chance comes from the world's seed. It never calls `Date.now()` or `Math.random()`.
- **The mind:** nothing Bigfish says is written in advance. If Bigfish should know something, tell the mind and let it choose its own words.
- **Tests cost nothing:** anything that talks to the Agents API is tested against a pretend one (`test/fake-agents-api.ts`). Don't add a test that calls OpenAI.
- **What visitors send:** nothing a visitor writes reaches Bigfish's mind unchecked, and no picture reaches it at all. A change to gifts has to keep that true, and so does anything new that lets words in from outside.
- **The island:** it is low-poly, with broad flat facets and matte colours. Build from the kit in `src/client/scene/kit.ts` and take colours from `palette.ts`.
- **The interface:** it is cut paper and a notebook. Build from what is in `src/client/styles.css` and `src/client/hud/` before adding anything new.
- **The docs:** they are Markdown in `docs/`, written plainly and for someone who has not seen the code. They say how each part behaves, so if you change the behaviour, update the page that describes it in the same pull request. Check your links with `bunx blume validate`.
- **Secrets:** keys live in `.dev.vars` and in Worker secrets, never in the code or in a commit.

## Changesets

Versions and the changelog are managed with [Changesets](https://github.com/changesets/changesets). Bigfish is not published to npm: a version marks what is running on the island, and the changelog says what changed for someone watching Bigfish or running one of their own.

When a change should be in the changelog, add a changeset to it:

1. Run `bun changeset`
2. Choose `patch`, whatever the change. Every release so far has been a patch, something new included, and a `minor` or a `major` is the maintainer's to call
3. Describe the change in a sentence or two, for a reader who has not seen the code. Where someone running their own Bigfish has to do something, such as set a new secret, say what in a paragraph of its own
4. Commit the file it writes in `.changeset/` with your change

**Add a changeset for:**

- A fix
- Something new that Bigfish, the island or the viewer does
- A change in what running a Bigfish costs or needs
- A change to anything the docs' reference describes

**Leave it out for:**

- Refactoring that changes no behaviour
- Tests and tooling
- Docs that only say the same thing better

Changesets wait on `main` until a release. A pull request named **Version Packages** gathers them: it bumps the version and writes the changelog. When a maintainer merges it, the version is tagged and deployed. See [Releases](../docs/running/deploying.mdx#releases).

## Pull Request Guidelines

- Ensure your PR addresses a specific issue or adds value to the project
- Include a clear description of the changes and rationale
- Keep changes focused and atomic
- Follow existing code style and conventions
- Include tests for any change in behaviour. `bun run test` fails if a line or a function is not run by a test. The few files left out of that are named in `test/measure/measured.test.ts`, each with why
- Add screenshots when the island or the interface looks different
- Update the docs as needed
- Add a changeset if someone watching Bigfish or running their own would notice the change
- Ensure all checks pass: `bun run check`, `bun run types` and `bun run test`. The Validate workflow runs them on your pull request, and builds the site too, each as a job of its own. It needs no secrets, so it runs for a fork as it does for the repo
- Write clear commit messages

## Code Style

- Run `bun run fix` before committing to auto-format your code with Ultracite
- Write clear, self-documenting code
- Use meaningful variable and function names
- Follow TypeScript best practices (the linter will guide you)

## Reporting Issues

Use the GitHub [issue tracker](https://github.com/haydenbleasel/pikku/issues) to report bugs and suggest features:

- Check if the issue already exists before creating a new one
- Provide a clear description with examples
- Include steps to reproduce if applicable
- Leave out API keys and your admin secret

Report security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Code of Conduct

Please note that this project follows a [Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

Thank you for contributing!
