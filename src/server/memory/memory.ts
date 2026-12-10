import type { Musing, QuestionVerdict } from "./questions.ts";
import { pairsOf, subjectsOf } from "./words.ts";

/**
 * What Bigfish remembers, and the rules that decide what is kept. A model
 * proposes memories while Bigfish sleeps, but it is this code that says which
 * get in, so that memory stays small, keeps changing and cannot fill up with
 * one subject.
 *
 * Everything here is a plain function of what it is given. Days are Bigfish's
 * own days.
 */

/** Recent things, which fade in days, and lasting ones, which fade slowly. */
export type Tier = "short" | "long";

export interface Memory {
  id: string;
  tier: Tier;
  text: string;
  /** How firmly it was held on the day it was last touched, from 0 to 1. */
  strength: number;
  /** The day it was made. */
  madeOn: number;
  /** The day it was last made, rewritten or brought to mind. It fades from then. */
  touchedOn: number;
  /** On how many days it has come to mind. */
  recalls: number;
}

/** A line Bigfish has added: something learnt, or a way Bigfish has changed. */
export interface Note {
  id: string;
  text: string;
  madeOn: number;
}

export interface MemoryState {
  memories: Memory[];
  /** What Bigfish has worked out about how things are done. */
  skills: Note[];
  /** How Bigfish has changed, on top of the persona Bigfish began with. */
  traits: Note[];
  /** How many memories and notes have ever been made, for naming new ones. */
  made: number;
  /** What has already come to mind today, so that it is not told twice. */
  told: { day: number; ids: string[] };
}

export const emptyMemory = (): MemoryState => ({
  made: 0,
  memories: [],
  skills: [],
  told: { day: 0, ids: [] },
  traits: [],
});

/** How many memories of each kind there is room for. */
export const SLOTS: Record<Tier, number> = { long: 32, short: 16 };

/** How many of Bigfish's days it takes a memory to fade to half. */
const HALF_LIFE_DAYS: Record<Tier, number> = { long: 240, short: 12 };

/** How firmly a new memory is held. */
export const NEW_STRENGTH = 0.5;

/** How much firmer a memory gets on a day it comes to mind. */
const RECALL_BOOST = 0.15;

/** A memory fainter than this is forgotten at the next sleep. */
const FORGET_BELOW = 0.05;

/** A recent memory that has come to mind on this many days becomes a lasting one. */
export const LASTING_AFTER_RECALLS = 3;

/** One subject may be in this many memories, and one pair of subjects in this many. */
export const SUBJECT_CEILING = 4;
export const PAIR_CEILING = 2;

/** The most that one sleep may add or rewrite. */
export const MEMORIES_PER_SLEEP = 4;
export const SKILLS_PER_SLEEP = 1;

/** How many things learnt there is room for. The oldest goes first. */
export const SKILL_SLOTS = 6;

/** Bigfish may grow by this many traits beyond the persona, and no more. */
export const TRAIT_SLOTS = 2;

/** At least this many days must pass between one new trait and the next. */
export const TRAIT_EVERY_DAYS = 7;

/** The longest a memory, a thing learnt and a trait may be, in characters. */
export const MAX_LENGTH = { memory: 160, skill: 120, trait: 100 } as const;

/** How firmly a memory is held on a given day. */
export const strengthOn = (memory: Memory, day: number): number => {
  const days = Math.max(0, day - memory.touchedOn);

  return memory.strength * 0.5 ** (days / HALF_LIFE_DAYS[memory.tier]);
};

/** One line, with no space at either end and none doubled. */
const tidy = (text: string): string => text.replaceAll(/\s+/gu, " ").trim();

const sameText = (first: string, second: string): boolean =>
  first.toLowerCase() === second.toLowerCase();

/** The weakest of some memories on a day, or null if there are none. */
const weakestOf = (memories: readonly Memory[], day: number): Memory | null => {
  let weakest: Memory | null = null;

  for (const memory of memories) {
    if (
      weakest === null ||
      strengthOn(memory, day) < strengthOn(weakest, day)
    ) {
      weakest = memory;
    }
  }

  return weakest;
};

/** The memories that come to mind, and memory as it is once they have. */
export interface Recalled {
  state: MemoryState;
  memories: Memory[];
}

/**
 * Brings to mind the memories that share a subject with what is going on.
 * Coming to mind makes a memory firmer, once a day, and nothing comes to mind
 * twice in one day.
 */
export const recall = (
  state: MemoryState,
  cue: string,
  day: number,
  limit: number
): Recalled => {
  const told = state.told.day === day ? state.told.ids : [];
  const subjects = new Set(subjectsOf(cue));

  const matches: { memory: Memory; shared: number }[] = [];

  for (const memory of state.memories) {
    const shared = subjectsOf(memory.text).filter((subject) =>
      subjects.has(subject)
    ).length;

    if (shared > 0 && !told.includes(memory.id)) {
      matches.push({ memory, shared });
    }
  }

  const chosen = matches
    .toSorted(
      (first, second) =>
        second.shared - first.shared ||
        strengthOn(second.memory, day) - strengthOn(first.memory, day)
    )
    .slice(0, limit)
    .map(({ memory }) => memory);

  if (chosen.length === 0) {
    return { memories: [], state };
  }

  const ids = new Set(chosen.map((memory) => memory.id));

  const firmer = (memory: Memory): Memory =>
    ids.has(memory.id) && memory.touchedOn !== day
      ? {
          ...memory,
          recalls: memory.recalls + 1,
          strength: Math.min(1, strengthOn(memory, day) + RECALL_BOOST),
          touchedOn: day,
        }
      : memory;

  return {
    memories: chosen,
    state: {
      ...state,
      memories: state.memories.map(firmer),
      told: { day, ids: [...told, ...ids] },
    },
  };
};

/** The lasting memories Bigfish holds most firmly, firmest first. */
export const firmest = (
  state: MemoryState,
  day: number,
  limit: number
): Memory[] =>
  state.memories
    .filter((memory) => memory.tier === "long")
    .toSorted(
      (first, second) => strengthOn(second, day) - strengthOn(first, day)
    )
    .slice(0, limit);

/** A line a sleep proposes, which may be a rewrite of one that exists. */
export interface Proposed {
  text: string;
  /** The ID of the memory or note this replaces, if it replaces one. */
  revises: string | null;
}

/** What a sleep proposes. Any of it may be turned down. */
export interface Proposal {
  memories: Proposed[];
  skills: Proposed[];
  /** One way Bigfish has changed, if any. */
  trait: string | null;
  /** What Bigfish wondered about. The rules for it are in `questions.ts`. */
  musing?: Musing;
  /** What took Bigfish's interest. The rules for it are in `interests.ts`. */
  subjects?: string[];
}

/** What became of one proposed line. */
export interface Verdict {
  kind: "memory" | "skill" | "trait";
  text: string;
  kept: boolean;
  /** Why it was turned down, or what happened when it was kept. */
  why: string;
}

/** What a sleep did to memory. */
export interface Report {
  verdicts: Verdict[];
  /** Memories that had faded away, or were pushed out to make room. */
  forgotten: Memory[];
  /** The IDs of recent memories that became lasting ones. */
  lasting: string[];
  /** What became of what the sleep said Bigfish wondered about. */
  wondered?: QuestionVerdict[];
  /** The subjects the day was found to hold, which Bigfish's interests grew by. */
  subjects?: string[];
}

/** Memory as a sleep leaves it, and what the sleep did. */
export interface Consolidated {
  state: MemoryState;
  report: Report;
}

/** Memory part-way through a sleep, with a note of everything done to it. */
interface Night {
  day: number;
  memories: Memory[];
  made: number;
  forgotten: Memory[];
}

const forget = (night: Night, gone: readonly Memory[]): void => {
  const ids = new Set(gone.map((memory) => memory.id));
  night.memories = night.memories.filter((memory) => !ids.has(memory.id));
  night.forgotten.push(...gone);
};

/** Makes lasting memories of the recent ones that keep coming to mind. */
const settleIn = (night: Night): string[] => {
  const lasting: string[] = [];

  const ready = night.memories.filter(
    (memory) =>
      memory.tier === "short" && memory.recalls >= LASTING_AFTER_RECALLS
  );

  for (const memory of ready) {
    const held = night.memories.filter((other) => other.tier === "long");
    const weakest = weakestOf(held, night.day);
    const strength = strengthOn(memory, night.day);
    const full = held.length >= SLOTS.long;

    if (
      full &&
      weakest !== null &&
      strengthOn(weakest, night.day) >= strength
    ) {
      // There is no room, and nothing weaker to push out. Try another night.
    } else {
      if (full && weakest !== null) {
        forget(night, [weakest]);
      }

      night.memories = night.memories.map((other) =>
        other.id === memory.id
          ? { ...other, strength, tier: "long", touchedOn: night.day }
          : other
      );
      lasting.push(memory.id);
    }
  }

  return lasting;
};

/**
 * The memories that would have to go for one with these subjects to be kept:
 * the weakest holder of each subject, and of each pair of subjects, that is
 * already in as many memories as it may be.
 */
const crowdedOut = (
  night: Night,
  text: string,
  except: string | null
): Memory[] => {
  const others = night.memories
    .filter((memory) => memory.id !== except)
    .map((memory) => {
      const subjects = subjectsOf(memory.text);

      return {
        memory,
        pairs: new Set(pairsOf(subjects)),
        subjects: new Set(subjects),
      };
    });

  const subjects = subjectsOf(text);
  const out = new Map<string, Memory>();

  const check = (holders: Memory[], ceiling: number): void => {
    const weakest = weakestOf(holders, night.day);

    if (holders.length >= ceiling && weakest !== null) {
      out.set(weakest.id, weakest);
    }
  };

  for (const subject of subjects) {
    check(
      others
        .filter((other) => other.subjects.has(subject))
        .map((other) => other.memory),
      SUBJECT_CEILING
    );
  }

  for (const pair of pairsOf(subjects)) {
    check(
      others
        .filter((other) => other.pairs.has(pair))
        .map((other) => other.memory),
      PAIR_CEILING
    );
  }

  return [...out.values()];
};

/** Tries to keep one proposed memory, and says how it went. */
const keepMemory = (night: Night, proposed: Proposed): Verdict => {
  const text = tidy(proposed.text);

  const verdict = (kept: boolean, why: string): Verdict => ({
    kept,
    kind: "memory",
    text,
    why,
  });

  if (text === "") {
    return verdict(false, "There was nothing in it.");
  }

  if (text.length > MAX_LENGTH.memory) {
    return verdict(false, "It was too long.");
  }

  const revised =
    night.memories.find((memory) => memory.id === proposed.revises) ?? null;

  if (
    night.memories.some(
      (memory) => memory.id !== revised?.id && sameText(memory.text, text)
    )
  ) {
    return verdict(false, "Bigfish remembers that already.");
  }

  const strength = Math.max(
    NEW_STRENGTH,
    revised === null ? 0 : strengthOn(revised, night.day)
  );

  // A subject Bigfish already has plenty of memories about only gets another
  // by pushing a fainter one out.
  const crowded = crowdedOut(night, text, revised?.id ?? null);

  if (crowded.some((memory) => strengthOn(memory, night.day) >= strength)) {
    return verdict(false, "Bigfish has enough memories about that already.");
  }

  if (revised !== null) {
    forget(night, crowded);
    night.memories = night.memories.map((memory) =>
      memory.id === revised.id
        ? { ...memory, strength, text, touchedOn: night.day }
        : memory
    );

    return verdict(true, `It took the place of "${revised.text}"`);
  }

  // A new memory is a recent one, and needs a place among those.
  const recent = night.memories.filter(
    (memory) =>
      memory.tier === "short" && !crowded.some((gone) => gone.id === memory.id)
  );

  const weakest = weakestOf(recent, night.day);
  const full = recent.length >= SLOTS.short;

  if (full && weakest !== null && strengthOn(weakest, night.day) >= strength) {
    return verdict(
      false,
      "There was no room, and nothing fainter to let go of."
    );
  }

  forget(night, full && weakest !== null ? [...crowded, weakest] : crowded);
  night.made += 1;
  night.memories.push({
    id: `m${night.made}`,
    madeOn: night.day,
    recalls: 0,
    strength,
    text,
    tier: "short",
    touchedOn: night.day,
  });

  return verdict(true, "Kept as a new memory.");
};

/** The notes with one more among them, which may take the place of another. */
const withNote = (
  notes: readonly Note[],
  proposed: Proposed,
  note: Note,
  slots: number
): Note[] => {
  const revised = notes.some((other) => other.id === proposed.revises);

  const next = revised
    ? notes.map((other) => (other.id === proposed.revises ? note : other))
    : [...notes, note];

  // With no room left, the oldest goes.
  return next.slice(-slots);
};

/**
 * Applies what a sleep proposed, by the rules. It first lets go of what has
 * faded and makes lasting memories of the recent ones that keep coming to
 * mind, so the proposals compete with memory as it now stands.
 */
export const consolidate = (
  state: MemoryState,
  proposal: Proposal,
  day: number
): Consolidated => {
  const night: Night = {
    day,
    forgotten: [],
    made: state.made,
    memories: [...state.memories],
  };

  forget(
    night,
    night.memories.filter((memory) => strengthOn(memory, day) < FORGET_BELOW)
  );
  const lasting = settleIn(night);

  const verdicts: Verdict[] = [];

  for (const [index, proposed] of proposal.memories.entries()) {
    verdicts.push(
      index < MEMORIES_PER_SLEEP
        ? keepMemory(night, proposed)
        : {
            kept: false,
            kind: "memory",
            text: tidy(proposed.text),
            why: "That was more than one night can take in.",
          }
    );
  }

  let { skills, traits } = state;

  for (const [index, proposed] of proposal.skills.entries()) {
    const text = tidy(proposed.text);

    const fits =
      index < SKILLS_PER_SLEEP &&
      text !== "" &&
      text.length <= MAX_LENGTH.skill;

    if (fits) {
      night.made += 1;
      skills = withNote(
        skills,
        proposed,
        { id: `s${night.made}`, madeOn: day, text },
        SKILL_SLOTS
      );
    }

    verdicts.push({
      kept: fits,
      kind: "skill",
      text,
      why: fits
        ? "Kept as something learnt."
        : "It was empty, too long or one too many.",
    });
  }

  const trait = tidy(proposal.trait ?? "");

  if (trait !== "") {
    const latest = Math.max(...traits.map((note) => note.madeOn));
    const fits = trait.length <= MAX_LENGTH.trait;
    const due = traits.length === 0 || day - latest >= TRAIT_EVERY_DAYS;

    if (fits && due) {
      night.made += 1;
      traits = withNote(
        traits,
        { revises: null, text: trait },
        { id: `t${night.made}`, madeOn: day, text: trait },
        TRAIT_SLOTS
      );
    }

    let why = "Bigfish changed a little.";

    if (!fits) {
      why = "It was too long.";
    } else if (!due) {
      why = "Bigfish changed not long ago, and does not change that fast.";
    }

    verdicts.push({ kept: fits && due, kind: "trait", text: trait, why });
  }

  return {
    report: { forgotten: night.forgotten, lasting, verdicts },
    state: {
      ...state,
      made: night.made,
      memories: night.memories,
      skills,
      traits,
    },
  };
};
