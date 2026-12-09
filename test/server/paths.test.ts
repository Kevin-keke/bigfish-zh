import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { isWorlds } from "../../src/server/paths.ts";

/** The paths among these that the world would answer. */
const worlds = (paths: readonly string[]): string[] =>
  paths.filter((path) => isWorlds(path));

/**
 * The API as it is described for the site's reference, at `/api`, a line at
 * a time. A tag and an address are each on a line of their own, set in by
 * two spaces, and that is all that is read of it here.
 */
const spec = readFileSync("openapi.yaml", "utf-8").split(/\r?\n/u);

const TAG = /^ {2}- name: (?<name>.+)$/u;
const ADDRESS = /^ {2}(?<path>\/api\/\S*):$/u;

/**
 * The folder the reference keeps each tag's pages in, under `/api/`: the
 * tag's name in small letters, with a hyphen between its words.
 */
const folders = spec.flatMap((line) => {
  const name = TAG.exec(line)?.groups?.name;

  return name === undefined
    ? []
    : [`/api/${name.toLowerCase().replaceAll(" ", "-")}`];
});

/** The addresses the reference describes, each with an ID where one goes. */
const described = spec.flatMap((line) => {
  const path = ADDRESS.exec(line)?.groups?.path;

  return path === undefined ? [] : [path.replace("{id}", "7")];
});

describe("whose a request is", () => {
  it("gives the world the live connection and its own pages", () => {
    const paths = [
      "/agents/creature-agent/pikku",
      "/api/diary",
      "/api/brain",
      "/api/memories",
      "/api/gallery",
      "/api/gallery/3.png",
      "/api/gifts",
      "/api/gifts/mine",
      "/api/admin",
      "/api/admin/pause",
    ];

    expect(worlds(paths)).toStrictEqual(paths);
  });

  it("leaves the docs' assistant, JSON and search to the site", () => {
    expect(
      worlds([
        "/api/ask",
        "/api/docs/search",
        "/api/docs/pages.json",
        "/api/docs/pages/docs/mind/loop.json",
      ])
    ).toStrictEqual([]);
  });

  it("leaves every page and file to the site", () => {
    expect(
      worlds([
        "/",
        "/diary",
        "/docs",
        "/docs/mind/loop",
        "/og.png",
        "/favicon.svg",
        "/agents",
        "/api",
      ])
    ).toStrictEqual([]);
  });

  it("leaves the pages of the API's reference to the site, a folder to each tag", () => {
    const pages = folders.flatMap((folder) => [
      `${folder}/a-request`,
      `${folder}/a-request.md`,
    ]);

    expect(folders).toHaveLength(3);
    expect(worlds(["/api", "/api.md", "/openapi.json"])).toStrictEqual([]);
    expect(worlds(pages)).toStrictEqual([]);
  });

  it("gives the world every request the reference describes", () => {
    expect(described.length).toBeGreaterThan(10);
    expect(worlds(described)).toStrictEqual(described);
  });

  it("gives the world anything else under /api/, to be refused there", () => {
    const paths = ["/api/asking", "/api/ask/more", "/api/docs", "/api/"];
    expect(worlds(paths)).toStrictEqual(paths);
  });
});
