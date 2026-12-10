/**
 * Everything Bigfish says or thinks is shown to anyone who visits, so words
 * that come from a model are checked before they are shown.
 */

/** Whether some words are fit to be shown. True means they are. */
export type Moderate = (text: string) => Promise<boolean>;

/** For a mind whose every word we wrote ourselves. */
export const trustWords: Moderate = () => Promise.resolve(true);

const MODEL = "omni-moderation-latest";

/** Long enough for a healthy answer, short enough not to hold a turn up. */
const TIMEOUT_MS = 5000;

/** A picture, as the moderation endpoint is given one. */
interface PicturePart {
  type: "image_url";
  image_url: { url: string };
}

/** The one part of the OpenAI client this uses. */
export interface ModerationClient {
  moderations: {
    create: (
      body: { input: string | PicturePart[]; model: string },
      options?: { signal?: AbortSignal }
    ) => Promise<{ results: { flagged: boolean }[] }>;
  };
}

/**
 * Checks words with OpenAI's moderation endpoint, which is free to use. It
 * throws if the check cannot be made. Callers treat that as a failed check.
 */
export const createModerator =
  (client: ModerationClient, timeoutMs = TIMEOUT_MS): Moderate =>
  async (text) => {
    const { results } = await client.moderations.create(
      { input: text, model: MODEL },
      { signal: AbortSignal.timeout(timeoutMs) }
    );

    // An answer with no verdict in it is not a pass.
    return results.length > 0 && results.every((result) => !result.flagged);
  };

/** A picture takes longer to check than a line of words. */
const PICTURE_TIMEOUT_MS = 15_000;

/**
 * Checks a picture with the same endpoint. The picture is given as a data
 * URL, so it never has to be anywhere public to be checked.
 */
export const createPictureModerator =
  (client: ModerationClient, timeoutMs = PICTURE_TIMEOUT_MS): Moderate =>
  async (url) => {
    const { results } = await client.moderations.create(
      { input: [{ image_url: { url }, type: "image_url" }], model: MODEL },
      { signal: AbortSignal.timeout(timeoutMs) }
    );

    return results.length > 0 && results.every((result) => !result.flagged);
  };

/** Whether words passed the check. A check that could not be made is a fail. */
export const isFitToShow = async (
  moderate: Moderate,
  text: string
): Promise<boolean> => {
  try {
    return await moderate(text);
  } catch {
    return false;
  }
};
