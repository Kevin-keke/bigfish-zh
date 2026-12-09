import { Color } from "three";

/**
 * The colours of the island. Everything is matte and flat: a thing has one
 * colour, give or take, and its shape is read from the light on its facets.
 */

/** A colour as the renderer works with it: red, green and blue, 0 to 1. */
export type Rgb = readonly [number, number, number];

/** Reads a colour written as "#A07C56". */
export const hex = (value: string): Rgb => {
  const colour = new Color(value);

  return [colour.r, colour.g, colour.b];
};

/** A colour part of the way from one to another: 0 is `from`, 1 is `to`. */
export const blend = (from: Rgb, to: Rgb, amount: number): Rgb => [
  from[0] + (to[0] - from[0]) * amount,
  from[1] + (to[1] - from[1]) * amount,
  from[2] + (to[2] - from[2]) * amount,
];

/** A colour made lighter (above 1) or darker (below 1). */
export const shade = (colour: Rgb, by: number): Rgb => [
  colour[0] * by,
  colour[1] * by,
  colour[2] * by,
];

/** A colour nudged a little lighter or darker, so facets tell apart. */
export const vary = (colour: Rgb, roll: number, amount = 0.05): Rgb =>
  shade(colour, 1 + (roll - 0.5) * 2 * amount);

export const STONE = hex("#E9D0A2");
export const STONE_FACE = hex("#DDBD8C");
export const STONE_PALE = hex("#F1DEB6");
export const SAND = hex("#F0DDB0");
export const SAND_WET = hex("#D9C294");
export const TRACK = hex("#F2E2BE");
export const ROCK_WET = hex("#A08F74");
export const ROCK_WET_FACE = hex("#7F705A");
export const LIMPET = hex("#D9CBAE");
export const SEAWEED = hex("#5E7D3C");
export const SEAWEED_DARK = hex("#4C6A38");
export const SEABED = hex("#EEE6C4");
export const SEABED_DEEP = hex("#4E8F8C");

export const SEA_SHALLOW = hex("#58DACD");
export const SEA = hex("#2FB6B4");
export const SEA_DEEP = hex("#2FA2BE");
export const POOL_WATER = hex("#3FBDB8");

export const TIMBER = hex("#C08A4E");
export const TIMBER_DARK = hex("#A06F3B");
export const TIMBER_PALE = hex("#D9B27C");
export const TERRACOTTA = hex("#D8713F");
export const TERRACOTTA_DARK = hex("#B85C33");
export const PLASTER = hex("#F1E3C6");
export const PLASTER_SHADE = hex("#DCC8A2");
export const CANVAS = hex("#F4EBD6");

/** The dark inside a window by day, paper, and the glass of a screen. */
export const INDOORS = hex("#6E5744");
export const PAPER = hex("#FBF6EA");
export const SCREEN = hex("#48645C");
export const SCREEN_TEXT = hex("#A9E8B8");
export const POWER_LIGHT = hex("#8FDF86");

/** The plastic of an old computer, gone a little yellow. */
export const PUTTY = hex("#E4D9BD");
export const PUTTY_SHADE = hex("#CBBD9C");
export const PUTTY_KEYS = hex("#F3EBD7");
export const LAMP_GLASS = hex("#FFD98A");

/** Ground with grass on it: sun-dried, and green where there is water. */
export const MEADOW = hex("#BDB576");
export const MEADOW_FRESH = hex("#A0B066");
export const GRASS = hex("#A6B466");
export const GRASS_DRY = hex("#DDCA86");
export const GRASS_FRESH = hex("#8CB25E");
export const MOSS = hex("#8AA24E");
export const POPPY = hex("#E0523A");
export const DAISY = hex("#FBF5E4");
export const BROOM = hex("#F0C744");
export const LAVENDER = hex("#9580D0");

export const BOAT_BLUE = hex("#5B8FB0");

export const CLOUD = hex("#FFFDF8");
export const CLOUD_UNDER = hex("#DCE2EC");

export const CYPRESS = hex("#5F7C48");
export const CYPRESS_DARK = hex("#4A6840");
export const SILVER_LEAF = hex("#A4B48C");
export const SILVER_LEAF_DARK = hex("#80946A");
export const OLIVE_BARK = hex("#8C7558");
export const TEA_LEAF = hex("#74A05A");
export const TEA_LEAF_PALE = hex("#93B76C");
export const TEA_BARK = hex("#DBCBAC");
export const ROSEMARY = hex("#84996A");
export const ROSEMARY_BLOOM = hex("#A3B4E4");
export const OLEANDER = hex("#EE8FA8");
export const MYRTLE = hex("#739552");
export const FERN = hex("#5F9646");
export const REED = hex("#A5B25C");
export const REED_HEAD = hex("#7C5B38");

export const OLIVE = hex("#7E9450");
export const OLIVE_DARK = hex("#667B42");
export const OLIVE_PALE = hex("#96A862");
export const TRUNK = hex("#9B6B42");
export const AGAVE = hex("#93A050");
export const LEAF = hex("#7FB25A");
export const LEAF_DARK = hex("#689A4A");
export const STRAW = hex("#DDBF7C");
export const CITRUS_LEAF = hex("#5F9448");
export const CITRUS_LEAF_PALE = hex("#80AE58");
export const ORANGE = hex("#F08B2E");
export const ORANGE_UNRIPE = hex("#9CBF4E");
export const GOURD_UNRIPE = hex("#8FB556");
export const BEE = hex("#6E4712");

/** What grows to be eaten at the Leafy Patch, and what it is cooked in. */
export const BERRY = hex("#D0405E");
export const BERRY_DARK = hex("#6B4A9C");
export const CABBAGE = hex("#C3DC8E");
export const GOURD = hex("#EE9A3C");
export const GOURD_PALE = hex("#F2CF6A");
export const IRON = hex("#4D4A4A");
export const STEEL = hex("#C4CCCB");
export const CHARRED = hex("#3D332E");
export const EMBER = hex("#FF8A3C");
export const STEW = hex("#E3B45A");

export const CUSHION = hex("#4F7F9E");
export const CUSHION_SIDE = hex("#43708D");
export const CUSHION_PIPING = hex("#7DAAC3");
export const CUSHION_UNDER = hex("#33434E");

export const COAT = hex("#C4703E");
export const COAT_MUZZLE = hex("#CB7B45");
export const COAT_LEG = hex("#AC5E34");
export const COAT_FOOT = hex("#8E4A29");
export const COAT_EAR = hex("#A65932");

/**
 * The big fish: a chubby whale of a creature in a maid's apron. Deep sea
 * blue for the hide, pale cream for the belly and apron, and the cool
 * grey-blue of whale fins for the ears and the flukes of the tail.
 */
export const FISH_BODY = hex("#3D5A9E");
export const FISH_BODY_LIGHT = hex("#5B7BB8");
export const FISH_BELLY = hex("#F2EFE6");
export const FISH_APRON = hex("#F7F4EC");
export const FISH_APRON_SHADE = hex("#D8D4C8");
export const FISH_FIN = hex("#B9C7D6");
export const FISH_FIN_SHADE = hex("#93A7BC");
export const FISH_TAIL = hex("#2E457E");
export const FISH_CHEEK = hex("#F2A6A6");
export const FISH_EYE = hex("#7FB8E6");

/** The coats rabbits come in, and the white of a tail and a belly. */
export const RABBIT_COATS: readonly Rgb[] = [
  hex("#B79C7C"),
  hex("#9A8672"),
  hex("#C9B08D"),
  hex("#8C7460"),
];

export const SCUT = hex("#FBF6EA");

/** The greens frogs come in, and the pale of a throat. */
export const FROG_BACKS: readonly Rgb[] = [
  hex("#6FAE4F"),
  hex("#82BA58"),
  hex("#5E9E48"),
];

export const FROG_THROAT = hex("#E3E9AE");

/** A small bird: brown above, with a breast the colour of rust. */
export const BIRD_BACK = hex("#8B6F52");
export const BIRD_BREAST = hex("#E0733A");
export const BEAK = hex("#3B2E26");
export const BIRD_LEG = hex("#C98B4A");

export const EYE = hex("#1F1410");
export const CATCHLIGHT = hex("#FFE7C2");

/**
 * The fish, each kind by its back and its belly. They are drawn a little
 * thin over the sea, which pales them, so their backs are strong colours.
 */
export const FISH_SLATE = hex("#2B3F55");
export const FISH_SILVER = hex("#C9D6DC");
export const FISH_AMBER = hex("#C2491C");
export const FISH_AMBER_PALE = hex("#F2A65A");
export const FISH_BLUE = hex("#1E4F7A");
export const FISH_BLUE_PALE = hex("#6FA8C8");
export const FISH_GOLD = hex("#E0A812");
export const FISH_GOLD_PALE = hex("#F3D36B");

/**
 * The stars. Most are the white of a candle, and a few are cool, gold or
 * faintly rose, as the real ones are.
 */
export const STAR_WARM = hex("#FFF6E0");
export const STAR_COOL = hex("#CDDFFF");
export const STAR_GOLD = hex("#FFDFA6");
export const STAR_ROSE = hex("#FFCDBB");

/** The glow of the river of stars, where they are too many to tell apart. */
export const STAR_RIVER = hex("#8793CC");
