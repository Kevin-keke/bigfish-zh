import { describe, expect, it } from "bun:test";

import type {
  Musing,
  Question,
  QuestionState,
  Returned,
} from "../../src/server/memory/questions.ts";
import {
  AGAINST_TO_UNSETTLE,
  BORNE_TO_SETTLE,
  CARRIED_SLOTS,
  DAYS_TO_LEAN,
  LAPSE_DAYS,
  NIGHTS_TO_SETTLE,
  PASSING_DAYS,
  SETTLED_SLOTS,
  SETTLE_EVERY_DAYS,
  TOLD_PER_DAY,
  aboutOf,
  bringUp,
  carriedOf,
  emptyQuestions,
  reflect,
  settledOf,
} from "../../src/server/memory/questions.ts";

const FERRY = "Where does the ferry go at night?";
const FROGS = "Why do the frogs stay up so late?";

/** Thoughts that touch on the ferry, and on the frogs. */
const OF_FERRY = "The ferry left again. I watched it out of sight.";
const OF_FROGS = "The frogs were still up when I went by.";

const asking = (...asked: string[]): Musing => ({ asked, returned: [] });

const back = (id: string, more: Partial<Returned> = {}): Musing => ({
  asked: [],
  returned: [{ bears: null, did: false, id, view: null, ...more }],
});

const only = (state: QuestionState): Question => {
  const [question] = state.questions;

  if (question === undefined) {
    throw new Error("No question was kept.");
  }

  return question;
};

/** The ferry question, asked on day 1. */
const asked = reflect(emptyQuestions(), asking(FERRY), 1, OF_FERRY).state;

/** Runs some nights on which the question comes back, one a day. */
const returning = (
  state: QuestionState,
  days: readonly number[],
  more: Partial<Returned> = {}
): QuestionState => {
  let next = state;

  for (const day of days) {
    next = reflect(next, back("q1", more), day, OF_FERRY).state;
  }

  return next;
};

/** The ferry question with a view taken on day 4. */
const leaning = returning(returning(asked, [2, 3], { did: true }), [4], {
  view: "It ties up somewhere and sleeps.",
});

/** A question Bigfish carries, last on its mind on day 2, changed as given. */
const kept = (id: string, more: Partial<Question> = {}): Question => ({
  against: 0,
  askedOn: 1,
  borne: 0,
  days: 2,
  deeds: 0,
  id,
  lastOn: 2,
  stage: "carried",
  text: FERRY,
  view: null,
  viewOn: null,
  ...more,
});

/** What Bigfish wonders, when it is these questions and no others. */
const wondering = (...questions: Question[]): QuestionState => ({
  ...emptyQuestions(),
  made: questions.length,
  questions,
});

const idsOf = (questions: readonly Question[]): string[] =>
  questions.map((question) => question.id);

describe("a question Bigfish asked", () => {
  it("is kept as a passing question, in Bigfish's words", () => {
    expect(only(asked)).toMatchObject({
      askedOn: 1,
      days: 1,
      id: "q1",
      stage: "passing",
      text: FERRY,
      view: null,
    });
  });

  it("is not kept if nothing Bigfish thought that day was about it", () => {
    const night = reflect(emptyQuestions(), asking(FERRY), 1, OF_FROGS);

    expect(night.state.questions).toStrictEqual([]);
    expect(night.verdicts).toStrictEqual([
      {
        kept: false,
        text: FERRY,
        why: "Nothing Bigfish thought today was about it.",
      },
    ]);
  });

  it("has to be a question, and a short one", () => {
    const night = reflect(
      emptyQuestions(),
      asking(
        "The ferry goes somewhere.",
        `Does the ferry ${"go ".repeat(60)}?`
      ),
      1,
      OF_FERRY
    );

    expect(night.state.questions).toStrictEqual([]);
    expect(night.verdicts.map((verdict) => verdict.kept)).toStrictEqual([
      false,
      false,
    ]);
  });

  it("is one of two a night at the most", () => {
    const night = reflect(
      emptyQuestions(),
      asking(FERRY, FROGS, "Who paints the ferry?"),
      1,
      `${OF_FERRY} ${OF_FROGS}`
    );

    expect(night.state.questions.map((question) => question.id)).toStrictEqual([
      "q1",
      "q2",
    ]);
    expect(night.verdicts.at(-1)?.kept).toBeFalsy();
  });

  it("is let go if it does not come back within a few days", () => {
    const quiet = { asked: [], returned: [] };
    const still = reflect(asked, quiet, PASSING_DAYS, "").state;
    const gone = reflect(asked, quiet, 1 + PASSING_DAYS, "").state;

    expect(still.questions).toHaveLength(1);
    expect(gone.questions).toStrictEqual([]);
  });

  it("stays if Bigfish comes back to it on the very day it was due to go", () => {
    const passing = returning(asked, [1 + PASSING_DAYS]);
    const carried = returning(returning(asked, [2]), [2 + LAPSE_DAYS]);

    expect(passing.questions.map((one) => one.lastOn)).toStrictEqual([
      1 + PASSING_DAYS,
    ]);
    expect(carried.questions.map((one) => one.lastOn)).toStrictEqual([
      2 + LAPSE_DAYS,
    ]);
  });

  it("is kept once when a night gives it twice over", () => {
    const night = reflect(
      emptyQuestions(),
      asking(FERRY, `  ${FERRY.toUpperCase()}`),
      1,
      OF_FERRY
    );

    expect(night.state.questions).toHaveLength(1);
    expect(only(night.state)).toMatchObject({
      days: 1,
      stage: "passing",
      text: FERRY,
    });
    expect(night.verdicts.map((verdict) => verdict.why)).toStrictEqual([
      "Kept as a passing question.",
      "Bigfish has wondered that before.",
    ]);
  });

  it("is about what it names, not the words it is asked with", () => {
    expect(aboutOf(FERRY)).toStrictEqual(["ferry", "night"]);
    expect(aboutOf("I wonder why?")).toStrictEqual([]);
  });
});

describe("a question that comes back", () => {
  it("is carried once it is on Bigfish's mind on a second day", () => {
    const carried = returning(asked, [2]);

    expect(only(carried)).toMatchObject({
      days: 2,
      lastOn: 2,
      stage: "carried",
    });
    expect(carriedOf(carried)).toHaveLength(1);
  });

  it("does not count twice in one day", () => {
    const twice = reflect(
      asked,
      {
        asked: [],
        returned: [
          { bears: null, did: true, id: "q1", view: null },
          { bears: null, did: true, id: "q1", view: null },
        ],
      },
      2,
      OF_FERRY
    ).state;

    expect(only(twice)).toMatchObject({ days: 2, deeds: 1 });
  });

  it("does not count on a day Bigfish's thoughts never touched it", () => {
    const night = reflect(asked, back("q1"), 2, OF_FROGS);

    expect(only(night.state)).toMatchObject({ days: 1, stage: "passing" });
    expect(night.verdicts[0]?.kept).toBeFalsy();
  });

  it("counts as coming back when it is asked again in other words", () => {
    const again = reflect(
      asked,
      asking("At night, where is it the ferry goes?"),
      2,
      OF_FERRY
    );

    expect(again.state.questions).toHaveLength(1);
    expect(only(again.state)).toMatchObject({ days: 2, stage: "carried" });
    expect(again.verdicts[0]?.why).toBe("Bigfish has wondered that before.");
  });

  it("is let go after a long while off Bigfish's mind", () => {
    const carried = returning(asked, [2]);
    const quiet = { asked: [], returned: [] };

    expect(
      reflect(carried, quiet, 1 + LAPSE_DAYS, "").state.questions
    ).toHaveLength(1);
    expect(
      reflect(carried, quiet, 2 + LAPSE_DAYS, "").state.questions
    ).toStrictEqual([]);
  });

  it("is let go before one with a view, when there are too many", () => {
    const viewed = Array.from({ length: CARRIED_SLOTS }, (_, index) =>
      kept(`q${index + 1}`, { stage: "leaning", view: "A view.", viewOn: 2 })
    );

    // The one without a view was on Bigfish's mind more lately than the rest.
    const state = wondering(...viewed, kept("q9", { lastOn: 3 }));
    const night = reflect(state, asking(), 4, "").state;

    expect(idsOf(carriedOf(night)).toSorted()).toStrictEqual(
      idsOf(viewed).toSorted()
    );
  });

  it("makes room, when there are too many, by letting the oldest go", () => {
    let state = emptyQuestions();

    for (let day = 1; day <= CARRIED_SLOTS + 2; day += 1) {
      const text = `Why is thing${"x".repeat(day)} about?`;
      const thoughts = `thing${"x".repeat(day)}`;
      ({ state } = reflect(state, asking(text), day, thoughts));
      ({ state } = reflect(state, back(`q${day}`), day + 1, thoughts));
    }

    expect(carriedOf(state)).toHaveLength(CARRIED_SLOTS);
    expect(carriedOf(state).map((question) => question.id)).not.toContain("q1");
  });
});

describe("what Bigfish comes to think", () => {
  it("is not taken up before the question has been lived with and acted on", () => {
    const view = { view: "It ties up somewhere and sleeps." };
    const early = returning(asked, [2], { did: true, ...view });
    const idle = returning(asked, [2, 3, 4], view);

    expect(DAYS_TO_LEAN).toBe(3);
    expect(only(early)).toMatchObject({ stage: "carried", view: null });
    expect(only(idle)).toMatchObject({
      deeds: 0,
      stage: "carried",
      view: null,
    });
  });

  it("is taken up once it has, as a view still to be tried", () => {
    expect(only(leaning)).toMatchObject({
      against: 0,
      borne: 0,
      stage: "leaning",
      view: "It ties up somewhere and sleeps.",
      viewOn: 4,
    });
  });

  it("stands as it was put, however it is put again", () => {
    const reworded = returning(leaning, [5], { view: "It sleeps, tied up." });

    expect(only(reworded)).toMatchObject({
      view: "It ties up somewhere and sleeps.",
      viewOn: 4,
    });
  });

  it("gives way when something cuts against it, to a new view or to none", () => {
    const dropped = returning(leaning, [5], { bears: "against" });

    const changed = returning(leaning, [5], {
      bears: "against",
      view: "It goes on to another island.",
    });

    expect(only(dropped)).toMatchObject({ stage: "carried", view: null });
    expect(only(changed)).toMatchObject({
      borne: 0,
      stage: "leaning",
      view: "It goes on to another island.",
      viewOn: 5,
    });
  });
});

describe("a view that settles", () => {
  const borne = returning(leaning, [5, 6], { bears: "out" });

  it("has to stand for some nights, and be borne out on two days", () => {
    const soon = returning(borne, [4 + NIGHTS_TO_SETTLE - 1]);
    const stood = returning(borne, [4 + NIGHTS_TO_SETTLE]);
    const unproven = returning(leaning, [4 + NIGHTS_TO_SETTLE]);

    expect(only(soon).stage).toBe("leaning");
    expect(only(unproven).stage).toBe("leaning");
    expect(only(stood).stage).toBe("settled");
    expect(stood.settledOn).toBe(4 + NIGHTS_TO_SETTLE);
    expect(settledOf(stood).map((question) => question.view)).toStrictEqual([
      "It ties up somewhere and sleeps.",
    ]);
  });

  it("is the one Bigfish has held longest, when two have stood", () => {
    const stood = { borne: BORNE_TO_SETTLE, stage: "leaning" as const };
    const day = 4 + NIGHTS_TO_SETTLE;

    const state = wondering(
      kept("q1", { ...stood, view: "The tide brings it.", viewOn: 4 }),
      kept("q2", { ...stood, view: "It sleeps by day.", viewOn: 2 })
    );

    const night = reflect(state, asking(), day, "").state;

    expect(idsOf(settledOf(night))).toStrictEqual(["q2"]);
    expect(idsOf(carriedOf(night))).toStrictEqual(["q1"]);
    expect(night.settledOn).toBe(day);
  });

  it("is one of only so many, the longest held first, and the oldest goes", () => {
    // The first is the newest view of them, and the last the oldest.
    const settled = Array.from({ length: SETTLED_SLOTS + 1 }, (_, index) =>
      kept(`q${index + 1}`, {
        stage: "settled",
        view: "A view.",
        viewOn: 10 - index,
      })
    );

    const night = reflect(wondering(...settled), asking(), 40, "").state;

    expect(SETTLED_SLOTS).toBe(4);
    expect(idsOf(settledOf(night))).toStrictEqual(["q4", "q3", "q2", "q1"]);
  });

  it("is one in a fortnight at the most", () => {
    const day = 4 + NIGHTS_TO_SETTLE;
    const recent = { ...borne, settledOn: day - SETTLE_EVERY_DAYS + 1 };
    const longAgo = { ...borne, settledOn: day - SETTLE_EVERY_DAYS };

    expect(only(returning(recent, [day])).stage).toBe("leaning");
    expect(only(returning(longAgo, [day])).stage).toBe("settled");
  });

  it("does not lapse, and takes more than one knock to unsettle", () => {
    const settled = returning(borne, [4 + NIGHTS_TO_SETTLE]);
    const later = 40 + LAPSE_DAYS;
    const once = returning(settled, [later], { bears: "against" });
    const twice = returning(once, [later + 1], { bears: "against" });

    expect(AGAINST_TO_UNSETTLE).toBe(2);
    expect(only(once)).toMatchObject({ against: 1, stage: "settled" });
    expect(only(twice)).toMatchObject({ stage: "carried", view: null });
  });
});

describe("bringing a question back to mind", () => {
  const carried = returning(asked, [2]);

  const two = reflect(carried, asking(FROGS), 3, OF_FROGS).state;

  it("brings up one that what is going on has to do with", () => {
    const brought = bringUp(
      two,
      "the Hollow. nap. The frogs are out.",
      false,
      4
    );

    expect(brought.question?.text).toBe(FROGS);
    expect(brought.state.told).toStrictEqual({ day: 4, ids: ["q2"] });
  });

  it("brings up one Bigfish carries when things are quiet, and only then", () => {
    const busy = bringUp(two, "the Lookout. gaze. clear", false, 4);
    const quiet = bringUp(two, "the Lookout. gaze. clear", true, 4);

    expect(busy.question).toBeNull();
    expect(busy.state).toBe(two);
    expect(quiet.question?.text).toBe(FERRY);
  });

  it("brings up the one longest off Bigfish's mind, when it carries several", () => {
    const state = wondering(
      kept("q1", { lastOn: 5 }),
      kept("q2", { lastOn: 3, text: FROGS }),
      kept("q3", { lastOn: 4 })
    );

    const brought = bringUp(state, "the Lookout. gaze. clear", true, 6);

    expect(brought.question?.id).toBe("q2");
    expect(brought.state.told).toStrictEqual({ day: 6, ids: ["q2"] });
  });

  it("brings each one up once a day at the most", () => {
    const first = bringUp(two, "the Lookout. gaze. clear", true, 4);
    const second = bringUp(first.state, "the Lookout. gaze. clear", true, 4);
    const tomorrow = bringUp(first.state, "the Lookout. gaze. clear", true, 5);

    expect(second.question).toBeNull();
    expect(tomorrow.question?.text).toBe(FERRY);
  });

  it("stops for the day once enough have come up", () => {
    const full = {
      ...two,
      told: {
        day: 4,
        ids: Array.from({ length: TOLD_PER_DAY }, (_, index) => `x${index}`),
      },
    };

    expect(bringUp(full, "The frogs are out.", true, 4).question).toBeNull();
  });

  it("leaves a settled view alone: it is not a question any more", () => {
    const settled = returning(returning(leaning, [5, 6], { bears: "out" }), [
      4 + NIGHTS_TO_SETTLE,
    ]);

    expect(
      bringUp(settled, "The ferry came in.", true, 20).question
    ).toBeNull();
  });
});
