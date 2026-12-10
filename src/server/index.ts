import { getAgentByName, routeAgentRequest } from "agents";

import { X_CALLBACK } from "../world/admin.ts";
import { CREATURE_NAME } from "../world/viewer.ts";
import { answerAdmin, isAdminPath } from "./admin-routes.ts";
import { madeIdOf, showMade } from "./gallery-routes.ts";
import type { GiftDoor } from "./gift-routes.ts";
import {
  leaveGift,
  pictureIdOf,
  showGifts,
  showOwnGifts,
  showPicture,
} from "./gift-routes.ts";
import { guarded } from "./headers.ts";
import { isTooMany, tooMany } from "./limits.ts";
import { keysFor } from "./turnstile.ts";
import { lookIn, tellerFor } from "./watch.ts";
import { finishSignIn } from "./x-routes.ts";

export { CreatureAgent } from "./creature-agent.ts";

const notFound = (): Response => new Response("Not found", { status: 404 });

/** A page's worth of data, which changes too slowly to need asking for often. */
const page = <Page>(data: Page | null): Response =>
  data === null
    ? notFound()
    : Response.json(data, {
        headers: { "Cache-Control": "public, max-age=5" },
      });

/**
 * The one address a viewer connects to. The Agents SDK takes whatever lies
 * under it as well, and reads more of the path as the name of a child to
 * start inside the object: a second world, with a mind of its own to pay
 * for. So this address is passed on, and nothing longer.
 */
const VIEWERS = `/agents/creature-agent/${CREATURE_NAME}`;

/**
 * What the Agents SDK says to itself in a request's headers, between the
 * Worker and the object. It believes them from anyone, and the first names a
 * child to start, as the path can. No viewer sends either.
 */
const INNER_HEADERS = ["x-cf-agents-subagent-url", "x-agents-lifecycle-props"];

/** A viewer's own request to watch, and nothing dressed up as one. */
const isViewers = (request: Request, url: URL): boolean =>
  url.pathname === VIEWERS &&
  !INNER_HEADERS.some((name) => request.headers.has(name));

/** A day of Bigfish's life, as an address names it: a whole number from 1. */
const A_DAY = /^[1-9]\d{0,8}$/u;

const findBigfish = async (env: Env) =>
  await getAgentByName(env.CreatureAgent, CREATURE_NAME, {
    locationHint: "enam",
  });

/**
 * Answers the pages beside the map. They only ever read, but for the one
 * that takes what a visitor leaves. Anything else under `/api/` is not there.
 */
const answer = async (
  request: Request,
  url: URL,
  env: Env
): Promise<Response> => {
  const pikku = await findBigfish(env);

  const door: GiftDoor = {
    keys: keysFor(
      env.TURNSTILE_SITE_KEY,
      env.TURNSTILE_SECRET_KEY,
      url.hostname
    ),
    pictures: env.PICTURES,
    world: pikku,
  };

  switch (url.pathname) {
    case "/api/diary": {
      const day = url.searchParams.get("day");

      // With no day named it is today's. A day that is named and is not
      // one, such as `abc` or `0`, is no day at all, and not today.
      if (day !== null && !A_DAY.test(day)) {
        return notFound();
      }

      return page(await pikku.readDiary(day === null ? null : Number(day)));
    }

    case "/api/brain": {
      return page(await pikku.readBrain());
    }

    case "/api/memories": {
      return page(await pikku.readMemories());
    }

    case "/api/gifts": {
      return request.method === "POST"
        ? await leaveGift(request, door)
        : await showGifts(door);
    }

    case "/api/gifts/mine": {
      return await showOwnGifts(request, door);
    }

    case "/api/gallery": {
      return page(await pikku.readGallery());
    }

    case X_CALLBACK: {
      return await finishSignIn(url, pikku);
    }

    default: {
      const picture = pictureIdOf(url.pathname);
      const made = madeIdOf(url.pathname);

      if (picture !== null) {
        return await showPicture(picture, door);
      }

      return made === null
        ? notFound()
        : await showMade(made, pikku, env.PICTURES);
    }
  }
};

/** Leaving a gift is the one thing a visitor can do that changes anything. */
const isAllowed = (request: Request, url: URL): boolean =>
  request.method === "GET" ||
  (request.method === "POST" && url.pathname === "/api/gifts");

/**
 * Whether a request could change something, or tries the admin secret:
 * leaving a gift, coming back from a sign-in at X with a ticket to try, and
 * anything under the admin's address. There are few of
 * these from anyone who means well, so far fewer are let through. Anything
 * else is counted with what only reads, whatever its method: a `HEAD` or a
 * stray `POST` is answered that there is nothing there, and should not use
 * up what a visitor has for leaving a gift.
 */
const isChange = (request: Request, url: URL): boolean =>
  (request.method === "POST" && url.pathname === "/api/gifts") ||
  url.pathname === X_CALLBACK ||
  isAdminPath(url.pathname);

/** Answers a request, whichever part of the world it is for. */
const respond = async (request: Request, env: Env): Promise<Response> => {
  const url = new URL(request.url);
  const counter = isChange(request, url) ? env.CHANGING : env.ASKING;

  // Before anything is asked of the world, which has Bigfish's turns to give.
  if (await isTooMany(request, counter)) {
    return tooMany();
  }

  if (isAdminPath(url.pathname)) {
    // Declared as always there, but in development it may not have been set.
    const secret: string | undefined = env.ADMIN_SECRET;

    return await answerAdmin(
      request,
      url.pathname,
      secret,
      async () => await findBigfish(env)
    );
  }

  if (url.pathname.startsWith("/api/")) {
    return isAllowed(request, url)
      ? await answer(request, url, env)
      : notFound();
  }

  if (!isViewers(request, url)) {
    return notFound();
  }

  const response = await routeAgentRequest(request, env, {
    // Bigfish's mind runs in the United States, so the world should too. This
    // is a hint, and only counts the first time the object is created.
    locationHint: "enam",
    // There is exactly one Bigfish. The address has already said so, and
    // this says it again of the name the SDK itself read from it: a
    // request for any other would start a second world that never stops.
    onBeforeConnect: (_request, route) =>
      route.name === CREATURE_NAME ? undefined : notFound(),
    // Viewers connect over a WebSocket. Nothing else is served this way.
    onBeforeRequest: notFound,
  });

  return response ?? notFound();
};

export default {
  fetch: async (request, env) => guarded(await respond(request, env)),

  /**
   * The cron, every few minutes: the world is asked to look itself over and
   * to send word if something is wrong. It is here and not in the world's
   * own loop so that a loop that has stopped is still looked at, and a
   * world that cannot be asked at all is spoken for.
   */
  scheduled: async (_controller, env) => {
    await lookIn(
      async () => {
        const pikku = await findBigfish(env);
        await pikku.watch();
      },
      tellerFor(env.ALERT_WEBHOOK_URL, fetch)
    );
  },
} satisfies ExportedHandler<Env>;
