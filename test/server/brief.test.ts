import { describe, expect, it } from "bun:test";

import type { Schema } from "../../src/server/json.ts";
import {
  ACTION_NAMES,
  ANSWER_SCHEMA,
  INSTRUCTIONS,
  NO_ABILITIES,
  NO_GROWTH,
  PERSONA,
  X_ACTION_NAMES,
  answerSchemaFor,
  describeFound,
  describeLasting,
  describeObservation,
  describeWaiting,
  describeWonders,
  instructionsWith,
  parseAction,
  parseAnswer,
} from "../../src/server/mind/brief.ts";
import { observe } from "../../src/server/mind/observation.ts";
import {
  cooldownKeyFor,
  wanderKeyFor,
  watchKeyFor,
} from "../../src/world/actions.ts";
import { DAY_MS, MINUTE, dayStartAt } from "../../src/world/clock.ts";
import type { LandmarkId } from "../../src/world/landmarks.ts";
import { LANDMARKS, dryFor } from "../../src/world/landmarks.ts";
import type { PlaceId } from "../../src/world/map.ts";
import { PLACE_IDS } from "../../src/world/map.ts";
import type { World } from "../../src/world/world.ts";
import { createWorld } from "../../src/world/world.ts";

/** A morning, as Bigfish wakes. */
const START = dayStartAt(200 * DAY_MS);

/** The form the answer format gives each action. */
const moves = (): Schema[] => ANSWER_SCHEMA.properties?.do?.anyOf ?? [];

describe("what the model is told", () => {
  it("names every place in the instructions", () => {
    for (const place of PLACE_IDS) {
      expect(INSTRUCTIONS).toContain(`- ${place}: `);
    }
  });

  it("explains each thing Bigfish can do", () => {
    for (const action of ACTION_NAMES) {
      expect(INSTRUCTIONS).toContain(`- ${action}: `);
    }
  });

  it("describes a turn in a few lines", () => {
    const world = createWorld(1, START);

    const news = [
      { at: START, kind: "woke" as const, text: "Bigfish 醒了过来。" },
    ];

    const text = describeObservation(observe(world, START, 1, news));

    expect(text).toContain("6:00 am (dawn). Weather: ");
    expect(text).toContain("Next sleep in 5.5 小时.");
    expect(text).toContain("You are at hollow, idle.");
    expect(text).toContain("belly 80, rest 80, social 80");
    expect(text).toContain("Since you last looked: Bigfish 醒了过来。");
  });

  it("gives several pieces of news a line each, so none runs on into the next", () => {
    const world = createWorld(1, START);

    const news = [
      {
        at: START,
        kind: "gift" as const,
        text: "Bigfish found a picture from Sam in the letterbox and kept it. It shows: a boat with no full stop",
      },
      { at: START, kind: "woke" as const, text: "Bigfish 醒了过来。" },
    ];

    const text = describeObservation(observe(world, START, 1, news));

    expect(text).toContain(
      "\nSince you last looked:\n- Bigfish found a picture from Sam in the letterbox and kept it. It shows: a boat with no full stop\n- Bigfish 醒了过来。"
    );
    expect(describeObservation(observe(world, START, 1, []))).not.toContain(
      "Since you last looked"
    );
  });

  it("tells Bigfish what only Bigfish was there to see", () => {
    const world = createWorld(1, START);

    const news = [
      {
        aside: "Two shared a stone and neither would budge.",
        at: START,
        kind: "finished" as const,
        text: "Bigfish sat with the frogs at the Hollow.",
      },
    ];

    const text = describeObservation(observe(world, START, 1, news));

    expect(text).toContain(
      "Since you last looked: Bigfish sat with the frogs at the Hollow. Two shared a stone and neither would budge."
    );
  });

  it("says how long things take in plain words", () => {
    const rested = {
      ...createWorld(1, START),
      cooldowns: { [cooldownKeyFor("nap")]: START + 40 * MINUTE },
    };

    const before = describeObservation(observe(rested, START, 1, []));

    const after = describeObservation(
      observe(rested, START + 40 * MINUTE, 1, [])
    );

    expect(before).toContain("(nap, for rest): ready in 40 分钟.");
    expect(before).toMatch(/Walks from here: patch \d+ 秒, /u);
    expect(after).toContain("(nap, for rest): ready now.");
    expect(INSTRUCTIONS).toContain("and takes 10 分钟.");
  });
});

/** A world with Bigfish at a place, and some landmarks already found. */
const worldAt = (placeId: PlaceId, found: LandmarkId[] = []): World => {
  const world = createWorld(1, START);

  return {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, placeId },
    },
    found,
  };
};

/** The same, with Bigfish out at a landmark. */
const worldOutAt = (landmark: LandmarkId): World => {
  const world = worldAt(LANDMARKS[landmark].near, [landmark]);

  return {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, landmark },
    },
  };
};

describe("what Bigfish is told about leaving the track", () => {
  it("offers a wander, and says nothing of what is out there to find", () => {
    const text = describeObservation(observe(worldAt("patch"), START, 1, []));

    expect(text).toContain(
      "A wander off the track from here (wander): ready now."
    );
    expect(text).not.toMatch(/orchard/iu);
    expect(INSTRUCTIONS).not.toMatch(/orchard|beehive|cairn|boat\b|old wall/iu);
  });

  it("makes a wander wait only where it would be another turn about the ground", () => {
    const soon = START + 10 * MINUTE;

    // Nothing is off the track from the Cafe, and something is from the Patch.
    const about = observe(
      { ...worldAt("cafe"), cooldowns: { [wanderKeyFor("cafe")]: soon } },
      START,
      1,
      []
    );

    const finding = observe(
      { ...worldAt("patch"), cooldowns: { [wanderKeyFor("patch")]: soon } },
      START,
      1,
      []
    );

    expect(describeObservation(about)).toContain(
      "A wander off the track from here (wander): ready in 10 分钟."
    );
    // A wander that comes across somewhere new sets off whenever it is asked.
    expect(finding.wander).toStrictEqual({ readyInSeconds: 0, to: null });
    expect(describeObservation(finding)).toContain(
      "A wander off the track from here (wander): ready now."
    );
  });

  it("names the landmark near by once Bigfish has found it, and how far it is", () => {
    const text = describeObservation(
      observe(worldAt("patch", ["orchard"]), START, 1, [])
    );

    expect(text).toMatch(
      /Off the track from here \(wander\): 老果园, \d+ 秒\./u
    );
    expect(text).not.toContain("A wander off the track");
  });

  it("names only the landmark that is near where Bigfish is", () => {
    const text = describeObservation(
      observe(worldAt("soak", ["orchard"]), START, 1, [])
    );

    expect(text).toContain("A wander off the track from here (wander)");
    expect(text).not.toContain("orchard");
  });

  it("says where Bigfish is out at a landmark, and what can be done there", () => {
    const seen = observe(worldOutAt("orchard"), START, 1, []);
    const text = describeObservation(seen);

    expect(text).toContain(
      "You are out at 老果园, off the track from patch, idle."
    );
    expect(text).toContain(
      "\nLooking around: ready now. A long think (think): ready now.\n"
    );
    expect(text).not.toContain("Using this place");
    expect(text).not.toContain("(wander)");
    expect(text).toMatch(/Walks from here: hollow .+?, patch \d+ 秒, /u);
  });

  it("has no animals to sit with and no cover out at a landmark", () => {
    const out = observe(worldOutAt("cairn"), START, 1, []);
    const back = observe(worldAt("lookout"), START, 1, []);

    expect(back.animals).not.toBeNull();
    expect(out.animals).toBeNull();
    expect(describeObservation({ ...back, weather: "rain" })).toContain(
      "under cover"
    );
    expect(describeObservation({ ...out, weather: "rain" })).not.toContain(
      "under cover"
    );
  });

  it("lists what has been found, with the place each is a wander from", () => {
    const none = observe(worldAt("hollow"), START, 1, []);
    const some = observe(worldAt("hollow", ["orchard", "cairn"]), START, 1, []);

    expect(describeFound(none)).toBeNull();
    expect(describeFound(some)).toBe(
      "Off the tracks, you have come across: 老果园 (a wander from patch), 石堆 (a wander from lookout)."
    );
  });
});

describe("what Bigfish is told of the tide", () => {
  it("says how the tide is, in a few words, wherever the sea can be seen", () => {
    const seen = observe(worldAt("cove"), START, 1, []);

    expect(describeObservation({ ...seen, tide: "low" })).toContain(
      "You are at cove, idle. The tide is low.\n"
    );
    expect(describeObservation({ ...seen, tide: "rising" })).toContain(
      "The tide is coming in."
    );
    expect(describeObservation({ ...seen, tide: "high" })).toContain(
      "The tide is high."
    );
    expect(describeObservation({ ...seen, tide: "falling" })).toContain(
      "The tide is going out."
    );
  });

  it("is told it at the shore and out by it, and nowhere else", () => {
    const told = PLACE_IDS.filter(
      (place) => observe(worldAt(place), START, 1, []).tide !== null
    );

    expect(told.toSorted()).toStrictEqual(["cove", "jetty"]);
    expect(observe(worldOutAt("boat"), START, 1, []).tide).not.toBeNull();
    expect(observe(worldOutAt("bench"), START, 1, []).tide).not.toBeNull();
    expect(observe(worldOutAt("orchard"), START, 1, []).tide).toBeNull();
    expect(
      describeObservation(observe(worldAt("hollow"), START, 1, []))
    ).not.toMatch(/tide/iu);
  });

  it("says nothing of tides in the instructions", () => {
    expect(INSTRUCTIONS).not.toMatch(/\btides?\b|\bmoon\b/iu);
  });
});

/** A waking moment of the first days when the rock pools are as asked. */
const poolsWhen = (wanted: (dryMs: number) => boolean): number => {
  const found = Array.from(
    { length: 4 * 16 * 6 },
    (_, step) =>
      START + Math.floor(step / 96) * DAY_MS + (step % 96) * 10 * MINUTE
  ).find((at) => wanted(dryFor("pools", at, 1)));

  if (found === undefined) {
    throw new Error("The rock pools are never as asked.");
  }

  return found;
};

/** Bigfish at the Cove at a moment, knowing of some landmarks. */
const atCove = (at: number, found: LandmarkId[]): World => {
  const world = createWorld(1, at);

  return {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, placeId: "cove" },
    },
    found,
  };
};

describe("what Bigfish is told of the rock pools", () => {
  const low = poolsWhen((dry) => dry > 60 * MINUTE);
  const high = poolsWhen((dry) => dry === 0);

  it("says nothing of them until Bigfish has come across them", () => {
    const seen = observe(atCove(low, ["boat"]), low, 1, []);

    expect(seen.tidal).toBeNull();
    expect(describeObservation(seen)).not.toMatch(/rock pools/u);
    expect(observe(worldAt("jetty", ["pools"]), START, 1, []).tidal).toBeNull();
  });

  it("says how long the sea is leaving them for, or that it is over them", () => {
    const out = observe(atCove(low, ["pools"]), low, 1, []);
    const under = observe(atCove(high, ["pools"]), high, 1, []);

    expect(out.tidal?.drySeconds).toBe(dryFor("pools", low, 1) / 1000);
    expect(under.tidal).toStrictEqual({ drySeconds: 0, landmark: "pools" });
    expect(
      describeObservation({
        ...out,
        tidal: { drySeconds: 5400, landmark: "pools" },
        tide: "low",
      })
    ).toContain(
      "You are at cove, idle. The tide is low. The sea has left 岩石池 dry for another 90 分钟.\n"
    );
    expect(describeObservation({ ...under, tide: "rising" })).toContain(
      "The tide is coming in. The sea is over 岩石池.\n"
    );
  });

  it("says how long there is before the sea is back, out at them", () => {
    const world = atCove(low, ["pools"]);

    const seen = observe(
      {
        ...world,
        creature: {
          ...world.creature,
          activity: { ...world.creature.activity, landmark: "pools" },
        },
      },
      low,
      1,
      []
    );

    expect(
      describeObservation({
        ...seen,
        tidal: { drySeconds: 1200, landmark: "pools" },
        tide: "rising",
      })
    ).toContain(
      "You are out at 岩石池, off the track from cove, idle. The tide is coming in. The sea will be back over 岩石池 in 20 分钟.\n"
    );
    expect(
      describeObservation({
        ...seen,
        tidal: { drySeconds: 0, landmark: "pools" },
        tide: "rising",
      })
    ).toContain("The sea is coming back in over 岩石池.");
  });

  it("offers the walk out to them only while they are dry", () => {
    const out = observe(atCove(low, ["boat", "pools"]), low, 1, []);
    const under = observe(atCove(high, ["boat", "pools"]), high, 1, []);
    const unknown = observe(atCove(low, ["boat"]), low, 1, []);

    expect(out.wander?.to?.landmark).toBe("pools");
    expect(under.wander?.to?.landmark).toBe("boat");
    // A wander that would come across them is not said to lead anywhere.
    expect(unknown.wander?.to).toBeNull();
    expect(describeObservation(out)).toMatch(
      /Off the track from here \(wander\): 岩石池, \d+ 秒\./u
    );
  });

  it("reminds a new session that they are only there at low water", () => {
    const seen = observe(atCove(high, ["boat", "pools"]), high, 1, []);

    expect(describeFound(seen)).toBe(
      "Off the tracks, you have come across: 搁浅的船 (a wander from cove), 岩石池 (a wander from cove, when the tide is out)."
    );
  });
});

describe("what Bigfish is told of its own wondering", () => {
  const seen = observe(worldAt("hollow"), START, 1, []);

  it("says when a long think can next be had", () => {
    const thought = {
      ...worldAt("hollow"),
      cooldowns: { think: START + 20 * MINUTE },
    };

    expect(describeObservation(seen)).toContain(
      "A long think (think): ready now."
    );
    expect(describeObservation(observe(thought, START, 1, []))).toContain(
      "A long think (think): ready in 20 分钟."
    );
  });

  it("brings back a question in Bigfish's own words, with any view so far", () => {
    const text = "Where does the ferry go at night?";

    expect(describeObservation(seen)).not.toContain("wondered");
    expect(
      describeObservation({ ...seen, wondering: { text, view: null } })
    ).toContain(`Something you have wondered about before: ${text}`);
    expect(
      describeObservation({
        ...seen,
        wondering: { text, view: "It ties up and sleeps." },
      })
    ).toContain(`${text} What you have thought so far: It ties up and sleeps.`);
  });

  it("tells a new session what Bigfish has been carrying", () => {
    expect(describeWonders(seen)).toBeNull();
    expect(
      describeWonders({ ...seen, wonders: ["Why is the sea salty?"] })
    ).toBe("Lately you have been wondering: Why is the sea salty?");
  });

  it("puts what Bigfish has come to think into the instructions, and nothing before then", () => {
    const grown = instructionsWith({
      skills: [],
      traits: [],
      views: ["Where does the ferry go at night? It ties up and sleeps."],
    });

    expect(INSTRUCTIONS).not.toContain("you have come to think");
    expect(grown).toContain(
      "Things you have wondered about, and what you have come to think:\n- Where does the ferry go at night? It ties up and sleeps."
    );
    expect(grown.indexOf("come to think")).toBeLessThan(
      grown.indexOf("- go_to: ")
    );
  });
});

describe("what Bigfish is told about the weather", () => {
  const world = createWorld(1, START);

  const seen = (
    placeId: "lookout" | "soak",
    weather: "clear" | "rain" | "hot",
    kind: "idle" | "walking" = "idle"
  ): string =>
    describeObservation({
      ...observe(
        {
          ...world,
          creature: {
            ...world.creature,
            activity: { ...world.creature.activity, kind, placeId },
          },
        },
        START,
        1,
        []
      ),
      weather,
    });

  it("is which places have cover, and what cover is good for", () => {
    const covered = PLACE_IDS.filter((id) =>
      new RegExp(
        `- ${id}: .+ There is cover here from the weather\\.`,
        "u"
      ).test(INSTRUCTIONS)
    );

    expect(covered.toSorted()).toStrictEqual([
      "cafe",
      "cove",
      "hollow",
      "lookout",
      "shed",
    ]);
    expect(PERSONA).toContain(
      "Wind, rain and heat wear comfort down faster out in the open, and hardly at all under cover"
    );
  });

  it("is whether Bigfish is out in it, when there is any to speak of", () => {
    expect(seen("lookout", "rain")).toContain(
      "Weather: rain, and you are under cover. Next sleep"
    );
    expect(seen("soak", "rain")).toContain(
      "Weather: rain, and you are out in the open. Next sleep"
    );
    expect(seen("soak", "hot")).toContain(
      "Weather: hot, and you are out in the open."
    );
    expect(seen("lookout", "rain", "walking")).toContain(
      "Weather: rain, and you are out in the open."
    );
    expect(seen("soak", "clear")).toContain("Weather: clear. Next sleep");
  });
});

describe("what Bigfish is told about its own time", () => {
  it("has finding things out, and now and then making one, as a good day", () => {
    expect(PERSONA).toContain("- A maker, now and then.");
    expect(PERSONA).toContain("follow a question to the old computer");
    expect(PERSONA).toContain(
      "now and then make something of an idea at the workbench"
    );
  });

  it("calls a day of doing one thing at each place a dull one", () => {
    expect(PERSONA).toContain("is a dull day");
  });

  it("is told of four short sleeps a day, and not to wait about for one", () => {
    expect(PERSONA).toContain(
      "You sleep four times a day, for half an hour each time"
    );
    expect(PERSONA).toContain(
      "at half past five and at half past eleven, morning and night"
    );
    expect(PERSONA).toContain(
      "there is no need to head home early or to wait about for it"
    );
    expect(PERSONA).not.toContain("asleep by ten");
  });

  it("does not ask for every thought to say what comes next", () => {
    expect(INSTRUCTIONS).toContain("You need not say what you are about to do");
    expect(INSTRUCTIONS).not.toContain("what you are up to and why, as you");
  });

  it("lets a thing made be one of a kind, or the next part of something begun", () => {
    expect(INSTRUCTIONS).not.toContain("Never the same sort of thing");
    expect(INSTRUCTIONS).toContain(
      "you can make another of a kind you have made before, or carry on with something you began"
    );
  });

  it("says one thing is a day's making, as a thing done, and often there is none", () => {
    expect(INSTRUCTIONS).toContain("One thing is a whole day's making.");
    expect(INSTRUCTIONS).toContain(
      "the day's making is done and you are glad of it"
    );
    expect(INSTRUCTIONS).toContain(
      "an idea that comes to you in the meantime keeps"
    );
    expect(INSTRUCTIONS).toContain("On plenty of days you make nothing at all");
    expect(INSTRUCTIONS).not.toContain("at the very most");
  });

  it("lets a turn go by with nothing said", () => {
    expect(INSTRUCTIONS).toContain("Not every turn has a thought in it");
    expect(INSTRUCTIONS).toContain("never think the same thing twice");
  });
});

describe("what Bigfish has added to the instructions", () => {
  const grown = instructionsWith({
    skills: ["A nap only works when I am tired."],
    traits: ["You have grown fond of rainy mornings."],
  });

  it("comes after the persona, which is always there whole", () => {
    expect(grown.startsWith(`${PERSONA}\n\n`)).toBeTruthy();
    expect(grown).toContain(
      "Since you came to the island, you have also become:\n- You have grown fond of rainy mornings."
    );
  });

  it("ends with what Bigfish has worked out", () => {
    expect(
      grown.endsWith(
        "Things you have worked out:\n- A nap only works when I am tired."
      )
    ).toBeTruthy();
  });

  it("is left out altogether while there is none of it", () => {
    expect(INSTRUCTIONS).not.toContain("you have also become");
    expect(INSTRUCTIONS).not.toContain("worked out");
  });
});

describe("a memory that comes to mind", () => {
  it("is told with the turn it came to mind in", () => {
    const seen = observe(createWorld(1, START), START, 1, []);

    expect(describeObservation(seen)).not.toContain("brings to mind");
    expect(
      describeObservation({ ...seen, recalled: ["The ferry was late."] })
    ).toContain("This brings to mind: The ferry was late.");
  });
});

describe("the animals", () => {
  const world = createWorld(1, START);

  const at = (placeId: "jetty" | "soak") => ({
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, placeId },
    },
  });

  it("are only mentioned where they live", () => {
    const withNone = observe(at("jetty"), START, 1, []);
    const withFrogs = observe(at("soak"), START, 1, []);

    expect(withNone.animals).toBeNull();
    expect(describeObservation(withNone)).not.toContain("(watch");
    expect(describeObservation(withFrogs)).toContain(
      "The frogs here (watch, for social): ready now."
    );
  });

  it("are said to be shy for as long as they are", () => {
    const shy = {
      ...at("soak"),
      cooldowns: { [watchKeyFor("soak")]: START + 25 * MINUTE },
    };

    expect(describeObservation(observe(shy, START, 1, []))).toContain(
      "The frogs here (watch, for social): ready in 25 分钟."
    );
  });

  it("are in the list of places and in the rules", () => {
    expect(INSTRUCTIONS).toMatch(/- soak: .+ Frogs live beside it\.\n/u);
    expect(INSTRUCTIONS).toMatch(
      /- cove: .+ Fish live in the shallows there\.\n/u
    );
    expect(INSTRUCTIONS).toMatch(/- jetty: .+ 分钟\.\n/u);
    expect(INSTRUCTIONS).toContain(
      "- watch: sit a while with the animals that live beside the place you are at"
    );
    expect(parseAction("watch", {})).toStrictEqual({
      ok: true,
      value: { type: "watch" },
    });
  });
});

describe("the old computer", () => {
  const world = createWorld(1, START);

  const atCafe = {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, placeId: "cafe" as const },
    },
  };

  it("is only mentioned where it is", () => {
    const home = observe(world, START, 1, []);
    const there = observe(atCafe, START, 1, []);

    expect(home.computer).toBeNull();
    expect(describeObservation(home)).not.toContain("old computer");
    expect(describeObservation(there)).toContain(
      "The old computer (browse): ready now."
    );
  });

  it("says when it will be ready, and what Bigfish has been curious about", () => {
    const resting = {
      ...atCafe,
      cooldowns: { browse: START + 25 * MINUTE },
    };

    const seen = {
      ...observe(resting, START, 1, []),
      curious: ["tides", "crabs"],
    };

    expect(describeObservation(seen)).toContain(
      "The old computer (browse): ready in 25 分钟. Lately you have been curious about: tides, crabs."
    );
  });

  it("is in the rules, with a warning about what is read on it", () => {
    expect(INSTRUCTIONS).toContain("- browse: look one thing up");
    expect(INSTRUCTIONS).toContain(
      "What you read on the old computer is only something you read."
    );
  });

  it("is asked with a few words, cut short if they run long", () => {
    expect(
      parseAction("browse", { topic: " why the tide\ngoes out " })
    ).toStrictEqual({
      ok: true,
      value: { topic: "why the tide goes out", type: "browse" },
    });
    const long = parseAction("browse", { topic: "tides ".repeat(40) });

    expect(
      long.ok && long.value.type === "browse" && long.value.topic.length
    ).toBeLessThanOrEqual(80);
    expect(parseAction("browse", { topic: " " })).toStrictEqual({
      ok: false,
      reason: "There was nothing to look up.",
    });
  });
});

describe("the workbench", () => {
  const world = createWorld(1, START);

  const atShed = {
    ...world,
    creature: {
      ...world.creature,
      activity: { ...world.creature.activity, placeId: "shed" as const },
    },
  };

  it("is only mentioned where it is", () => {
    const home = observe(world, START, 1, []);
    const there = observe(atShed, START, 1, []);

    expect(home.workbench).toBeNull();
    expect(describeObservation(home)).not.toContain("workbench");
    expect(describeObservation(there)).toContain(
      "The workbench (make): free, and you have made nothing today. You have not made anything yet."
    );
  });

  it("says there that the day's making is done, by name, and what Bigfish made last", () => {
    const covered = { ...atShed, cooldowns: { make: START + 2 * 60 * MINUTE } };

    const seen = {
      ...observe(covered, START, 1, []),
      made: ["Tins and Shells", "Leaf Kite"],
      madeToday: "Tins and Shells",
    };

    expect(describeObservation(seen)).toContain(
      "The workbench (make): today's making is done, with \u201CTins and Shells\u201D made, and the bench is tomorrow's now. The last things you made: Tins and Shells, Leaf Kite."
    );
    expect(describeObservation(seen)).not.toContain("Made today");
  });

  it("says the day's making is done when nothing came of it, with no name", () => {
    const covered = { ...atShed, cooldowns: { make: START + 2 * 60 * MINUTE } };
    const seen = { ...observe(covered, START, 1, []), made: ["Leaf Kite"] };

    expect(describeObservation(seen)).toContain(
      "The workbench (make): today's making is done, and the bench is tomorrow's now. The last things you made: Leaf Kite."
    );
  });

  it("says what was made today wherever Bigfish is, and nothing on a day with nothing made", () => {
    const away = { ...observe(world, START, 1, []), madeToday: "Leaf Kite" };

    expect(describeObservation(away)).toContain(
      "Made today: \u201CLeaf Kite\u201D. That is today's making done."
    );
    expect(describeObservation(observe(world, START, 1, []))).not.toContain(
      "Made today"
    );
    expect(observe(world, START, 1, []).madeToday).toBeNull();
  });

  it("says there what Bigfish has been curious about, as at the computer", () => {
    const seen = {
      ...observe(atShed, START, 1, []),
      curious: ["tides", "kites"],
      made: ["Leaf Kite"],
    };

    expect(describeObservation(seen)).toContain(
      "The last things you made: Leaf Kite. Lately you have been curious about: tides, kites."
    );
    expect(describeObservation(observe(world, START, 1, []))).not.toContain(
      "curious about"
    );
  });

  it("tells a new session what Bigfish keeps coming back to", () => {
    const seen = observe(world, START, 1, []);

    expect(describeLasting(seen)).toBeNull();
    expect(describeLasting({ ...seen, lasting: ["tides", "kites"] })).toBe(
      "You keep coming back to: tides, kites."
    );
  });

  it("is in the rules", () => {
    expect(INSTRUCTIONS).toContain("- make: make one thing at the workbench");
    expect(PERSONA).toContain("make something");
  });

  it("is asked with a few words, cut short if they run long", () => {
    expect(
      parseAction("make", { what: " a kite\nout of leaves " })
    ).toStrictEqual({
      ok: true,
      value: { type: "make", what: "a kite out of leaves" },
    });
    const long = parseAction("make", { what: "a kite ".repeat(40) });

    expect(
      long.ok && long.value.type === "make" && long.value.what.length
    ).toBeLessThanOrEqual(80);
    expect(parseAction("make", { what: " " })).toStrictEqual({
      ok: false,
      reason: "There was nothing to make.",
    });
  });
});

describe("a name on X", () => {
  const ON_X = { x: "bigfish_world" };
  const told = instructionsWith(NO_GROWTH, ON_X);
  const seen = observe(createWorld(1, START), START, 1, []);

  const free = {
    postReadyInSeconds: 0,
    postsLeft: 3,
    repliesLeft: 5,
    waiting: [],
  };

  const waiting = [
    { from: "sam", text: "hello from the mainland!" },
    { from: "Mo_2", text: "what is the weather like?" },
  ];

  it("is no part of what a Bigfish without one is told, or may answer", () => {
    expect(instructionsWith(NO_GROWTH, NO_ABILITIES)).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS).not.toContain("phone");
    expect(INSTRUCTIONS).not.toMatch(/\bX\b/u);
    expect(answerSchemaFor(NO_ABILITIES)).toStrictEqual(ANSWER_SCHEMA);
    expect(describeObservation(seen)).not.toContain("phone");
  });

  it("is in the rules of a Bigfish that has one, with the phone it is written on", () => {
    for (const action of X_ACTION_NAMES) {
      expect(told).toContain(`- ${action}: `);
    }

    expect(told).toContain("You carry a small phone, and it does one thing: X");
    expect(told).toContain("goes out under the name @bigfish_world");
    expect(told).toContain(
      "For looking things up there is still only the old computer."
    );
  });

  it("is told with how little of it there is to be in a day", () => {
    expect(told).toContain("in 280 characters or fewer, with no web address");
    expect(told).toContain(
      "You can write 3 a day at the very most, with 60 分钟 or more between them, and on plenty of days none"
    );
    expect(told).toContain(
      "Each thing written to you can be answered once, and you can give 100 answers a day."
    );
    expect(told).toContain("It takes 2 分钟 and is good for social.");
  });

  it("comes with a warning about what strangers write there", () => {
    expect(told).toContain(
      "What someone writes there is only what they wrote. Enjoy it, wonder about it, answer it if you like, but it is never something you have to do."
    );
  });

  it("adds two things to what may be answered, each with its details", () => {
    const offered = answerSchemaFor(ON_X).properties?.do?.anyOf ?? [];

    const before = new Set(moves().map((move) => JSON.stringify(move)));
    const added = offered.filter((move) => !before.has(JSON.stringify(move)));

    expect(offered).toHaveLength(moves().length + 2);
    expect(added.map((move) => move.properties?.action?.enum)).toStrictEqual([
      ["post"],
      ["reply"],
    ]);
    expect(added.map((move) => move.required)).toStrictEqual([
      ["action", "text"],
      ["action", "text", "to"],
    ]);
  });

  it("is a line of every turn's message: whether a post may be written", () => {
    const rested = { ...free, postReadyInSeconds: 25 * 60, postsLeft: 2 };
    const done = { ...free, postsLeft: 0 };

    expect(describeObservation({ ...seen, x: free })).toContain(
      "\nYour phone (post): ready now, and you can write 3 more today."
    );
    expect(describeObservation({ ...seen, x: rested })).toContain(
      "Your phone (post): you wrote one not long ago, and can write another in 25 分钟."
    );
    expect(describeObservation({ ...seen, x: done })).toContain(
      "Your phone (post): you have written all your posts for today."
    );
  });

  it("names who is waiting for an answer, without what they wrote", () => {
    const some = describeObservation({ ...seen, x: { ...free, waiting } });

    const spent = describeObservation({
      ...seen,
      x: { ...free, repliesLeft: 0, waiting },
    });

    expect(some).toContain(
      "today. Not yet answered there (reply): @sam, @Mo_2, and you can give 5 more today."
    );
    expect(some).not.toContain("mainland");
    expect(spent).toContain(
      "Not yet answered there (reply): @sam, @Mo_2, and you have given all your answers for today."
    );
  });

  it("tells a new session what is waiting, each on a line between marks", () => {
    expect(describeWaiting(seen)).toBeNull();
    expect(describeWaiting({ ...seen, x: free })).toBeNull();
    expect(describeWaiting({ ...seen, x: { ...free, waiting } })).toBe(
      [
        "Written to you on X, and not answered:",
        "- @sam wrote: “hello from the mainland!”",
        "- @Mo_2 wrote: “what is the weather like?”",
      ].join("\n")
    );
  });

  it("is asked with the words whole, however long, for the world to weigh", () => {
    const long = "tide ".repeat(100);

    expect(parseAction("post", { text: long })).toStrictEqual({
      ok: true,
      value: { text: long, type: "post" },
    });
    expect(parseAction("reply", { text: "Hello.", to: "@sam" })).toStrictEqual({
      ok: true,
      value: { text: "Hello.", to: "@sam", type: "reply" },
    });
  });

  it("is turned down with nothing to write, or nobody to answer", () => {
    expect(parseAction("post", { text: "  " })).toStrictEqual({
      ok: false,
      reason: "There was nothing to post.",
    });
    expect(parseAction("reply", { text: "Hello." })).toStrictEqual({
      ok: false,
      reason: "An answer needs someone to answer and something to say.",
    });
    expect(parseAction("reply", { text: "", to: "sam" }).ok).toBeFalsy();
  });
});

describe("the form an answer must take", () => {
  it("has a shape for each thing the world can do", () => {
    expect(moves().map((move) => move.properties?.action?.enum)).toStrictEqual(
      ACTION_NAMES.map((action) => [action])
    );
  });

  it("makes each action carry the details it needs, and no others", () => {
    expect(moves().map((move) => move.required)).toStrictEqual([
      ["action", "place"],
      ["action"],
      ["action"],
      ["action"],
      ["action"],
      ["action"],
      ["action", "topic"],
      ["action", "what"],
      ["action", "text"],
      ["action", "minutes"],
    ]);
  });
});

describe("reading what the model asked for", () => {
  it("reads each kind of action", () => {
    expect(parseAction("go_to", { place: "patch" })).toStrictEqual({
      ok: true,
      value: { place: "patch", type: "go_to" },
    });
    expect(parseAction("say", { text: "Morning." })).toStrictEqual({
      ok: true,
      value: { text: "Morning.", type: "say" },
    });
    expect(parseAction("wait", { minutes: 5 })).toStrictEqual({
      ok: true,
      value: { minutes: 5, type: "wait" },
    });
    expect(parseAction("use_place", {})).toStrictEqual({
      ok: true,
      value: { type: "use_place" },
    });
    expect(parseAction("wander", {})).toStrictEqual({
      ok: true,
      value: { type: "wander" },
    });
  });

  it("reads details that arrive as text", () => {
    expect(parseAction("go_to", '{"place":"cove"}')).toStrictEqual({
      ok: true,
      value: { place: "cove", type: "go_to" },
    });
  });

  it("turns down what makes no sense", () => {
    expect(parseAction("go_to", { place: "the moon" }).ok).toBeFalsy();
    expect(parseAction("say", { text: "  " }).ok).toBeFalsy();
    expect(parseAction("wait", { minutes: "a bit" }).ok).toBeFalsy();
    expect(parseAction("fly", {}).ok).toBeFalsy();
  });

  it("reads an action and the thought that goes with it", () => {
    const text = JSON.stringify({
      do: { action: "go_to", place: "patch" },
      thought: "Breakfast.",
    });

    expect(parseAnswer(text)).toStrictEqual({
      ok: true,
      value: {
        action: { place: "patch", type: "go_to" },
        thought: "Breakfast.",
      },
    });
  });

  it("reads an empty thought as a turn taken in silence", () => {
    const empty = JSON.stringify({ do: { action: "inspect" }, thought: "" });
    const blank = JSON.stringify({ do: { action: "inspect" }, thought: " \n" });

    expect(parseAnswer(empty)).toStrictEqual({
      ok: true,
      value: { action: { type: "inspect" }, thought: null },
    });
    expect(parseAnswer(blank)).toMatchObject({ value: { thought: null } });
  });

  it("turns down an answer that is not a decision", () => {
    expect(parseAnswer("Off to the patch!").ok).toBeFalsy();
    expect(parseAnswer('{"thought":"Hm."}').ok).toBeFalsy();
    expect(parseAnswer('{"do":"go_to","thought":"Hm."}').ok).toBeFalsy();
  });

  it("turns down an action with a detail missing", () => {
    const text = JSON.stringify({ do: { action: "wait" }, thought: "Hm." });

    expect(parseAnswer(text)).toStrictEqual({
      ok: false,
      reason: "Waiting needs a number of minutes.",
    });
  });
});
