import type { GiftKind } from "../world/gifts.ts";
import {
  PICTURE_MAX_BYTES,
  PICTURE_TYPE,
  TOKEN_FIELD,
} from "../world/gifts.ts";
import type {
  GiftAnswer,
  GiftRefusal,
  GiftsPage,
  OwnGiftsPage,
} from "../world/pages.ts";
import { networkFrom } from "./limits.ts";
import type { TurnstileKeys } from "./turnstile.ts";
import { checkTurnstile } from "./turnstile.ts";
import { visitorCookie } from "./visitors.ts";

/**
 * The requests a visitor's browser makes about gifts: what Bigfish has kept,
 * the visitor's own gifts, a kept picture, and leaving something new. This
 * is the door, and it checks that whoever knocks is a person. Everything
 * else about a gift is for the world itself to decide.
 */

/** The parts of Bigfish's world these requests use. */
export interface GiftWorld {
  leaveGift: (offer: {
    cookie: string | null;
    from: string | null;
    name: string;
    kind: GiftKind;
    note: string | null;
    picture: Uint8Array | null;
  }) => Promise<{ answer: GiftAnswer; sealed: string | null }>;
  readGifts: () => Promise<Omit<GiftsPage, "siteKey"> | null>;
  readOwnGifts: (
    cookie: string | null,
    from: string | null
  ) => Promise<OwnGiftsPage>;
  giftPicture: (id: string) => Promise<string | null>;
}

/** Where kept pictures are, as far as these requests need to know. */
export interface PictureStore {
  get: (
    key: string
  ) => Promise<{ body: ReadableStream; httpEtag: string } | null>;
}

export interface GiftDoor {
  world: GiftWorld;
  pictures: PictureStore;
  /** The keys of the check that a visitor is a person. Null if there is none. */
  keys: TurnstileKeys | null;
  /** How to ask Cloudflare. It is here so that the tests need not. */
  send?: typeof fetch;
}

/** A form may be a little bigger than the picture in it. */
const BODY_MAX_BYTES = PICTURE_MAX_BYTES + 16_384;

const HOUR_SECONDS = 3600;

const STATUS: Record<GiftRefusal, number> = {
  closed: 503,
  empty: 400,
  full: 429,
  limit: 429,
  person: 403,
  picture: 400,
  unfit: 422,
};

/** Something about one visitor, which nothing in between may keep a copy of. */
const personal = <Answer>(data: Answer, init: ResponseInit = {}): Response => {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");

  return Response.json(data, { ...init, headers });
};

const refused = (why: GiftRefusal): Response =>
  personal({ ok: false, why } satisfies GiftAnswer, { status: STATUS[why] });

/** What Bigfish has kept, and what a browser needs to leave something. */
export const showGifts = async (door: GiftDoor): Promise<Response> => {
  const page = await door.world.readGifts();

  if (page === null) {
    return new Response("Not found", { status: 404 });
  }

  const open = page.open && door.keys !== null;

  const whole: GiftsPage = {
    ...page,
    open,
    siteKey: open ? (door.keys?.site ?? null) : null,
  };

  return Response.json(whole, {
    headers: { "Cache-Control": "public, max-age=5" },
  });
};

/**
 * The gifts of the visitor who is asking, by their cookie, and how many more
 * they may leave, which goes by where they are asking from as well.
 */
export const showOwnGifts = async (
  request: Request,
  door: GiftDoor
): Promise<Response> =>
  personal(
    await door.world.readOwnGifts(
      request.headers.get("Cookie"),
      networkFrom(request)
    )
  );

const PICTURE_PATH = /^\/api\/gifts\/(?<id>[\da-f-]{36})\.jpg$/u;

/** The gift a path asks for the picture of, if it is such a path. */
export const pictureIdOf = (path: string): string | null =>
  PICTURE_PATH.exec(path)?.groups?.id ?? null;

/**
 * A picture from the bucket, by its key. It is served as a picture of the
 * one kind it is known to be, and as nothing else.
 */
export const servePicture = async (
  pictures: PictureStore,
  key: string | null,
  type: string
): Promise<Response> => {
  const kept = key === null ? null : await pictures.get(key);

  if (kept === null) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(kept.body, {
    headers: {
      "Cache-Control": `public, max-age=${HOUR_SECONDS}`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Type": type,
      ETag: kept.httpEtag,
      "X-Content-Type-Options": "nosniff",
    },
  });
};

/** A picture Bigfish kept. */
export const showPicture = async (
  id: string,
  door: GiftDoor
): Promise<Response> =>
  await servePicture(
    door.pictures,
    await door.world.giftPicture(id),
    PICTURE_TYPE
  );

/** A field of a form holds words or a file. */
const isWords = (value: File | string | null): value is string =>
  typeof value === "string";

const textOf = (form: FormData, field: string): string => {
  const value = form.get(field);

  return isWords(value) ? value : "";
};

/** The picture in a form, or null if there is none or it is too big. */
const pictureOf = async (form: FormData): Promise<Uint8Array | null> => {
  const file = form.get("picture");

  if (file === null || isWords(file)) {
    return null;
  }

  return file.size > PICTURE_MAX_BYTES
    ? null
    : new Uint8Array(await file.arrayBuffer());
};

const readForm = async (request: Request): Promise<FormData | null> => {
  try {
    return await request.formData();
  } catch {
    return null;
  }
};

/**
 * Takes what a visitor wants to leave. It has to come from this site's own
 * page, be of a sensible size, and carry proof of a person. Only then is it
 * handed to the world.
 */
export const leaveGift = async (
  request: Request,
  door: GiftDoor
): Promise<Response> => {
  const url = new URL(request.url);

  if (door.keys === null) {
    return refused("closed");
  }

  if (request.headers.get("Origin") !== url.origin) {
    return refused("person");
  }

  const size = Number(request.headers.get("Content-Length") ?? Number.NaN);

  if (!(size <= BODY_MAX_BYTES)) {
    return refused("picture");
  }

  const form = await readForm(request);
  const kind = form === null ? "" : textOf(form, "kind");

  if (form === null || (kind !== "note" && kind !== "picture")) {
    return refused("empty");
  }

  const person = await checkTurnstile({
    host: url.hostname,
    ip: request.headers.get("CF-Connecting-IP"),
    secret: door.keys.secret,
    send: door.send,
    token: textOf(form, TOKEN_FIELD),
  });

  if (!person.ok) {
    return refused("person");
  }

  const picture = kind === "picture" ? await pictureOf(form) : null;

  if (kind === "picture" && picture === null) {
    return refused("picture");
  }

  const { answer, sealed } = await door.world.leaveGift({
    cookie: request.headers.get("Cookie"),
    from: networkFrom(request),
    kind,
    name: textOf(form, "name"),
    note: kind === "note" ? textOf(form, "note") : null,
    picture,
  });

  return personal(answer, {
    headers:
      sealed === null
        ? {}
        : { "Set-Cookie": visitorCookie(sealed, url.protocol === "https:") },
    status: answer.ok ? 200 : STATUS[answer.why],
  });
};
