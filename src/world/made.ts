/**
 * What Bigfish makes at the workbench in the Shed. Whatever it is, it is shown
 * as one picture of the thing, with what Bigfish called it and a line saying
 * what the picture shows.
 */

/** The one kind of picture a made thing is kept as. */
export const MADE_TYPE = "image/png";

/** The most a made picture may weigh, in bytes. */
export const MADE_MAX_BYTES = 2_000_000;

/** The most a made picture may measure along either side, in pixels. */
export const MADE_MAX_SIDE = 1600;

/** The most a made thing's name may run to. */
export const TITLE_MAX_LENGTH = 60;

/** The most the line saying what a made picture shows may run to. */
export const SHOWS_MAX_LENGTH = 160;

/** How many of the last things Bigfish made the mind is reminded of. */
export const MADE_RECALLED = 3;
