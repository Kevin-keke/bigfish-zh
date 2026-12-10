import { describe, expect, it } from "bun:test";

import { madeIdOf, showMade } from "../../src/server/gallery-routes.ts";
import type { PictureStore } from "../../src/server/gift-routes.ts";

const pictures: PictureStore = {
  get: (key) =>
    Promise.resolve(
      key === "made/3.png"
        ? {
            body: new Blob(["picture"]).stream(),
            httpEtag: '"e"',
          }
        : null
    ),
};

const world = {
  madePicture: (id: number) => Promise.resolve(id === 3 ? "made/3.png" : null),
};

describe("the picture of something Bigfish made", () => {
  it("is asked for by the thing's number", () => {
    expect(madeIdOf("/api/gallery/3.png")).toBe(3);
    expect(madeIdOf("/api/gallery/120.png")).toBe(120);
    expect(madeIdOf("/api/gallery/0.png")).toBeNull();
    expect(madeIdOf("/api/gallery/3.jpg")).toBeNull();
    expect(madeIdOf("/api/gallery/../3.png")).toBeNull();
  });

  it("is served as a picture and as nothing else", async () => {
    const shown = await showMade(3, world, pictures);

    expect(shown.status).toBe(200);
    expect(shown.headers.get("Content-Type")).toBe("image/png");
    expect(shown.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(shown.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; sandbox"
    );
    await expect(shown.text()).resolves.toBe("picture");
  });

  it("is not there for a thing that is not finished and told of", async () => {
    const shown = await showMade(4, world, pictures);

    expect(shown.status).toBe(404);
  });
});
