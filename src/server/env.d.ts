/**
 * Settings that may be left out. `wrangler types` writes the rest of `Env`
 * from wrangler.jsonc, and these are added to it.
 */
interface Env {
  /**
   * The secret key of the Turnstile widget that checks a visitor is a
   * person. Without it, and off a developer's own machine, nothing can be
   * left for Bigfish.
   */
  TURNSTILE_SECRET_KEY?: string;
  /**
   * Where word is sent when something is wrong with Bigfish: the address of
   * an incoming webhook, over HTTPS. Without it nobody is told.
   */
  ALERT_WEBHOOK_URL?: string;
  /**
   * The Client ID of the app at X that Bigfish posts through. Without it, and
   * the secret below, Bigfish has no name on X and is offered nothing to do
   * there.
   */
  X_CLIENT_ID?: string;
  /** The Client Secret of the same app. */
  X_CLIENT_SECRET?: string;
}
