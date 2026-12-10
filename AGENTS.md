# Bigfish

Bigfish is an autonomous capybara: an always-on AI creature living on a small simulated island. It is one Cloudflare Worker. The Worker serves the site, which is the viewer and the docs, and routes everything else to a single Durable Object, which holds the whole world, runs the heartbeat and gives the mind its turns. The docs in `docs/` explain how each part behaves; read the page for the part you mean to change first.

| Path | What |
| --- | --- |
| `src/world/` | The simulation: places, needs, weather and the clock. Plain TypeScript with no dependencies, shared by the Worker and the viewer |
| `src/server/` | The Worker and the Durable Object (`creature-agent.ts`), built on the `agents` package. `index.ts` is the world's Worker, `site.ts` the deployed one, with the site's server code beside the world, and `paths.ts` says which requests are whose |
| `src/server/mind/` | The mind: one long-lived session on OpenAI's Agents API, and the scripted stand-in that takes its place when there is no key |
| `src/server/memory/` | The rules for what is remembered |
| `src/server/jobs/` | The work done beside the mind: going over the day, judging gifts, making things and reading the web |
| `src/client/` | The viewer: React and Tailwind, drawn in the browser |
| `src/client/scene/` | The island in three dimensions, drawn with `three` |
| `src/client/hud/`, `src/client/panels/` | What is laid over the island, and the pages that open beside it |
| `pages/` | The viewer's addresses, as custom pages of the [Blume](https://useblume.dev) site. `_viewer.astro` is the page they share |
| `docs/` | The docs, in Markdown, served under `/docs` |
| `openapi.yaml` | The world's API, described by hand. The site builds its reference from it, under `/api` |
| `.github/workflows/` | The checks and the release: `validate.yml` lints, typechecks, tests and builds every pull request and every push to `main`, `release.yml` versions and tags with Changesets, and `deploy.yml` builds the site and deploys the Worker |
| `scripts/` | What is run from a terminal: the last step of the build, the admin commands and the paid test of the Agents API |
| `test/` | Tests for each of these, in matching folders |

Commands (Bun, and Node.js 22.23.4 or newer):

- `bun run dev`: run the site and the Worker together. Blume serves the site on port 4321 and starts the Worker beside it under Wrangler, on port 8787 (`WORLD_PORT` moves it). With no keys set, the stand-in runs in place of the mind and costs nothing. Settings for one machine go in `.dev.vars`, which git ignores
- `bun run build`: build the site into `dist/`: its pages in `dist/client/`, which the Worker serves as static assets, and the Worker in `dist/server/`. `scripts/finish-build.ts` is its last step
- `bun run preview`: build the site and serve it from the Worker, as a deployed Bigfish does
- `bun run types`: regenerate `worker-configuration.d.ts` with `wrangler types`, then typecheck with `tsc --build`. Rerun it after changing `wrangler.jsonc`
- `bun run test`: run the tests. Everything but the Durable Object runs under `bun test --coverage`, which fails unless the tests run every line and every function of each file they load. The viewer's components and hooks are drawn on a page in happy-dom, which `test/client/page.ts` sets up. `test/measure/measured.test.ts` loads every file but those it names, so a new file needs tests of its own. `test/agent/` runs after it, inside workerd, under Vitest through `@cloudflare/vitest-plugin`, and Vitest holds the Durable Object, its storage and its Worker to the same
- `bun run check` / `bun run fix`: lint and format with Ultracite (oxlint + oxfmt). The husky pre-commit hook runs `check`, `test` and `types`
- `bun run admin <command>`: look after a running Bigfish. `status` says how it is doing, `gifts` lists what visitors have left with their IDs, `remove-gift <id>` takes one off the island for good, `pause` and `resume` put Bigfish to bed and let it up, `happen "<sentence>"` makes something happen, `test-alert` sends a test line to where word of trouble goes, and `look-back <hours>` has Bigfish read what was written to it on X in the hours before it was signed in. It asks the Bigfish on this machine, or the deployed one with `--live` (its address and secret are in `.env.live`). All but `status` and `gifts` change a running world or send something out of it, so run those only when asked to, and say which Bigfish was asked. `docs/running/admin.mdx` has the rest
- `bun changeset`: note a change for the changelog, as a file in `.changeset/`. A change that someone watching Bigfish or running their own would notice needs one; every one is a `patch` unless the maintainer asks for more, as `.github/CONTRIBUTING.md` says. `changeset:version` and `changeset:publish` are the release's to run, not yours

What to keep true:

- **The world is deterministic.** The Worker and every viewer work the world out separately and have to agree, so `src/world/` takes the time as an argument and its chance from the world's seed. It never calls `Date.now()` or `Math.random()`, and it imports nothing.
- **Nothing Bigfish says is written in advance.** Everything it says comes from the mind, and a turn with nothing to say is silent. If Bigfish should know something, tell the mind and let it choose its own words.
- **Tests cost nothing.** Anything that talks to the Agents API is tested against the pretend one in `test/fake-agents-api.ts`, and anything that talks to X against the pretend one in `test/fake-x-api.ts`. Never add a test that calls OpenAI or X, and never run the paid test (`bun run spike`) without being asked: it spends real money.
- **Bigfish posts only what its mind wrote, and only as itself.** What Bigfish writes on X is checked before it goes, and what is written to Bigfish there is a stranger's words like any other. Never post to X, or sign Bigfish in or out there, unless asked to.
- **Nothing a visitor writes reaches the mind unchecked**, and no picture reaches it at all. A change to gifts, or anything new that lets words in from outside, has to keep that true.
- **Secrets stay out of the repo.** Keys live in `.dev.vars` and in Worker secrets. Don't print them, and don't commit them.
- **Hosting is Cloudflare**: one Worker and one Durable Object. Don't add another host, and don't deploy without being asked. A release deploys: merging the Version Packages pull request tags a version, and the Deploy workflow then ships it. Don't merge that pull request, run that workflow or push a version tag unless asked to.
- **Bigfish is its own character and world.** Don't bring in names, characters, art, places or text from other works.

Before writing code against a moving API, read its current docs and the installed package's types; don't work from memory. That goes for the Cloudflare Agents SDK (`agents`), for Wrangler's config, and for OpenAI's Agents API, whose shapes in `src/server/mind/` were checked against the `openai` package and the live service (see `docs/reference/agents-api.mdx`).

The island is low-poly: broad flat facets, matte flat colours and one directional sun. Build shapes from the kit in `src/client/scene/kit.ts` and take colours from `palette.ts`. In development, `/studio` shows the island with Bigfish doing any one thing, at any hour and in any weather (`?doing=sleeping&place=hollow&hour=22`); look at a change to the scene there, by day and by night. The interface is cut paper and a notebook: build from `src/client/styles.css` and `src/client/hud/` before adding anything new.

The site is built with Blume, which generates an Astro project in `.blume/` and drives it for `dev` and `build`. Settings go in `blume.config.ts`, the docs' own colours in `theme.css`, docs pages in `docs/`, and the viewer's addresses in `pages/`. The viewer takes none of the docs' chrome: its pages mount `src/client/viewer.tsx` with `client:only`, so nothing in `src/client/` runs on the server. The one thing read from it at build is `SITE`, the site's name, which `pages/_viewer.astro` imports from `src/client/shell.tsx`. Import an image the viewer shows with `?url`, since a bare image import gives an object under Astro and not an address. Blume's own docs ship in `node_modules/blume/docs`; read them for the installed version. `blume build` will not run while `blume dev` is running in the same folder: stop it, or use `blume build --isolated` to check a build.

The build is a server build for Cloudflare (`deployment: cloudflare()`), because the docs' assistant and search are answered by code. Every page is still a plain file. Blume takes the root `wrangler.jsonc`, builds `src/server/site.ts` as the Worker and writes the config that is deployed to `dist/server/wrangler.json`, which `wrangler deploy` and `wrangler dev` find by themselves; name `--config wrangler.jsonc` to run the source instead. In development and in the tests the world runs alone, from `src/server/index.ts`. Blume's dev server runs `site.ts` as well and is sent every request first, so there `site.ts` passes the world's requests on (`src/server/pass-on.ts`) and must never answer them itself: that would begin a second world, with a mind of its own to pay for. The assistant spends the OpenAI key outside the world's daily budget, so keep its rate limit.

The API's reference is built from `openapi.yaml`, with a page for each request, and the changelog from the releases on GitHub. Change `openapi.yaml` with the API. The reference only describes: its "Try it" panel is off (`playground: false`) and stays off, so no page of it sends a running Bigfish a request or asks for the admin secret. Each of its tags becomes a folder of pages under `/api/`, beside the world's own addresses, so `src/server/paths.ts` lists those folders as the site's: a new tag is added there too, and is never named for anything the world answers.

The docs say how each part behaves, and the README is a short way in to them. When you change the behaviour, update the page that describes it in the same commit, and keep its figures in step with the code: the docs quote limits, times and prices that are set in `src/`.

The linter also runs Ultracite's anti-slop preset, which is strict about types. What comes from outside (a model's answer, a visitor's form, another service's reply) is read as `Json` and checked with the guards in `src/server/json.ts`, not asserted to be what it should be. A `typeof` check lives in a guard with a name, nothing takes an `unknown` but a guard or the `cause` of an error, and a table looked up by a name from outside is a `Map`. An assertion that has to stay says why it holds in a `// SAFETY:` comment above it. The preset keeps the word "shape" out of names, so the kit's word for a list of triangles is a form.

# Ultracite Code Standards

This project uses **Ultracite**, a zero-config preset that enforces strict code quality standards through automated formatting and linting.

## Quick Reference

- **Format code**: `bunx ultracite fix`
- **Check for issues**: `bunx ultracite check`
- **Diagnose setup**: `bunx ultracite doctor`

Oxlint + Oxfmt (the underlying engine) provides robust linting and formatting. Most issues are automatically fixable.

---

## Core Principles

Write code that is **accessible, performant, type-safe, and maintainable**. Focus on clarity and explicit intent over brevity.

### Type Safety & Explicitness

- Use explicit types for function parameters and return values when they enhance clarity
- Prefer `unknown` over `any` when the type is genuinely unknown
- Use const assertions (`as const`) for immutable values and literal types
- Leverage TypeScript's type narrowing instead of type assertions
- Use meaningful variable names instead of magic numbers - extract constants with descriptive names

### Modern JavaScript/TypeScript

- Write functions as arrow functions assigned to `const`, and define them above where they're used
- Prefer `for...of` loops over `.forEach()` and indexed `for` loops
- Use optional chaining (`?.`) and nullish coalescing (`??`) for safer property access
- Prefer template literals over string concatenation
- Use destructuring for object and array assignments
- Use `const` by default, `let` only when reassignment is needed, never `var`

### Async & Promises

- Always `await` promises in async functions - don't forget to use the return value
- Use `async/await` syntax instead of promise chains for better readability
- Handle errors appropriately in async code with try-catch blocks
- Don't use async functions as Promise executors

### React & JSX

- Use function components over class components
- Call hooks at the top level only, never conditionally
- When a hook dependency rule fires, first check whether the effect is needed, and whether adding the dependency changes when it runs
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Nest children between opening and closing tags instead of passing as props
- Don't define components inside other components
- In JSX, work out a multi-way condition in a variable or helper above the `return`, not in a chain of ternaries

### Accessibility

- Use semantic HTML first; add ARIA only when no native element fits
- Provide meaningful alt text for images
- Use proper heading hierarchy
- Add labels for form inputs
- Make anything clickable a `<button>` or a link, so it works from the keyboard; don't add key handlers to a `<div>`
- Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles

### Error Handling & Debugging

- Remove `console.log`, `debugger`, and `alert` statements from production code
- Throw `Error` objects with descriptive messages, not strings or other values
- Use `try-catch` blocks meaningfully - don't catch errors just to rethrow them
- Prefer early returns over nested conditionals for error cases

### Code Organization

- Keep functions focused and under reasonable cognitive complexity limits
- Extract complex conditions into well-named boolean variables
- Use early returns to reduce nesting, and put braces around every `if` body, including a one-line guard
- Use a single ternary for a choice between two values. For three or more outcomes, use early returns or a lookup; never nest ternaries
- Group related code together and separate concerns
- Avoid import cycles; move shared code into a module both sides import
- Don't leave TODO or FIXME comments in new code. For an existing one, do the task, delete it if it's done, or leave it; never reword it to get past the linter

### Security

- Add `rel="noopener noreferrer"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input

### Performance

- Avoid spread syntax in accumulators within loops
- Use top-level regex literals instead of creating them in loops, unless the regex has the `g` or `y` flag (a shared one keeps its position between calls)
- Avoid barrel files (index files that only re-export other modules) inside an app; a package's entry point is fine
- Use proper image components (e.g., Next.js `<Image>`) over `<img>` tags

### Framework-Specific Guidance

**Next.js:**

- Use Next.js `<Image>` component for images
- Use `next/head` or App Router metadata API for head elements
- Use Server Components for async data fetching instead of async Client Components

**React 19+:**

- Use ref as a prop instead of `React.forwardRef`

**Solid/Svelte/Vue/Qwik:**

- Use `class` and `for` attributes (not `className` or `htmlFor`)

---

## Testing

- Write assertions inside `it()` or `test()` blocks
- Avoid done callbacks in async tests - use async/await instead
- Don't use `.only` or `.skip` in committed code
- Keep test suites reasonably flat - avoid excessive `describe` nesting

## When Oxlint + Oxfmt Can't Help

Oxlint + Oxfmt will catch most mechanical issues automatically. Focus your attention on:

1. **Business logic correctness** - Oxlint + Oxfmt can't validate your algorithms
2. **Meaningful naming** - Use descriptive names for functions, variables, and types
3. **Architecture decisions** - Component structure, data flow, and API design
4. **Edge cases** - Handle boundary conditions and error states
5. **User experience** - Accessibility, performance, and usability considerations
6. **Documentation** - Add comments for complex logic, but prefer self-documenting code

---

Most formatting and common issues are automatically fixed by Oxlint + Oxfmt. Run `bunx ultracite fix` before committing to ensure compliance.
