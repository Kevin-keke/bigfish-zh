import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { globSync } from "node:fs";
import path from "node:path";

// Two things the viewer loads cannot be loaded here: the island as it is
// drawn, and the line to a running Bigfish. These stand in for both, as they
// do in the viewer's own tests, and have to be in place before it is loaded.
import "../client/agent-stand-in.ts";
import "../client/scene-stand-in.tsx";

/**
 * Bun counts only the files its tests load, so a file that no test loaded
 * would be held to nothing at all. Every file of the code is loaded here,
 * which holds it to the threshold with the rest: a new file with no test of
 * its own fails the run.
 *
 * The files named below are the ones left out, each lot with why. Bun does
 * not measure them.
 */
interface Outside {
  why: string;
  files: readonly string[];
}

const OUTSIDE: readonly Outside[] = [
  {
    files: [
      "src/server/creature-agent.ts",
      "src/server/db/*.ts",
      "src/server/index.ts",
    ],
    why: "The Durable Object, its storage and its Worker. They are tested inside workerd, by test/agent/, and measured there by Vitest: see vitest.config.ts.",
  },
  {
    files: ["src/server/site.ts", "scripts/spike/worker.ts"],
    why: "Workers that only the Workers runtime can load.",
  },
  {
    files: [
      "src/client/scene/island-scene.tsx",
      "src/client/scene/life.ts",
      "src/client/scene/mirror.ts",
      "src/client/scene/picture.ts",
      "src/client/scene/stage.ts",
    ],
    why: "What draws the island with the graphics card, or words on a canvas. They need a real browser.",
  },
  {
    files: ["src/client/sound/engine.ts", "src/client/sound/render.worker.ts"],
    why: "What plays the island's sound. It needs a real browser's audio.",
  },
  {
    files: [
      "scripts/admin.ts",
      "scripts/finish-build.ts",
      "scripts/spike-agents-api.ts",
    ],
    why: "What is run from a terminal. Each begins its work as soon as it is loaded.",
  },
];

const PATTERNS = OUTSIDE.flatMap(({ files }) => files);

const outside = new Set(PATTERNS.flatMap((pattern) => globSync(pattern)));

const CODE = ["src/**/*.ts", "src/**/*.tsx", "scripts/**/*.ts"];

const measured = CODE.flatMap((pattern) => globSync(pattern)).filter(
  (file) => !(outside.has(file) || file.endsWith(".d.ts"))
);

/** What the build's flag for development was before these tests. */
const flag = process.env.DEV;

describe("what the tests are measured against", () => {
  // The viewer settles whether it has a studio when it is first loaded, and
  // only a development build has one. It is loaded here as one of those, so
  // that the studio's tests find it there whichever file runs first.
  beforeAll(() => {
    process.env.DEV = "true";
  });

  afterAll(() => {
    if (flag === undefined) {
      delete process.env.DEV;
    } else {
      process.env.DEV = flag;
    }
  });

  it("is every file of the code but those that cannot be measured here", async () => {
    const loaded = await Promise.all(
      measured.map((file) => import(path.resolve(file)))
    );

    expect(measured.length).toBeGreaterThan(100);
    expect(loaded).toHaveLength(measured.length);
  });

  it("leaves out only files that are there, each lot with a reason", () => {
    const gone = PATTERNS.filter((pattern) => globSync(pattern).length === 0);
    const unexplained = OUTSIDE.filter(({ why }) => why.trim() === "");

    expect(gone).toStrictEqual([]);
    expect(unexplained).toStrictEqual([]);
  });
});
