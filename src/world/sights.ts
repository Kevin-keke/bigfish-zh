import { WATCH_COOLDOWN_SECONDS, WATCH_SECONDS } from "./activities.ts";
import type { AnimalKind } from "./animals.ts";
import { animalsAt, isAsleep } from "./animals.ts";
import { SECOND, dayPhase } from "./clock.ts";
import { areLampsComingOn, isDark } from "./daylight.ts";
import type { PlaceId } from "./map.ts";
import { PLACE_IDS } from "./map.ts";
import { moonAt } from "./moon.ts";
import { hash32, hashUnit } from "./random.ts";
import { tideAt } from "./tide.ts";
import { weatherAt } from "./weather.ts";

/**
 * What the other animals are seen getting up to while Bigfish sits with them.
 * The world never moves them and keeps nothing about them, so what there is
 * to see is worked out from who they are, where they live, the time and the
 * world's seed, like the weather.
 *
 * It is news about the animals, written plainly, for Bigfish to think about or
 * not. Bigfish sits with them many times a day, so there has to be a good deal
 * of it, and it has to belong to the moment: what a lot of frogs does in the
 * rain after dark is not what it does on a hot afternoon. A few things told
 * over and over would be all Bigfish ever knew of them.
 */

/**
 * When a thing might be seen: any time they are up, once they are asleep,
 * or at a time that has things of its own. Those are the weather that is
 * not clear, the ends of the day, the dark, a bright moon and each part of
 * the tide.
 */
export const WHENS = [
  "up",
  "asleep",
  "rain",
  "hot",
  "breezy",
  "early",
  "late",
  "dark",
  "moonlit",
  "high",
  "falling",
  "low",
  "rising",
] as const;

export type When = (typeof WHENS)[number];

/** A time that has things of its own to be seen. */
export type Occasion = Exclude<When, "up" | "asleep">;

/** What is written of some animals, by when it might be seen. */
type Told = Readonly<Partial<Record<When, readonly string[]>>>;

/**
 * What might be seen of each kind, wherever it lives. Nothing here leans on
 * what stands at a place. The two that sleep have nothing for the dark or
 * the moon, as they are down by then.
 */
const BY_KIND: Readonly<Record<AnimalKind, Told>> = {
  birds: {
    asleep: [
      "They were asleep, each on its own spot with its head tucked down.",
      "One opened an eye, shuffled a little and went back to sleep.",
      "The smallest one gave a single peep without waking.",
      "They slept on, fluffed up against the night.",
      "One had its head turned right round, with its beak pushed into the feathers of its back.",
      "One shifted from one foot to the other in its sleep.",
      "Two had ended up closer together than they started.",
    ],
    breezy: [
      "The wind caught one as it took off and set it down somewhere it had not meant to go.",
      "They all stood facing into the wind, with their feathers blown flat.",
      "One spread its wings and let the wind lift it a little way and put it back.",
    ],
    early: [
      "They were all singing at once, and no two of them the same song.",
      "One had sung from the moment it woke and had not stopped to eat.",
      "They had only just stirred, and each one stretched a wing and a leg together.",
    ],
    hot: [
      "They stood with their beaks open and their wings held a little away from their sides.",
      "Nobody sang, and nobody hopped further than it had to.",
      "One lay with a wing spread flat in the sun, and then turned and spread the other.",
    ],
    late: [
      "They were quieter than they are by day, and kept close to where they sleep.",
      "One sang a last few notes and left it at that.",
      "They pecked about quickly, as if there might not be another chance before morning.",
    ],
    rain: [
      "They stood about fluffed up, and the rain ran off them.",
      "One had a wash in a puddle, in the rain, and seemed pleased with it.",
      "The rain had brought the worms up, and they did well out of it.",
      "One shook itself so hard that it nearly went over.",
    ],
    up: [
      "They squabbled over one crumb, then all lost interest in it.",
      "One hopped right up close, had a look and hopped off again.",
      "They took off all at once and came straight back down.",
      "The smallest one sang the same three notes over and over.",
      "One puffed all its feathers out, shook, and for a moment looked twice the size.",
      "One pulled at a blade of grass until it gave, and sat down hard.",
      "Two stood side by side to preen, and neither looked at the other.",
      "One ran a few steps, stopped and tilted its head at the ground, again and again.",
      "One stood on one leg for a long while and then changed to the other.",
      "One found something worth eating and took it off to deal with alone.",
    ],
  },
  fish: {
    breezy: [
      "The wind chopped up the top of the water, and they were hard to follow.",
      "They rocked a little with each wave and held their places.",
      "A gust darkened the water, and they scattered and came back.",
    ],
    dark: [
      "They were hard to see in the dark: a movement under the water, and now and then a pale side.",
      "Something jumped, and by the time the splash had settled there was nothing to see.",
      "They swam slower than they do by day, and closer together.",
      "One turned on its side near the top and showed pale for a moment.",
      "Where one of them broke the top of the water it glimmered a little, and went dark again.",
      "They kept to one tight ring in the dark, nose to tail.",
    ],
    early: [
      "They were feeding at the top, and the water was full of small rings.",
      "The light was thin, and they were only dark backs in it.",
      "They swam faster than they do later in the day, and closer in.",
    ],
    hot: [
      "They hung in the water hardly moving a fin.",
      "The water was clear and still, and every one of them had a shadow on the sand.",
      "They swam slowly, and kept turning back to the deeper water.",
    ],
    late: [
      "They were only dark backs by now, moving under the last of the light.",
      "One jumped, and the splash was the brightest thing on the water.",
      "They had drawn closer together as the light went.",
    ],
    moonlit: [
      "The moon lay on the water, and they kept swimming through it and breaking it up.",
      "When they turned, the moon caught every silver one at once.",
      "One jumped through the moon's path on the water and left it rocking.",
    ],
    rain: [
      "The rain pocked the top of the water, and the fish kept a little deeper under it.",
      "One kept coming up to the rings the rain made, as if each might be food.",
      "The water was grey under the rain, and they showed only when they turned.",
    ],
    up: [
      "They all turned at once, as if one of them had given the word.",
      "One jumped clean out of the water and looked surprised to have done it.",
      "A little one came right up to the edge, had a look and shot off.",
      "They went round and round the same patch of nothing, quite content.",
      "A small one fell behind, noticed and raced to catch up.",
      "One swam the wrong way round, against all the rest, for one whole turn.",
      "One rose, took something off the top of the water and left a ring behind.",
      "They drifted for a while without swimming, all pointing the same way.",
      "One nosed along the bottom and blew a small cloud out of the sand.",
      "A school split in two round nothing at all, and joined up again.",
    ],
  },
  frogs: {
    breezy: [
      "They sat tight to the ground and let the wind go over them.",
      "One croak was carried off by the wind before the others could answer it.",
      "A gust turned a leaf over beside one of them, and it jumped the other way.",
    ],
    dark: [
      "They were in full voice, all of them at once, and it carried a long way.",
      "The chorus stopped dead, all at once, and started again a few breaths later.",
      "One called on a lower note than the rest and kept its own time.",
      "They croaked in a round, each one starting as the last one finished.",
      "Only their eyes showed in the dark, and now and then one of them blinked.",
      "One hopped off into the dark, and its croak came back from further away.",
      "The small ones kept up a quick high note, and the big one a slow low one under it.",
    ],
    early: [
      "They were quiet after the night, without a croak between them.",
      "One was still calling, on its own, as if the night had not ended.",
      "The first flies were about, and every frog was watching them.",
    ],
    hot: [
      "They had got themselves into the wettest places they could find, and stayed there.",
      "Nobody croaked. A throat moved now and then.",
      "One sat half buried in the mud with its eyes shut.",
    ],
    late: [
      "One started up and then another, tuning for the night.",
      "They were louder than they are by day, and getting louder.",
      "They had all turned to face the same way as the light went.",
    ],
    moonlit: [
      "The moon was bright on their wet backs.",
      "One sat in a patch of moonlight and croaked, at nothing or at the moon.",
      "Each of them had a small sharp shadow, and the shadows hopped when they did.",
    ],
    rain: [
      "The rain had them all croaking at once, as loud as they could go.",
      "They sat out in the open with the rain coming down on them, and looked glad of it.",
      "One hopped from puddle to puddle and sat a while in each.",
      "Every one of them was shining wet, and not one of them minded.",
    ],
    up: [
      "Two shared a stone and neither would budge.",
      "One croaked and the rest answered, a beat behind.",
      "The big one sat as still as a pebble, until it didn't.",
      "One missed a jump and looked about to see who had noticed.",
      "One caught a fly so fast that only the swallowing showed.",
      "One blinked one eye, and then the other.",
      "One puffed its throat right out, held it and let it go without a sound.",
      "Two faced each other and croaked by turns, louder each time, until one gave up.",
      "One walked where it could have hopped, slowly, one leg at a time.",
      "One wiped its face with a front foot, twice, and looked no different.",
    ],
  },
  rabbits: {
    asleep: [
      "They were asleep, each tucked down on its own spot.",
      "One ear twitched, and the rabbit under it slept on.",
      "One woke, had a look round and settled down again.",
      "They slept on without stirring, flat to the grass.",
      "One was running in its sleep, and its back feet kicked a little.",
      "One sighed, moved its chin on its paws and was still again.",
      "The smallest one had its nose pushed in under its own side.",
    ],
    breezy: [
      "The wind blew their fur the wrong way until they turned to face into it.",
      "Every gust had one of them sitting up to look.",
      "One chased a blown leaf a little way and gave it up.",
    ],
    early: [
      "They had not been up long, and each one had a long stretch, front legs first.",
      "The grass was wet, and one kept stopping to shake a paw.",
      "They ate fast and without looking up, as if they had been waiting all night.",
    ],
    hot: [
      "They lay stretched out full length, as flat as they could make themselves.",
      "One scraped the grass aside and lay with its belly on the bare earth.",
      "Nobody hopped anywhere. An ear turned now and then, and that was all.",
    ],
    late: [
      "They were eating their way slowly back towards the spots they sleep on.",
      "One by one they stopped eating and sat facing the last of the light.",
      "The smallest one was half asleep already, and still chewing.",
    ],
    rain: [
      "They went on eating in the rain, with their ears laid flat along their backs.",
      "One shook itself from nose to tail and was wet again in a moment.",
      "Each of them had hunched up small, with the rain running off its back.",
      "One sat up, looked at the sky for a while and went back to the grass.",
    ],
    up: [
      "One sat bolt upright the whole time, keeping an eye out.",
      "Two chased each other in circles and then forgot why.",
      "The smallest one fell asleep halfway through a mouthful.",
      "They all froze at once, then carried on as if nothing had happened.",
      "One washed its face with both paws, and then each ear in turn.",
      "One flopped over on its side with its back feet stuck out behind it.",
      "One thumped the ground once, and none of the others took any notice.",
      "Two sat nose to nose for a while and then went back to eating.",
      "One jumped straight up, twisted in the air and landed facing the other way.",
      "One came a few hops nearer, thought better of it and went back.",
    ],
  },
};

/**
 * What might be seen of one lot and no other, as it leans on where they
 * live: the patch of ground the scene gives them, how many of them it draws
 * there and what stands near by. A change to any of those belongs here too.
 * The tide is the Cove's, so what the fish do at each part of it is here.
 */
const BY_LOT: Readonly<Partial<Record<PlaceId, Told>>> = {
  cafe: {
    asleep: [
      "The five of them slept on the open ground off the corner of the Cafe, each a small round ball.",
      "One slept nearer the table than the rest, as if keeping its place.",
    ],
    up: [
      "One flew up to the table, walked the length of it and found nothing.",
      "Two of them wanted the same stool, though there are two stools.",
      "One perched on the edge of the parasol and looked down at the others.",
      "They went over the ground under the table bit by bit, and then went over it again.",
      "One sat on the sign with the cup on it and set it swinging.",
      "One kept looking up at the hatch, where the cake is.",
      "One landed on top of the chalkboard and stayed there a while.",
      "All five lined up along the edge of the table, and then all five left it.",
    ],
  },
  cove: {
    falling: [
      "They kept having to move out as the water left the sand.",
      "One stayed too long in a shallow place and had to wriggle to get out of it.",
      "They backed away down the beach a little at a time, facing the shore.",
    ],
    high: [
      "The water was well up the beach, and they swam over sand that is dry most of the day.",
      "They came in closer than usual, right up the beach with the water.",
      "One followed the edge of the water along the sand as far as it went.",
    ],
    low: [
      "The water was a long way down the sand, and the fish had gone down with it.",
      "They had less water to turn in, and went round in a tighter ring.",
      "The backs of the amber ones showed where the water was thinnest.",
    ],
    rising: [
      "Each small wave carried them a little further up the beach, and they let it.",
      "They kept nosing in over the sand the water had just covered.",
      "One ran in with a wave, further than the others dared, and back out with the next.",
    ],
    up: [
      "The silver ones and the amber ones passed through each other, and no two touched.",
      "One of the amber ones hung still in the water while the rest went round it.",
      "The silver ones flashed all together as they turned, like one bright thing.",
      "Two of the amber ones swam side by side for a long way.",
      "The amber ones kept low and the silver ones kept high, and neither looked at the other.",
      "A silver one jumped, and then two more, one after the other.",
      "They went out as far as the buoy, round it and back in.",
      "One went off to look at the boulders at the end of the beach and came back in a hurry.",
    ],
  },
  hollow: {
    up: [
      "One sat where the drips come down from a tea-tree and let them land on it.",
      "The three of them sat in the wet leaves, a hop apart, facing three different ways.",
      "One climbed onto a tea-tree root and sat there, looking over the others.",
      "One pushed in under the fallen leaves until only its eyes were out.",
      "One hopped out towards the camp, stopped where the damp ground ends and came back.",
      "One sat so long in one place that a leaf came down on its back and stayed there.",
      "Two of them wanted the same dip in the ground, and ended up sharing it.",
      "One sat on a strip of bark that had come off a tea-tree, as if it were a raft.",
    ],
  },
  lookout: {
    asleep: [
      "They slept on the top of the hill, each pressed down into the grass.",
      "One slept at the foot of the flag's post, hard up against it.",
    ],
    up: [
      "One sat on the top of the flag's post and looked at everything in turn.",
      "They hopped along the edge of the hilltop, where the ground starts to drop.",
      "One flew a short loop out over the slope and landed where it had started.",
      "Two of them stood looking out to sea the same way for a long time.",
      "One pecked about at the foot of the flag's post.",
      "One went down the hill as far as the roof of the shelter and came straight back.",
      "One carried a seed to the highest bit of ground before it would eat it.",
      "The four of them kept well apart, each with a piece of the hilltop to itself.",
    ],
  },
  patch: {
    asleep: [
      "They slept in the meadow, four low humps in the grass.",
      "One slept with its back against a tussock, and the others out in the open.",
    ],
    up: [
      "One sat looking through the fence at the cabbages for a long time.",
      "One dug a small scrape in the turf, looked into it and left it.",
      "Two of them wanted the same clover, and a third ate it while they were deciding.",
      "One sniffed along the bottom of the fence from one end to the other.",
      "The four of them grazed in a line, a hop apart, right across the meadow.",
      "One kept lifting its nose towards the pot over the fire.",
      "One found a flower in the grass and ate the head off it first.",
      "One lay down in a dip in the meadow until only its back showed.",
    ],
  },
  shed: {
    asleep: [
      "The long grass had closed over them, and only the tips of their ears showed.",
      "The three of them slept a little apart, each in a hollow of its own in the grass.",
    ],
    up: [
      "One went as far as the edge of the track, looked along it both ways and stayed in the grass.",
      "Only their ears showed above the long grass for a while.",
      "One stood up on its back legs to see over the grass, and dropped down again.",
      "One pulled down a tall stalk and ate it from the top to the bottom.",
      "The biggest one had flattened a place in the grass and would not give it up.",
      "One sat watching the cloths on the washing line as if they might do something.",
      "Two of them went along a run through the grass, one behind the other.",
      "All three ended up sitting in a row, facing the same way.",
    ],
  },
  soak: {
    up: [
      "One slid into the pool without a splash and came out again further along.",
      "One floated with only its eyes above the water.",
      "Three sat along the stones at the edge, and the fourth could not find room.",
      "One jumped in from the highest stone and sent rings right across the pool.",
      "One sat on the bank with its back feet in the water.",
      "Two set off across the pool side by side, and one turned back halfway.",
      "One sat under the bench and watched from there.",
      "One snapped at something on the top of the water and missed it.",
    ],
  },
};

/**
 * Everything written for the animals at a place, for one of the times it
 * might be seen: what is true of their kind, then what is true of that lot
 * alone. It is empty where nothing is written, and where nobody lives.
 */
export const sightsAt = (place: PlaceId, when: When): readonly string[] => {
  const kind = animalsAt(place);

  return kind === null
    ? []
    : [...(BY_KIND[kind][when] ?? []), ...(BY_LOT[place]?.[when] ?? [])];
};

/** How much of the moon has to be lit for the night to be a bright one. */
const MOONLIT_FROM = 0.6;

/**
 * Which end of the day it is, or the dark between them. The lamps and the
 * dark go by the hours the scene draws them, as a look round does.
 */
const hourSeen = (at: number): Occasion | null => {
  if (isDark(at)) {
    return "dark";
  }

  if (areLampsComingOn(at)) {
    return "late";
  }

  return dayPhase(at) === "dawn" ? "early" : null;
};

/**
 * The times with things of their own that a moment is. There is always the
 * tide, which only the fish have anything to show for. A night is a bright
 * one when most of the moon is lit and no rain is hiding it.
 */
export const occasionsAt = (at: number, seed: number): Occasion[] => {
  const weather = weatherAt(at, seed);
  const hour = hourSeen(at);

  const bright =
    hour === "dark" && weather !== "rain" && moonAt(at).lit >= MOONLIT_FROM;

  const found: (Occasion | null)[] = [
    weather === "clear" ? null : weather,
    hour,
    bright ? "moonlit" : null,
    tideAt(at, seed).state,
  ];

  return found.flatMap((occasion) => occasion ?? []);
};

/**
 * How long it is from one watch of a lot to the soonest there can be
 * another: the watch itself, and then for as long as they stay shy. Time is
 * cut into turns of that length, and no two watches of a lot begin in the
 * same one.
 */
export const SIGHT_EVERY_MS = (WATCH_SECONDS + WATCH_COOLDOWN_SECONDS) * SECOND;

/**
 * Of the watches there is something of the moment to tell, the share that
 * are told it. The rest are told what the lot might do at any time.
 */
const OCCASION_SHARE = 0.5;

/** These keep each choice here apart from everything else that is hashed. */
const LOT_SALT = 5903;
const STRIDE_SALT = 6211;

/** The largest whole number that goes into both of two others. */
const sharedBy = (first: number, second: number): number => {
  let [larger, smaller] = [first, second];

  while (smaller !== 0) {
    [larger, smaller] = [smaller, larger % smaller];
  }

  return larger;
};

/**
 * Which of a number of things comes up at a turn. It steps through them by
 * a stride that shares nothing with how many there are, so over that many
 * turns in a row every one of them comes up once, and none comes up again
 * until the rest have had their turn. The key says where it starts and how
 * long the stride is, so that each lot goes through its own in its own
 * order. A stride of one, or of one less than them all, would go through
 * them as they are written, so another is taken where there is one.
 */
const dealt = (count: number, turn: number, key: number): number => {
  const strides = Array.from({ length: count }, (_, step) => step + 1).filter(
    (step) => sharedBy(step, count) === 1
  );

  const mixing = strides.filter((step) => step > 1 && step < count - 1);
  const from = mixing.length > 0 ? mixing : strides;
  const stride = from[key % from.length] ?? 1;
  const start = hash32(key, STRIDE_SALT) % count;

  return ((turn % count) * stride + start) % count;
};

/**
 * Which of the times a watch is told as. Asleep, there is nothing else to
 * tell. Otherwise it is one of the moment's own times, for a share of the
 * watches, and what the lot might do at any time for the rest.
 */
const whenSeen = (
  place: PlaceId,
  kind: AnimalKind,
  at: number,
  seed: number,
  roll: number
): When => {
  if (isAsleep(kind, at)) {
    return "asleep";
  }

  const occasions = occasionsAt(at, seed).filter(
    (occasion) => sightsAt(place, occasion).length > 0
  );

  return (
    occasions[Math.floor((roll / OCCASION_SHARE) * occasions.length)] ?? "up"
  );
};

/**
 * What the animals at a place were up to while Bigfish watched, or null where
 * nobody lives. It goes by when the watching began, so the same visit is
 * always told the same way. A lot is never seen doing the same thing at two
 * watches running that are told as the same time, nor again until it has
 * done everything else written for that time.
 */
export const sightOf = (
  place: PlaceId,
  startedAt: number,
  seed: number
): string | null => {
  const kind = animalsAt(place);

  if (kind === null) {
    return null;
  }

  const lot = hash32(seed, PLACE_IDS.indexOf(place) + LOT_SALT);
  const turn = Math.floor(startedAt / SIGHT_EVERY_MS);
  const when = whenSeen(place, kind, startedAt, seed, hashUnit(lot, turn));
  const sights = sightsAt(place, when);
  const key = hash32(lot, WHENS.indexOf(when));

  return sights[dealt(sights.length, turn, key)] ?? null;
};
