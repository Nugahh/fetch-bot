import type { Offer } from "../entities/Offer.js";

/** New offers found on one source (one site). */
export interface OfferGroup {
  /** Label of the source, e.g. "AL'in". */
  sourceName: string;
  offers: Offer[];
}

/**
 * Driven port: how the user is notified about new offers.
 *
 * The default adapter sends an email over SMTP, but this could just as well be
 * a Telegram/Slack/Discord adapter without touching the application core.
 */
export interface Notifier {
  /**
   * Notify the user about new offers, in a single message, one group per
   * source. Called only when at least one group is given, and every group has
   * at least one offer, so implementations never handle the "nothing new" case.
   */
  notify(groups: OfferGroup[]): Promise<void>;

  /**
   * Tell the user the bot itself failed (site unreachable, bad credentials…),
   * so an outage doesn't go unnoticed.
   *
   * @param message  the error message
   */
  notifyFailure(message: string): Promise<void>;
}
