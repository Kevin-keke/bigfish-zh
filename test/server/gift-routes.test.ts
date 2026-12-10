import { describe, expect, it } from "bun:test";

import type { GiftDoor, GiftWorld } from "../../src/server/gift-routes.ts";
import {
  leaveGift,
  pictureIdOf,
  showGifts,
  showOwnGifts,
  showPicture,
} from "../../src/server/gift-routes.ts";
import { TEST_KEYS } from "../../src/server/turnstile.ts";
import { PICTURE_MAX_BYTES, TOKEN_FIELD } from "../../src/world/gifts.ts";
import type { GiftAnswer } from "../../src/world/pages.ts";
import { tinyJpeg } from "./fixtures/tiny-jpeg.ts";

const SITE = "https://pikku.world";

const KEYS = {
  secret: "0x4AAAAAAA-not-a-real-secret",
  site: "0x4AAAAAAA-site",
};

const ID = "0b5c1f0e-6a59-4d6c-9f0a-3b1d2c4e5f60";

type Offer = Parameters<GiftWorld["leaveGift"]>[0];

/** Stands in for Cloudflare, which says yes or no to every token. */
const cloudflare =
  (success: boolean): typeof fetch =>
  () =>
    Promise.resolve(Response.json({ success }));

const setUp = (overrides: Partial<GiftDoor> = {}) => {
  const offers: Offer[] = [];
  const asked: { cookie: string | null; from: string | null }[] = [];

  const world: GiftWorld = {
    giftPicture: (id) => Promise.resolve(id === ID ? `gifts/${id}.jpg` : null),
    leaveGift: (offer) => {
      offers.push(offer);

      return Promise.resolve({
        answer: {
          gift: {
            fate: null,
            id: ID,
            kind: offer.kind,
            leftAt: 1,
            place: "cove",
          },
          ok: true,
        },
        sealed: offer.cookie === null ? "new.sealed" : null,
      });
    },
    readGifts: () => Promise.resolve({ kept: [], open: true, waiting: 2 }),
    readOwnGifts: (cookie, from) => {
      asked.push({ cookie, from });

      return Promise.resolve({ gifts: [], left: 3 });
    },
  };

  const door: GiftDoor = {
    keys: KEYS,
    pictures: {
      get: (key) =>
        Promise.resolve(
          key === `gifts/${ID}.jpg`
            ? { body: new Blob([tinyJpeg()]).stream(), httpEtag: '"abc"' }
            : null
        ),
    },
    send: cloudflare(true),
    world,
    ...overrides,
  };

  return { asked, door, offers };
};

const form = (fields: Record<string, string | Blob>): FormData => {
  const data = new FormData();

  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }

  return data;
};

const note = (): FormData =>
  form({ kind: "note", name: "Sam", note: "Hello!", [TOKEN_FIELD]: "a-token" });

/** A request to leave something, as a browser on the site would send it. */
const post = (
  body: FormData,
  headers: Record<string, string> = {}
): Request => {
  const sized = new Request(`${SITE}/api/gifts`, { body, method: "POST" });

  return new Request(sized, {
    headers: {
      "Content-Length": "500",
      "Content-Type": sized.headers.get("Content-Type") ?? "",
      Origin: SITE,
      ...headers,
    },
  });
};

const whyOf = async (response: Response): Promise<string> => {
  // SAFETY: the door under test gives every answer about a gift as a
  // `GiftAnswer`, whether it took the gift or not.
  const answer = (await response.json()) as GiftAnswer;

  return answer.ok ? "ok" : answer.why;
};

describe("leaving something for Bigfish", () => {
  it("hands a note to the world, and gives a new visitor their cookie", async () => {
    const { door, offers } = setUp();
    const response = await leaveGift(post(note()), door);

    expect(response.status).toBe(200);
    expect(offers).toStrictEqual([
      {
        cookie: null,
        from: null,
        kind: "note",
        name: "Sam",
        note: "Hello!",
        picture: null,
      },
    ]);
    expect(response.headers.get("Set-Cookie")).toContain(
      "pikku_visitor=new.sealed"
    );
    expect(response.headers.get("Set-Cookie")).toContain("Secure");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("hands over a picture, and says who the visitor already is", async () => {
    const { door, offers } = setUp();

    const body = form({
      kind: "picture",
      name: "Sam",
      note: "This is not for a picture.",
      picture: new Blob([tinyJpeg()], { type: "image/jpeg" }),
      [TOKEN_FIELD]: "a-token",
    });

    const response = await leaveGift(
      post(body, { Cookie: "pikku_visitor=old.sealed" }),
      door
    );

    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(offers[0]?.cookie).toBe("pikku_visitor=old.sealed");
    expect(offers[0]?.note).toBeNull();
    expect(offers[0]?.picture).toStrictEqual(tinyJpeg());
  });

  it("says which network it came from, where Cloudflare says", async () => {
    const { door, offers } = setUp();

    await leaveGift(
      post(note(), { "CF-Connecting-IP": "2001:DB8:0012:0034::8" }),
      door
    );
    await leaveGift(post(note(), { "CF-Connecting-IP": "203.0.113.7" }), door);

    expect(offers.map((offer) => offer.from)).toStrictEqual([
      "2001:db8:12:34",
      "203.0.113.7",
    ]);
  });

  it("turns away anyone Cloudflare does not take for a person", async () => {
    const { door, offers } = setUp({ send: cloudflare(false) });
    const response = await leaveGift(post(note()), door);

    expect(response.status).toBe(403);
    await expect(whyOf(response)).resolves.toBe("person");
    expect(offers).toHaveLength(0);
  });

  it("turns away a request from any other site's page", async () => {
    const { door, offers } = setUp();

    const elsewhere = await leaveGift(
      post(note(), { Origin: "https://evil.example" }),
      door
    );

    const unsaid = new Request(post(note()));
    unsaid.headers.delete("Origin");

    await expect(whyOf(elsewhere)).resolves.toBe("person");
    await expect(whyOf(await leaveGift(unsaid, door))).resolves.toBe("person");
    expect(offers).toHaveLength(0);
  });

  it("turns away a form that is too big, or does not say how big it is", async () => {
    const { door, offers } = setUp();

    const big = post(note(), {
      "Content-Length": String(PICTURE_MAX_BYTES + 20_000),
    });

    const unsized = new Request(post(note()));
    unsized.headers.delete("Content-Length");

    await expect(whyOf(await leaveGift(big, door))).resolves.toBe("picture");
    await expect(whyOf(await leaveGift(unsized, door))).resolves.toBe(
      "picture"
    );
    expect(offers).toHaveLength(0);
  });

  it("turns away a form with no kind, or a picture with no picture", async () => {
    const { door, offers } = setUp();
    const kindless = form({ note: "Hello!", [TOKEN_FIELD]: "a-token" });
    const empty = form({ kind: "picture", [TOKEN_FIELD]: "a-token" });

    await expect(whyOf(await leaveGift(post(kindless), door))).resolves.toBe(
      "empty"
    );
    await expect(whyOf(await leaveGift(post(empty), door))).resolves.toBe(
      "picture"
    );
    expect(offers).toHaveLength(0);
  });

  it("turns away a picture that is bigger than the form said it was", async () => {
    const { door, offers } = setUp();

    const heavy = form({
      kind: "picture",
      name: "Sam",
      picture: new Blob([new Uint8Array(PICTURE_MAX_BYTES + 1)], {
        type: "image/jpeg",
      }),
      [TOKEN_FIELD]: "a-token",
    });

    const response = await leaveGift(post(heavy), door);

    expect(response.status).toBe(400);
    await expect(whyOf(response)).resolves.toBe("picture");
    expect(offers).toHaveLength(0);
  });

  it("turns away what is not a form at all", async () => {
    const { door, offers } = setUp();

    const scrawl = new Request(`${SITE}/api/gifts`, {
      body: "kind=note",
      headers: {
        "Content-Length": "9",
        "Content-Type": "text/plain",
        Origin: SITE,
      },
      method: "POST",
    });

    const response = await leaveGift(scrawl, door);

    expect(response.status).toBe(400);
    await expect(whyOf(response)).resolves.toBe("empty");
    expect(offers).toHaveLength(0);
  });

  it("is closed when there is nothing to check visitors with", async () => {
    const { door, offers } = setUp({ keys: null });
    const response = await leaveGift(post(note()), door);

    expect(response.status).toBe(503);
    await expect(whyOf(response)).resolves.toBe("closed");
    expect(offers).toHaveLength(0);
  });

  it("passes on the world's own reason for saying no", async () => {
    const { door } = setUp();
    door.world.leaveGift = () =>
      Promise.resolve({ answer: { ok: false, why: "limit" }, sealed: null });
    const response = await leaveGift(post(note()), door);

    expect(response.status).toBe(429);
    await expect(whyOf(response)).resolves.toBe("limit");
  });
});

describe("the page of what Bigfish has kept", () => {
  it("says whether anything can be left, and gives the public key if so", async () => {
    const open = await showGifts(setUp().door);
    const shut = await showGifts(setUp({ keys: null }).door);

    await expect(open.json()).resolves.toMatchObject({
      open: true,
      siteKey: KEYS.site,
      waiting: 2,
    });
    await expect(shut.json()).resolves.toMatchObject({
      open: false,
      siteKey: null,
    });
    expect(JSON.stringify(TEST_KEYS)).not.toContain(KEYS.secret);
  });

  it("is not there before the world has begun", async () => {
    const { door } = setUp();
    door.world.readGifts = () => Promise.resolve(null);
    const response = await showGifts(door);

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe("Not found");
  });

  it("shows a visitor their own gifts, and lets nothing keep a copy", async () => {
    const { asked, door } = setUp();

    const request = new Request(`${SITE}/api/gifts/mine`, {
      headers: { Cookie: "pikku_visitor=old.sealed" },
    });

    const response = await showOwnGifts(request, door);

    expect(asked).toStrictEqual([
      { cookie: "pikku_visitor=old.sealed", from: null },
    ]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toStrictEqual({
      gifts: [],
      left: 3,
    });
  });

  it("says where a visitor is asking from, as how many more they may leave goes by it", async () => {
    const { asked, door } = setUp();

    const request = new Request(`${SITE}/api/gifts/mine`, {
      headers: { "CF-Connecting-IP": "203.0.113.7" },
    });

    await showOwnGifts(request, door);

    expect(asked).toStrictEqual([{ cookie: null, from: "203.0.113.7" }]);
  });
});

describe("a picture Bigfish kept", () => {
  it("is found by its gift's ID, and by nothing else", () => {
    expect(pictureIdOf(`/api/gifts/${ID}.jpg`)).toBe(ID);
    expect(pictureIdOf("/api/gifts/mine")).toBeNull();
    expect(pictureIdOf(`/api/gifts/../${ID}.jpg`)).toBeNull();
    expect(pictureIdOf(`/api/gifts/${ID}.jpg/more`)).toBeNull();
  });

  it("is served as a picture, and as nothing that could run", async () => {
    const response = await showPicture(ID, setUp().door);
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(bytes).toStrictEqual(tinyJpeg());
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "sandbox"
    );
  });

  it("is not there for a gift Bigfish did not keep", async () => {
    const other = "11111111-2222-4333-8444-555555555555";
    const response = await showPicture(other, setUp().door);

    expect(response.status).toBe(404);
  });
});
