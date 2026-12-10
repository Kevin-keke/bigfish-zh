import type { Activity, UseKind } from "./activities.ts";
import {
  BROWSE_COOLDOWN_SECONDS,
  BROWSE_PLACE,
  BROWSE_SECONDS,
  INSPECT_COOLDOWN_SECONDS,
  INSPECT_SECONDS,
  MAKE_PLACE,
  MAKE_SECONDS,
  POST_SECONDS,
  THINK_COOLDOWN_SECONDS,
  THINK_SECONDS,
  USES,
  WANDER_COOLDOWN_SECONDS,
  WANDER_SECONDS,
  WATCH_COOLDOWN_SECONDS,
  WATCH_SECONDS,
  offeredAt,
  outAt,
} from "./activities.ts";
import { animalsAt } from "./animals.ts";
import {
  MINUTE,
  SECOND,
  dayIndex,
  describeSpan,
  isSleepTime,
  nextDayAt,
  nextWakeAt,
} from "./clock.ts";
import { REFUSAL_HIT, clampMoodBump } from "./creature.ts";
import { describeDoing } from "./describe.ts";
import type { LandmarkId } from "./landmarks.ts";
import {
  LANDMARKS,
  dryFor,
  isTidal,
  isUncovered,
  landmarksNear,
  walkDuration,
} from "./landmarks.ts";
import type { PlaceId } from "./map.ts";
import { PLACES, findRoute, isPlaceId } from "./map.ts";
import type { Written } from "./posts.ts";
import { POST_MAX_WEIGHT, tidyHandle, tidyPost } from "./posts.ts";
import type { AdvancedWorld, World, WorldEvent } from "./world.ts";
import { advanceWorld } from "./world.ts";

/**
 * The things the mind can ask Bigfish to do. The mind never changes the world
 * itself: it asks, and `act` either does it or refuses with a reason.
 */
export type Action =
  | { type: "go_to"; place: PlaceId }
  | { type: "use_place" }
  | { type: "inspect" }
  | { type: "wander" }
  | { type: "think" }
  | { type: "watch" }
  | { type: "browse"; topic: string }
  | { type: "make"; what: string }
  | { type: "post"; text: string }
  | { type: "reply"; to: string; text: string }
  | { type: "say"; text: string }
  | { type: "wait"; minutes: number };

export type ActionResult =
  | { ok: true; summary: string }
  | { ok: false; reason: string };

interface Acted {
  world: World;
  result: ActionResult;
  events: WorldEvent[];
}

export const HOME: PlaceId = "hollow";

export const SAY_MAX_LENGTH = 140;
export const TOPIC_MAX_LENGTH = 80;

/** The key that using the old computer goes by in the cooldowns. */
export const BROWSE_KEY = "browse";

/** The most Bigfish may say about the thing to be made. */
export const WHAT_MAX_LENGTH = 80;

/** The key that using the workbench goes by in the cooldowns. */
export const MAKE_KEY = "make";

/** The key that writing on X goes by in the list of recent actions. */
export const POST_KEY = "post";

/** The key that sitting down to think goes by in the cooldowns. */
export const THINK_KEY = "think";
const WAIT_MIN_MINUTES = 1;
export const WAIT_MAX_MINUTES = 15;

/** How many recent actions are remembered when looking for repetition. */
const RECENT_ACTIONS = 6;

/** How many times the same action may appear among them. */
const REPEAT_LIMIT = 3;

/** A below-this need makes meeting it feel good. Above it, it is just habit. */
const REWARD_BELOW = 0.7;

/** A few words for an action, for logs and reports. */
export const labelAction = (action: Action): string => {
  switch (action.type) {
    case "go_to": {
      return `go_to ${action.place}`;
    }

    case "say": {
      return `say "${action.text}"`;
    }

    case "browse": {
      return `browse "${action.topic}"`;
    }

    case "make": {
      return `make "${action.what}"`;
    }

    case "post": {
      return `post "${action.text}"`;
    }

    case "reply": {
      return `reply @${tidyHandle(action.to) ?? action.to} "${action.text}"`;
    }

    case "wait": {
      return `wait ${action.minutes}m`;
    }

    default: {
      return action.type;
    }
  }
};

/** The key a use goes by in the cooldowns and the list of recent actions. */
export const cooldownKeyFor = (kind: UseKind): string => `use:${kind}`;

/**
 * The key that looking around goes by in the cooldowns, at a place or out
 * at a landmark.
 */
export const inspectKeyFor = (where: PlaceId | LandmarkId): string =>
  `inspect:${where}`;

/** The key that a wander off the track from a place goes by. */
export const wanderKeyFor = (place: PlaceId): string => `wander:${place}`;

/** The key that sitting with a place's animals goes by in the cooldowns. */
export const watchKeyFor = (place: PlaceId): string => `watch:${place}`;

/** Whether Bigfish is in the middle of something that can't be dropped. */
const isBusy = (activity: Activity, at: number): boolean =>
  activity.kind !== "idle" &&
  activity.kind !== "waiting" &&
  activity.endsAt !== null &&
  activity.endsAt > at;

const refuse = (
  world: World,
  at: number,
  reason: string,
  note: string
): Acted => ({
  events: [{ at, kind: "refused", text: note }],
  result: { ok: false, reason },
  world: {
    ...world,
    creature: {
      ...world.creature,
      moodBump: clampMoodBump(world.creature.moodBump - REFUSAL_HIT),
    },
  },
});

const start = (
  world: World,
  activity: Activity,
  key: string | null,
  cooldown: { key: string; until: number } | null
): Acted => {
  const recentActions =
    key === null
      ? world.recentActions
      : [...world.recentActions, key].slice(-RECENT_ACTIONS);

  const cooldowns =
    cooldown === null
      ? world.cooldowns
      : { ...world.cooldowns, [cooldown.key]: cooldown.until };

  return {
    events: [],
    result: { ok: true, summary: `${describeDoing(activity)}.` },
    world: {
      ...world,
      cooldowns,
      creature: { ...world.creature, activity },
      recentActions,
    },
  };
};

const isRepetitive = (world: World, key: string): boolean =>
  world.recentActions.filter((recent) => recent === key).length >= REPEAT_LIMIT;

/**
 * Refuses a thing that can only be done at a place, asked for out at a
 * landmark, where there is nothing to do it with.
 */
const refuseAway = (world: World, out: LandmarkId, at: number): Acted => {
  const here = PLACES[world.creature.activity.placeId].name;
  const { name } = LANDMARKS[out];

  return refuse(
    world,
    at,
    `You are out at ${name}. That can only be done back at ${here}.`,
    `Bigfish went to do at ${name} what can only be done at ${here}.`
  );
};

/** A walk between two places, from a landmark if Bigfish is out at one. */
const walkFrom = (
  from: PlaceId,
  to: PlaceId,
  leaving: LandmarkId | undefined,
  at: number
): Activity => {
  const route = findRoute(from, to);
  const walk = leaving === undefined ? { route } : { leaving, route };

  return {
    ...walk,
    endsAt: at + walkDuration(walk),
    kind: "walking",
    placeId: from,
    startedAt: at,
  };
};

const startWalk = (world: World, place: string, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const out = world.creature.activity.landmark;

  if (!isPlaceId(place)) {
    return refuse(
      world,
      at,
      `There is no place called "${place}".`,
      "Bigfish set off for somewhere that doesn't exist, then thought better of it."
    );
  }

  if (place === here && out === undefined) {
    return refuse(
      world,
      at,
      `You are already at ${PLACES[place].name}.`,
      `Bigfish meant to head to ${PLACES[place].name}, but was already there.`
    );
  }

  const key = `go_to:${place}`;

  if (isRepetitive(world, key)) {
    return refuse(
      world,
      at,
      `You keep going back to ${PLACES[place].name}. Try somewhere else.`,
      `Bigfish nearly went back to ${PLACES[place].name} again, then stopped.`
    );
  }

  return start(world, walkFrom(here, place, out, at), key, null);
};

const startUse = (world: World, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const out = world.creature.activity.landmark;

  if (out !== undefined) {
    return refuseAway(world, out, at);
  }

  const kind = offeredAt(here);
  const use = USES[kind];
  const key = cooldownKeyFor(kind);
  const readyAt = world.cooldowns[key] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      `You did that not long ago. Give it another ${describeSpan(readyAt - at)}.`,
      `Bigfish went to do the same thing again at ${PLACES[here].name}, too soon.`
    );
  }

  if (isRepetitive(world, key)) {
    return refuse(
      world,
      at,
      "You have been doing that a lot lately. Try something different.",
      `Bigfish has been at ${PLACES[here].name} a lot lately and lost interest.`
    );
  }

  const endsAt = at + use.seconds * SECOND;

  return start(
    world,
    {
      endsAt,
      kind,
      placeId: here,
      rewarding: world.creature.needs[use.serves] < REWARD_BELOW,
      startedAt: at,
    },
    key,
    { key, until: endsAt + use.cooldownSeconds * SECOND }
  );
};

const startInspect = (world: World, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const out = world.creature.activity.landmark;
  const key = inspectKeyFor(out ?? here);
  const { name } = out === undefined ? PLACES[here] : LANDMARKS[out];

  if ((world.cooldowns[key] ?? 0) > at) {
    return refuse(
      world,
      at,
      `You have just looked around ${name}. Nothing has changed.`,
      `Bigfish looked around ${name} again and found nothing new.`
    );
  }

  const endsAt = at + INSPECT_SECONDS * SECOND;

  return start(
    world,
    outAt({ endsAt, kind: "inspecting", placeId: here, startedAt: at }, out),
    key,
    { key, until: endsAt + INSPECT_COOLDOWN_SECONDS * SECOND }
  );
};

/** The walk out to a landmark from the place it is off the track from. */
const walkOut = (from: PlaceId, landmark: LandmarkId, at: number): Activity => {
  const walk = { landmark, route: [from] };

  return {
    ...walk,
    endsAt: at + walkDuration(walk),
    kind: "walking",
    placeId: from,
    startedAt: at,
  };
};

/**
 * How long somewhere the sea covers has to be going to stay out of it for
 * a wander to set off there. It leaves time to get there and look about.
 */
const DRY_FOR_MS = 15 * MINUTE;

/** Whether a landmark can be walked out to at a moment. Most always can. */
const isReachable = (id: LandmarkId, at: number, seed: number): boolean =>
  !isTidal(id) || dryFor(id, at, seed) >= DRY_FOR_MS;

/** Where a wander leads: to a landmark, and whether it is a new one. */
export interface Lead {
  landmark: LandmarkId;
  /** Whether Bigfish comes across it for the first time. */
  finding: boolean;
}

/**
 * Where a wander off the track from a place would lead at a moment: out to
 * a landmark Bigfish knows, or across one Bigfish does not, though never more
 * than one in a day. Null is a turn about the ground near the place. One
 * that the sea covers is only led to while the tide has left it dry.
 */
export const wanderLeadsTo = (
  world: World,
  place: PlaceId,
  at: number
): Lead | null => {
  const mayFind = world.foundOn !== dayIndex(at);

  for (const id of landmarksNear(place)) {
    const known = world.found.includes(id);

    if (isReachable(id, at, world.seed) && (known || mayFind)) {
      return { finding: !known, landmark: id };
    }
  }

  return null;
};

/**
 * Takes Bigfish off the track. From a place with a landmark Bigfish knows, it
 * is the walk out to it. From one with a landmark Bigfish does not know, it
 * comes across it, though never more than one in a day. Otherwise it is a
 * turn about the ground near the place, and back.
 */
const startWander = (world: World, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const out = world.creature.activity.landmark;

  if (out !== undefined) {
    return refuse(
      world,
      at,
      `You are already off the track, out at ${LANDMARKS[out].name}. There is no further to go from here.`,
      `Bigfish looked for somewhere further to wander to from ${LANDMARKS[out].name}.`
    );
  }

  const key = wanderKeyFor(here);

  if (isRepetitive(world, key)) {
    return refuse(
      world,
      at,
      `You have wandered off from ${PLACES[here].name} a lot lately. Try something different.`,
      `Bigfish has wandered off from ${PLACES[here].name} a lot lately and stayed put.`
    );
  }

  const lead = wanderLeadsTo(world, here, at);

  if (lead !== null) {
    const walk = walkOut(here, lead.landmark, at);

    return lead.finding
      ? start(
          {
            ...world,
            found: [...world.found, lead.landmark],
            foundOn: dayIndex(at),
          },
          // Coming across somewhere new is its own reward.
          { ...walk, finding: true, rewarding: true },
          key,
          null
        )
      : start(world, walk, key, null);
  }

  const readyAt = world.cooldowns[key] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      `You have just had a wander round ${PLACES[here].name}. Give it another ${describeSpan(readyAt - at)}.`,
      `Bigfish set off for another wander round ${PLACES[here].name}, too soon.`
    );
  }

  const endsAt = at + WANDER_SECONDS * SECOND;

  return start(
    world,
    { endsAt, kind: "wandering", placeId: here, startedAt: at },
    key,
    { key, until: endsAt + WANDER_COOLDOWN_SECONDS * SECOND }
  );
};

/**
 * Sits Bigfish down with the animals that live beside a place. They are
 * always there, but they go shy if Bigfish comes back too soon.
 */
const startWatch = (world: World, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const out = world.creature.activity.landmark;

  if (out !== undefined) {
    return refuseAway(world, out, at);
  }

  const animals = animalsAt(here);

  if (animals === null) {
    return refuse(
      world,
      at,
      `There are no animals to watch at ${PLACES[here].name}.`,
      `Bigfish looked about for someone to sit with at ${PLACES[here].name}, but nobody lives there.`
    );
  }

  const key = watchKeyFor(here);
  const readyAt = world.cooldowns[key] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      `The ${animals} have gone shy after last time. Give them another ${describeSpan(readyAt - at)}.`,
      `Bigfish went to sit with the ${animals} again, but they had gone shy.`
    );
  }

  if (isRepetitive(world, key)) {
    return refuse(
      world,
      at,
      `You have spent a lot of time with the ${animals} lately. Try something different.`,
      `Bigfish has sat with the ${animals} a lot lately and left them to it.`
    );
  }

  const endsAt = at + WATCH_SECONDS * SECOND;

  return start(
    world,
    {
      endsAt,
      kind: "watching",
      placeId: here,
      rewarding: world.creature.needs.social < REWARD_BELOW,
      startedAt: at,
    },
    key,
    { key, until: endsAt + WATCH_COOLDOWN_SECONDS * SECOND }
  );
};

/**
 * Sits Bigfish down at the old computer. The world knows nothing of the web:
 * it only says whether Bigfish may look, and how long the looking takes.
 */
const startBrowse = (world: World, topic: string, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const computer = PLACES[BROWSE_PLACE].name;

  if (here !== BROWSE_PLACE || world.creature.activity.landmark !== undefined) {
    return refuse(
      world,
      at,
      `There is nothing to look things up on here. The old computer is at ${computer}.`,
      `Bigfish wanted to look something up, but the old computer is at ${computer}.`
    );
  }

  const wanted = topic.trim();

  if (wanted.length === 0 || wanted.length > TOPIC_MAX_LENGTH) {
    return refuse(
      world,
      at,
      wanted.length === 0
        ? "You sat down at the old computer with nothing to look up."
        : `That is too much to look up at once. Keep it to ${TOPIC_MAX_LENGTH} characters or fewer.`,
      "Bigfish sat down at the old computer and forgot what for."
    );
  }

  const readyAt = world.cooldowns[BROWSE_KEY] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      `The old computer is having a rest after last time. Give it another ${describeSpan(readyAt - at)}.`,
      "Bigfish tried the old computer again, but it needs a rest."
    );
  }

  const endsAt = at + BROWSE_SECONDS * SECOND;

  return start(
    world,
    { endsAt, kind: "browsing", placeId: here, startedAt: at },
    BROWSE_KEY,
    { key: BROWSE_KEY, until: endsAt + BROWSE_COOLDOWN_SECONDS * SECOND }
  );
};

/**
 * Sets Bigfish to work at the workbench. The world knows nothing of how a
 * thing gets made: it only says whether Bigfish may start, and how long the
 * making takes.
 */
const startMake = (world: World, what: string, at: number): Acted => {
  const here = world.creature.activity.placeId;
  const shed = PLACES[MAKE_PLACE].name;

  if (here !== MAKE_PLACE || world.creature.activity.landmark !== undefined) {
    return refuse(
      world,
      at,
      `There is nothing to make things with here. The workbench is in ${shed}.`,
      `Bigfish wanted to make something, but the workbench is in ${shed}.`
    );
  }

  const wanted = what.trim();

  if (wanted.length === 0 || wanted.length > WHAT_MAX_LENGTH) {
    return refuse(
      world,
      at,
      wanted.length === 0
        ? "You stood at the workbench with nothing in mind to make."
        : `That is too much to make at once. Say it in ${WHAT_MAX_LENGTH} characters or fewer.`,
      "Bigfish stood at the workbench and forgot what for."
    );
  }

  const readyAt = world.cooldowns[MAKE_KEY] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      "Today's making is done. This idea will keep until tomorrow.",
      "Bigfish came to the workbench with another idea, and kept it for tomorrow."
    );
  }

  const endsAt = at + MAKE_SECONDS * SECOND;

  return start(
    world,
    // Making a thing is its own reward, however it comes out.
    { endsAt, kind: "making", placeId: here, rewarding: true, startedAt: at },
    MAKE_KEY,
    // One thing a day: the bench is not Bigfish's again until the next day.
    { key: MAKE_KEY, until: nextDayAt(at) }
  );
};

/** Why words cannot go out as a post, as Bigfish is told it. */
const UNWRITTEN: Readonly<
  Record<Exclude<Written, { ok: true }>["why"], string>
> = {
  address:
    "A post cannot carry a web address, or anything that looks like one. Leave it out, and put a space after every full stop.",
  empty: "You got your phone out with nothing to write.",
  long: `That is too long for one post. Keep it to ${POST_MAX_WEIGHT} characters or fewer.`,
};

/**
 * Has Bigfish stop and get the phone out to write something for X: a post of
 * its own, or an answer to someone. It can be done anywhere, out at a
 * landmark as much as at a place. The world knows nothing of X: it only
 * says whether the words could go out, and how long the writing takes.
 * Whether there is anywhere for them to go is for the server to say.
 */
const startPost = (
  world: World,
  action: Extract<Action, { type: "post" | "reply" }>,
  at: number
): Acted => {
  const { landmark, placeId } = world.creature.activity;

  const muddle =
    "Bigfish got the phone out to write something and got in a muddle.";

  if (action.type === "reply" && tidyHandle(action.to) === null) {
    return refuse(
      world,
      at,
      "There is nobody by that name to answer. Name them as they are named to you.",
      muddle
    );
  }

  const written = tidyPost(action.text);

  if (!written.ok) {
    return refuse(world, at, UNWRITTEN[written.why], muddle);
  }

  const endsAt = at + POST_SECONDS * SECOND;

  return start(
    world,
    outAt({ endsAt, kind: "posting", placeId, startedAt: at }, landmark),
    POST_KEY,
    null
  );
};

const say = (world: World, text: string, at: number): Acted => {
  const trimmed = text.trim();

  if (trimmed.length === 0) {
    return refuse(
      world,
      at,
      "You opened your mouth but had nothing to say.",
      "Bigfish went to say something and forgot what."
    );
  }

  if (trimmed.length > SAY_MAX_LENGTH) {
    return refuse(
      world,
      at,
      `That is too much to say at once. Keep it to ${SAY_MAX_LENGTH} characters or fewer.`,
      "Bigfish had too much to say and got in a muddle."
    );
  }

  return {
    events: [{ at, kind: "said", text: `Bigfish said: “${trimmed}”` }],
    result: { ok: true, summary: "You said it out loud." },
    world: { ...world, said: { at, text: trimmed } },
  };
};

const startWait = (world: World, minutes: number, at: number): Acted => {
  const clamped = Math.min(
    WAIT_MAX_MINUTES,
    Math.max(WAIT_MIN_MINUTES, Number.isFinite(minutes) ? minutes : 0)
  );

  const { landmark, placeId } = world.creature.activity;

  return start(
    world,
    outAt(
      {
        endsAt: at + Math.round(clamped * MINUTE),
        kind: "waiting",
        placeId,
        startedAt: at,
      },
      landmark
    ),
    null,
    null
  );
};

/**
 * Sits Bigfish down to think something through, wherever Bigfish is. What is
 * thought is the mind's own: the world only gives it the time.
 */
const startThink = (world: World, at: number): Acted => {
  const readyAt = world.cooldowns[THINK_KEY] ?? 0;

  if (readyAt > at) {
    return refuse(
      world,
      at,
      `You had a long think not long ago. Give it another ${describeSpan(readyAt - at)}.`,
      "Bigfish sat down to think again, too soon after the last time."
    );
  }

  const { landmark, placeId } = world.creature.activity;
  const endsAt = at + THINK_SECONDS * SECOND;

  return start(
    world,
    outAt({ endsAt, kind: "thinking", placeId, startedAt: at }, landmark),
    null,
    { key: THINK_KEY, until: endsAt + THINK_COOLDOWN_SECONDS * SECOND }
  );
};

/**
 * Carries out one action at the given moment, or refuses it. A refusal
 * changes nothing except Bigfish's mood, which takes a knock.
 */
export const act = (world: World, action: Action, at: number): Acted => {
  const advanced = advanceWorld(world, at);
  const current = advanced.world;
  const { activity } = current.creature;

  let acted: Acted;

  if (action.type === "say") {
    acted = say(current, action.text, at);
  } else if (isBusy(activity, at)) {
    const doing = describeDoing(activity).toLowerCase();
    acted = refuse(
      current,
      at,
      `You are busy: ${doing}. Wait until that is done.`,
      "Bigfish tried to do two things at once."
    );
  } else if (action.type === "go_to") {
    acted = startWalk(current, action.place, at);
  } else if (action.type === "use_place") {
    acted = startUse(current, at);
  } else if (action.type === "inspect") {
    acted = startInspect(current, at);
  } else if (action.type === "wander") {
    acted = startWander(current, at);
  } else if (action.type === "think") {
    acted = startThink(current, at);
  } else if (action.type === "watch") {
    acted = startWatch(current, at);
  } else if (action.type === "browse") {
    acted = startBrowse(current, action.topic, at);
  } else if (action.type === "make") {
    acted = startMake(current, action.what, at);
  } else if (action.type === "post" || action.type === "reply") {
    acted = startPost(current, action, at);
  } else {
    acted = startWait(current, action.minutes, at);
  }

  return { ...acted, events: [...advanced.events, ...acted.events] };
};

/**
 * Sends Bigfish to bed. Safe to call again and again: it lets whatever Bigfish is
 * doing finish, then walks home, then sleeps until the next waking.
 *
 * Bigfish can be kept in bed for longer by giving a later moment as `until`:
 * the sleep then lasts to the first waking after it.
 */
export const putToBed = (
  world: World,
  at: number,
  until = at
): AdvancedWorld => {
  const advanced = advanceWorld(world, at);
  const current = advanced.world;
  const { activity } = current.creature;

  if (activity.kind === "sleeping" || isBusy(activity, at)) {
    return advanced;
  }

  if (activity.placeId !== HOME || activity.landmark !== undefined) {
    const walk = walkFrom(activity.placeId, HOME, activity.landmark, at);

    return {
      events: advanced.events,
      world: { ...current, creature: { ...current.creature, activity: walk } },
    };
  }

  const sleep: Activity = {
    endsAt: nextWakeAt(Math.max(at, until)),
    kind: "sleeping",
    placeId: HOME,
    startedAt: at,
  };

  const text = isSleepTime(at)
    ? `Bigfish curled up in ${PLACES[HOME].name}.`
    : "Bigfish was worn out and turned in early.";

  return {
    events: [...advanced.events, { at, kind: "slept", text }],
    world: { ...current, creature: { ...current.creature, activity: sleep } },
  };
};

/**
 * Walks Bigfish back to the track when the sea has come in over where Bigfish
 * is. It lets whatever Bigfish is doing finish first: the tide is slow. Null
 * means there is nothing to do, which is nearly always.
 */
export const turnBack = (world: World, at: number): AdvancedWorld | null => {
  const { activity } = world.creature;
  const out = activity.landmark;

  if (
    out === undefined ||
    activity.kind === "walking" ||
    isBusy(activity, at) ||
    isUncovered(out, at, world.seed)
  ) {
    return null;
  }

  const back = activity.placeId;

  return {
    events: [
      {
        at,
        kind: "happened",
        text: `The tide came in over ${LANDMARKS[out].name}, and Bigfish went back up to ${PLACES[back].name}.`,
      },
    ],
    world: {
      ...world,
      creature: {
        ...world.creature,
        activity: walkFrom(back, back, out, at),
      },
    },
  };
};

/**
 * Lets Bigfish up from a sleep that was to last longer than the half hour,
 * such as one Bigfish was kept in. Bigfish wakes at once, unless it is one of
 * the day's four times for sleep, when Bigfish sleeps on to the end of it as
 * at any other. It changes nothing if Bigfish is not asleep.
 *
 * Bigfish can be kept in bed a while yet by giving a later moment as `until`:
 * the sleep then ends at the first waking after it, as one begun by
 * `putToBed` would.
 */
export const rouse = (world: World, at: number, until = at): AdvancedWorld => {
  const advanced = advanceWorld(world, at);
  const current = advanced.world;
  const { activity } = current.creature;

  const wakeAt =
    until > at || isSleepTime(at) ? nextWakeAt(Math.max(at, until)) : at;

  if (
    activity.kind !== "sleeping" ||
    activity.endsAt === null ||
    activity.endsAt <= wakeAt
  ) {
    return advanced;
  }

  const sooner: Activity = { ...activity, endsAt: wakeAt };

  const woken = advanceWorld(
    { ...current, creature: { ...current.creature, activity: sooner } },
    at
  );

  return { events: [...advanced.events, ...woken.events], world: woken.world };
};
