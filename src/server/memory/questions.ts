import { subjectsOf } from "./words.ts";

/**
 * What Bigfish wonders about, and the rules by which a passing question turns
 * into something Bigfish carries, then something Bigfish has a view on, then a
 * view that has settled. While Bigfish sleeps a model says which questions
 * Bigfish asked that day and which it came back to. It only says: this code
 * decides what becomes of them, so that nothing settles quickly and nothing
 * settles that the days did not bear out.
 *
 * Nothing here writes a question or a view. Each is Bigfish's own, taken from
 * what Bigfish thought. Everything is a plain function of what it is given,
 * and days are Bigfish's own days.
 */

/**
 * How far along a question is. A passing one was asked once. A carried one
 * came back on another day. A leaning one has a view, which is being tried
 * against the days. A settled one has a view that stood.
 */
export type Stage = "passing" | "carried" | "leaning" | "settled";

export interface Question {
  id: string;
  /** The question, as Bigfish asked it. */
  text: string;
  stage: Stage;
  /** The day it was first asked. */
  askedOn: number;
  /** The last day it was on Bigfish's mind. It lapses from then. */
  lastOn: number;
  /** On how many days it has been on Bigfish's mind. */
  days: number;
  /** On how many of them Bigfish did something about it. */
  deeds: number;
  /** What Bigfish has come to think about it, once Bigfish thinks anything. */
  view: string | null;
  /** The day Bigfish came to think so. */
  viewOn: number | null;
  /** On how many days since then something has borne the view out. */
  borne: number;
  /** How many times since then something has cut against it. */
  against: number;
}

export interface QuestionState {
  questions: Question[];
  /** How many questions have ever been kept, for naming new ones. */
  made: number;
  /** The last day a view settled. */
  settledOn: number | null;
  /** What has already been brought up today, so that it is not told twice. */
  told: { day: number; ids: string[] };
}

export const emptyQuestions = (): QuestionState => ({
  made: 0,
  questions: [],
  settledOn: null,
  told: { day: 0, ids: [] },
});

/** How many new questions one night can take in. */
export const QUESTIONS_PER_SLEEP = 2;

/** How many passing questions are kept, and for how many days unvisited. */
export const PASSING_SLOTS = 8;
export const PASSING_DAYS = 3;

/** How many questions Bigfish carries at once, with a view or without. */
export const CARRIED_SLOTS = 6;

/** A carried question is let go after this many days off Bigfish's mind. */
export const LAPSE_DAYS = 14;

/** A question takes a view once it has been on Bigfish's mind this many days. */
export const DAYS_TO_LEAN = 3;

/** A view settles once it has stood this many nights and been borne out. */
export const NIGHTS_TO_SETTLE = 5;
export const BORNE_TO_SETTLE = 2;

/** No more than one view settles in this many days. */
export const SETTLE_EVERY_DAYS = 14;

/** How many settled views there is room for. With no room, the oldest goes. */
export const SETTLED_SLOTS = 4;

/** A settled view is unsettled once this much has cut against it. */
export const AGAINST_TO_UNSETTLE = 2;

/** How many questions are brought back to Bigfish's mind in one day. */
export const TOLD_PER_DAY = 6;

export const QUESTION_MAX_LENGTH = { question: 140, view: 140 } as const;

/** A question Bigfish came back to, as a sleep reports it. */
export interface Returned {
  id: string;
  /** Whether Bigfish did something about it today. */
  did: boolean;
  /** What Bigfish now thinks about it, if the day showed that. */
  view: string | null;
  /** Whether the day bore out the view Bigfish had, or cut against it. */
  bears: "out" | "against" | null;
}

/** What a sleep says of Bigfish's wondering. Any of it may be turned down. */
export interface Musing {
  /** Questions Bigfish asked today, in Bigfish's words. */
  asked: string[];
  returned: Returned[];
}

export const NO_MUSING: Musing = { asked: [], returned: [] };

/** What became of one thing a sleep said. */
export interface QuestionVerdict {
  text: string;
  kept: boolean;
  why: string;
}

export interface Reflected {
  state: QuestionState;
  verdicts: QuestionVerdict[];
}

const tidy = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

/** Words a question is asked with, which say nothing of what it is about. */
const ASKING = new Set([
  "know",
  "maybe",
  "mean",
  "think",
  "whether",
  "why",
  "wonder",
  "wondering",
]);

/** What a question is about: its subjects, less the words it is asked with. */
export const aboutOf = (text: string): string[] =>
  subjectsOf(text).filter((word) => !ASKING.has(word));

/** Whether a question is one already kept, asked again in other words. */
const isSame = (first: string, second: string): boolean => {
  if (tidy(first).toLowerCase() === tidy(second).toLowerCase()) {
    return true;
  }

  const one = aboutOf(first);
  const other = aboutOf(second);
  const [fewer, more] = one.length < other.length ? [one, other] : [other, one];

  return fewer.length >= 2 && fewer.every((word) => more.includes(word));
};

/** Whether anything Bigfish thought in a day was about a question at all. */
const cameUp = (text: string, grounds: ReadonlySet<string>): boolean => {
  const about = aboutOf(text);

  return about.length === 0 || about.some((word) => grounds.has(word));
};

const hasLapsed = (question: Question, day: number): boolean => {
  if (question.stage === "settled") {
    return false;
  }

  const away = day - question.lastOn;

  return away >= (question.stage === "passing" ? PASSING_DAYS : LAPSE_DAYS);
};

/** A question as it is after another day on Bigfish's mind. */
const visited = (question: Question, did: boolean, day: number): Question =>
  question.lastOn === day
    ? question
    : {
        ...question,
        days: question.days + 1,
        deeds: question.deeds + (did ? 1 : 0),
        lastOn: day,
      };

/** A question with its view dropped or changed, to be tried afresh. */
const startedAfresh = (
  question: Question,
  view: string | null,
  day: number
): Question =>
  view === null
    ? {
        ...question,
        against: 0,
        borne: 0,
        stage: "carried",
        view: null,
        viewOn: null,
      }
    : {
        ...question,
        against: 0,
        borne: 0,
        stage: "leaning",
        view,
        viewOn: day,
      };

/** A view as a sleep gave it, if it is one that can be kept. */
const usable = (view: string | null): string | null => {
  const text = tidy(view ?? "");

  return text !== "" && text.length <= QUESTION_MAX_LENGTH.view ? text : null;
};

/**
 * What a day does to what Bigfish thinks about a question. A first view is
 * taken only once the question has been lived with and acted on. After
 * that the view stands unless something cuts against it: a view that is
 * only being tried gives way at once, and a settled one takes more.
 */
const weighed = (
  question: Question,
  returned: Returned,
  day: number
): Question => {
  const view = usable(returned.view);

  if (question.view === null) {
    const ready =
      question.stage === "carried" &&
      question.days >= DAYS_TO_LEAN &&
      question.deeds >= 1;

    return ready && view !== null
      ? startedAfresh(question, view, day)
      : question;
  }

  if (returned.bears === "out") {
    return { ...question, borne: question.borne + 1 };
  }

  if (returned.bears !== "against") {
    return question;
  }

  const against = question.against + 1;

  return question.stage === "settled" && against < AGAINST_TO_UNSETTLE
    ? { ...question, against }
    : startedAfresh(question, view, day);
};

/** Whether a view has stood long enough, and been borne out, to settle. */
const hasStood = (question: Question, day: number): boolean =>
  question.stage === "leaning" &&
  question.viewOn !== null &&
  day - question.viewOn >= NIGHTS_TO_SETTLE &&
  question.borne >= BORNE_TO_SETTLE &&
  question.against === 0;

/** The questions as a night leaves them, and the last day a view settled. */
interface Settling {
  questions: Question[];
  settledOn: number | null;
}

/** The questions with the longest-standing view settled, if one is due. */
const settle = (
  questions: readonly Question[],
  settledOn: number | null,
  day: number
): Settling => {
  const due = settledOn === null || day - settledOn >= SETTLE_EVERY_DAYS;

  const [first] = questions
    .filter((question) => hasStood(question, day))
    .toSorted((one, other) => (one.viewOn ?? 0) - (other.viewOn ?? 0));

  if (!due || first === undefined) {
    return { questions: [...questions], settledOn };
  }

  return {
    questions: questions.map((question) =>
      question.id === first.id ? { ...question, stage: "settled" } : question
    ),
    settledOn: day,
  };
};

/** The most recent of some questions, by a day each one has. */
const latest = (
  questions: readonly Question[],
  room: number,
  dayOf: (question: Question) => number
): Question[] =>
  questions
    .toSorted((one, other) => dayOf(other) - dayOf(one))
    .slice(0, Math.max(0, room));

/**
 * Keeps as many questions of each kind as there is room for. A question
 * with a view is kept before one without, and otherwise the ones longest
 * off Bigfish's mind go first.
 */
const fitted = (questions: readonly Question[]): Question[] => {
  const at = (stage: Stage): Question[] =>
    questions.filter((question) => question.stage === stage);

  const leaning = latest(at("leaning"), CARRIED_SLOTS, (one) => one.lastOn);

  const kept = new Set(
    [
      ...latest(at("passing"), PASSING_SLOTS, (one) => one.lastOn),
      ...leaning,
      ...latest(
        at("carried"),
        CARRIED_SLOTS - leaning.length,
        (one) => one.lastOn
      ),
      ...latest(at("settled"), SETTLED_SLOTS, (one) => one.viewOn ?? 0),
    ].map((question) => question.id)
  );

  return questions.filter((question) => kept.has(question.id));
};

/** The questions with one of them changed for another. */
const swapped = (questions: readonly Question[], next: Question): Question[] =>
  questions.map((question) => (question.id === next.id ? next : question));

/** Why a question a sleep said Bigfish asked cannot be kept, if it cannot. */
const whyNot = (
  text: string,
  index: number,
  grounds: ReadonlySet<string>
): string | null => {
  if (index >= QUESTIONS_PER_SLEEP) {
    return "That was more than one night can take in.";
  }

  if (text.length > QUESTION_MAX_LENGTH.question || !text.endsWith("?")) {
    return "It was too long, or was not a question.";
  }

  return cameUp(text, grounds)
    ? null
    : "Nothing Bigfish thought today was about it.";
};

/**
 * Applies what a sleep said of Bigfish's wondering, by the rules. `thoughts`
 * is everything Bigfish thought that day: a question none of it touched on is
 * not one Bigfish asked or came back to, whatever the sleep says.
 */
export const reflect = (
  state: QuestionState,
  musing: Musing,
  day: number,
  thoughts: string
): Reflected => {
  const grounds = new Set(subjectsOf(thoughts));
  const verdicts: QuestionVerdict[] = [];
  const seen = new Set<string>();
  let { made } = state;
  let questions = [...state.questions];

  for (const returned of musing.returned) {
    const kept = questions.find((question) => question.id === returned.id);

    if (kept !== undefined && !seen.has(kept.id)) {
      seen.add(kept.id);

      const came = cameUp(kept.text, grounds);

      if (came) {
        questions = swapped(
          questions,
          weighed(visited(kept, returned.did, day), returned, day)
        );
      }

      verdicts.push({
        kept: came,
        text: kept.text,
        why: came
          ? "It was on Bigfish's mind again."
          : "Nothing Bigfish thought today was about it.",
      });
    }
  }

  for (const [index, asked] of musing.asked.entries()) {
    const text = tidy(asked);
    const why = whyNot(text, index, grounds);
    const before = questions.find((question) => isSame(question.text, text));

    if (why === null && before !== undefined) {
      questions = swapped(questions, visited(before, false, day));
    } else if (why === null) {
      made += 1;
      questions.push({
        against: 0,
        askedOn: day,
        borne: 0,
        days: 1,
        deeds: 0,
        id: `q${made}`,
        lastOn: day,
        stage: "passing",
        text,
        view: null,
        viewOn: null,
      });
    }

    verdicts.push({
      kept: why === null,
      text,
      why:
        why ??
        (before === undefined
          ? "Kept as a passing question."
          : "Bigfish has wondered that before."),
    });
  }

  // A question long off Bigfish's mind is let go. That is decided once the
  // day's own returns are counted, so one Bigfish came back to on the very
  // day it was due to go stays.
  const still = questions.filter((question) => !hasLapsed(question, day));

  // A question that came back on another day is one Bigfish carries.
  const carried = still.map((question): Question =>
    question.stage === "passing" && question.days >= 2
      ? { ...question, stage: "carried" }
      : question
  );

  const settled = settle(carried, state.settledOn, day);

  return {
    state: {
      ...state,
      made,
      questions: fitted(settled.questions),
      settledOn: settled.settledOn,
    },
    verdicts,
  };
};

/** One question brought back to mind, and the state once it has been. */
export interface BroughtUp {
  state: QuestionState;
  question: Question | null;
}

/**
 * The one question, if any, that this moment brings back to Bigfish's mind.
 * One that what is going on has to do with comes first. Failing that, and
 * only when things are quiet, it is the one Bigfish carries that has been
 * longest off Bigfish's mind. Each comes up once a day at most, and a settled
 * view is not a question any more.
 */
export const bringUp = (
  state: QuestionState,
  cue: string,
  quiet: boolean,
  day: number
): BroughtUp => {
  const told = state.told.day === day ? state.told.ids : [];

  if (told.length >= TOLD_PER_DAY) {
    return { question: null, state };
  }

  const open = state.questions.filter(
    (question) => question.stage !== "settled" && !told.includes(question.id)
  );

  const about = new Set(subjectsOf(cue));

  const [idle] = open
    .filter((question) => question.stage !== "passing")
    .toSorted((one, other) => one.lastOn - other.lastOn);

  const question =
    open.find((one) => aboutOf(one.text).some((word) => about.has(word))) ??
    (quiet ? idle : undefined);

  if (question === undefined) {
    return { question: null, state };
  }

  return {
    question,
    state: { ...state, told: { day, ids: [...told, question.id] } },
  };
};

/** The questions Bigfish carries, the ones most lately on Bigfish's mind first. */
export const carriedOf = (state: QuestionState): Question[] =>
  state.questions
    .filter(
      (question) => question.stage === "carried" || question.stage === "leaning"
    )
    .toSorted((one, other) => other.lastOn - one.lastOn);

/** The views that have settled, the longest held first. */
export const settledOf = (state: QuestionState): Question[] =>
  state.questions
    .filter((question) => question.stage === "settled")
    .toSorted((one, other) => (one.viewOn ?? 0) - (other.viewOn ?? 0));
