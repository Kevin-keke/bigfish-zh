import type {
  AdminGifts,
  AdminPage,
  Configured,
  GiftRemoval,
  HappeningAnswer,
  LookBack,
  TestTold,
  XConnect,
} from "../world/admin.ts";
import { ADMIN_GIFTS_MOST, ADMIN_GIFTS_SHOWN } from "../world/admin.ts";
import { accessFor } from "./admin.ts";
import { isNumber, isText, readRecord } from "./json.ts";
import type { Json, JsonObject } from "./json.ts";
import type { SettingsAsked } from "./settings.ts";

/**
 * The requests an admin makes, from the admin page or from the command
 * line. Every one of them has to carry the admin secret, and none of them
 * is there at all until a secret is set.
 */

/** The part of Bigfish's world these requests use. */
export interface AdminWorld {
  readAdmin: () => Promise<AdminPage | null>;
  pause: () => Promise<AdminPage | null>;
  resume: () => Promise<AdminPage | null>;
  configure: (asked: SettingsAsked) => Promise<Configured>;
  placeEvent: (text: string) => Promise<HappeningAnswer>;
  listGifts: (limit: number) => Promise<AdminGifts>;
  removeGift: (id: string) => Promise<GiftRemoval>;
  testAlert: () => Promise<TestTold>;
  connectX: (origin: string) => Promise<XConnect>;
  disconnectX: () => Promise<AdminPage | null>;
  lookBackOnX: (hours: number) => Promise<LookBack>;
}

const ADMIN_PATH = "/api/admin";

export const isAdminPath = (path: string): boolean =>
  path === ADMIN_PATH || path.startsWith(`${ADMIN_PATH}/`);

/** Nothing here is for anyone else, so nothing here is to be kept. */
const PRIVATE = { "Cache-Control": "no-store" };

const notFound = (): Response =>
  new Response("Not found", { headers: PRIVATE, status: 404 });

const shown = (page: AdminPage | null): Response =>
  page === null ? notFound() : Response.json(page, { headers: PRIVATE });

/**
 * A request's JSON, as fields to be taken one by one. A body may only be
 * read once, so anything that takes more than one field from it has to ask
 * for it here rather than field by field.
 */
const recordOf = async (request: Request): Promise<JsonObject | null> => {
  try {
    return readRecord(await request.text());
  } catch {
    return null;
  }
};

/** One field of a request's JSON, if it has it. */
const read = async (
  request: Request,
  field: string
): Promise<Json | undefined> => {
  const record = await recordOf(request);

  return record?.[field];
};

/** One field of a request's JSON, if it has it and it is text. */
const fieldOf = async (request: Request, field: string): Promise<string> => {
  const value = await read(request, field);

  return isText(value) ? value : "";
};

/**
 * The hours a request's JSON gives, if it gives a number. Anything else is
 * no number at all, which the world turns away as it does a wrong one.
 */
const hoursOf = async (request: Request): Promise<number> => {
  const value = await read(request, "hours");

  return isNumber(value) ? value : Number.NaN;
};

/** How many gifts a request asks to be shown: a whole number, within reason. */
const limitOf = (request: Request): number => {
  const asked = Number(new URL(request.url).searchParams.get("limit"));

  return Number.isInteger(asked) && asked > 0
    ? Math.min(asked, ADMIN_GIFTS_MOST)
    : ADMIN_GIFTS_SHOWN;
};

/** Why a gift could not be removed, as a status. */
const REMOVAL_STATUS = { refused: 409, removed: 409, unknown: 404 } as const;

/**
 * Why a test line could not be sent, as a status: there is nowhere set to
 * send it, or the address that is set would not take it.
 */
const UNTOLD_STATUS = { off: 409, unsent: 502 } as const;

/**
 * Why Bigfish will not read back over what was written before a sign-in, as
 * a status: the hours asked for are no good, or Bigfish is not signed in.
 */
const NO_LOOK_BACK_STATUS = { hours: 422, off: 409 } as const;

/**
 * Answers a request under the admin path. The world is only looked for once
 * the secret has been checked, so a stranger's request never reaches it.
 */
export const answerAdmin = async (
  request: Request,
  path: string,
  secret: string | undefined,
  find: () => Promise<AdminWorld>
): Promise<Response> => {
  const access = await accessFor(request.headers.get("Authorization"), secret);

  if (access === "off") {
    return notFound();
  }

  if (access === "denied") {
    return new Response("Unauthorized", {
      headers: { ...PRIVATE, "WWW-Authenticate": "Bearer" },
      status: 401,
    });
  }

  return routeAdmin(await find(), request, path);
};

/** Answers a request under the admin path, for a world it is allowed to reach. */
const routeAdmin = async (
  world: AdminWorld,
  request: Request,
  path: string
): Promise<Response> => {
  switch (`${request.method} ${path}`) {
    case `GET ${ADMIN_PATH}`: {
      return shown(await world.readAdmin());
    }

    case `POST ${ADMIN_PATH}/pause`: {
      return shown(await world.pause());
    }

    case `POST ${ADMIN_PATH}/resume`: {
      return shown(await world.resume());
    }

    case `POST ${ADMIN_PATH}/settings`: {
      const asked = await recordOf(request);

      const answer = await world.configure({
        budget: asked?.budget,
        clockScale: asked?.clockScale,
      });

      return answer.ok
        ? shown(answer.page)
        : Response.json(
            { ok: false, why: answer.why },
            { headers: PRIVATE, status: 422 }
          );
    }

    case `POST ${ADMIN_PATH}/event`: {
      const answer = await world.placeEvent(await fieldOf(request, "text"));

      return Response.json(answer, {
        headers: PRIVATE,
        status: answer.ok ? 200 : 422,
      });
    }

    case `GET ${ADMIN_PATH}/gifts`: {
      return Response.json(await world.listGifts(limitOf(request)), {
        headers: PRIVATE,
      });
    }

    case `POST ${ADMIN_PATH}/gifts/remove`: {
      const answer = await world.removeGift(await fieldOf(request, "id"));

      return Response.json(answer, {
        headers: PRIVATE,
        status: answer.ok ? 200 : REMOVAL_STATUS[answer.why],
      });
    }

    case `POST ${ADMIN_PATH}/alert`: {
      const answer = await world.testAlert();

      return Response.json(answer, {
        headers: PRIVATE,
        status: answer.ok ? 200 : UNTOLD_STATUS[answer.why],
      });
    }

    case `POST ${ADMIN_PATH}/x/connect`: {
      // X sends the browser back to the address this was asked at.
      const answer = await world.connectX(new URL(request.url).origin);

      return Response.json(answer, {
        headers: PRIVATE,
        status: answer.ok ? 200 : 409,
      });
    }

    case `POST ${ADMIN_PATH}/x/disconnect`: {
      return shown(await world.disconnectX());
    }

    case `POST ${ADMIN_PATH}/x/look-back`: {
      const answer = await world.lookBackOnX(await hoursOf(request));

      return Response.json(answer, {
        headers: PRIVATE,
        status: answer.ok ? 200 : NO_LOOK_BACK_STATUS[answer.why],
      });
    }

    default: {
      return notFound();
    }
  }
};
