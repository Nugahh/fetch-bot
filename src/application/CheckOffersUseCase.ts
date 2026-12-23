import type { Offer } from "../domain/entities/Offer.js";
import type { OfferSource } from "../domain/ports/OfferSource.js";
import type { Notifier, OfferGroup } from "../domain/ports/Notifier.js";
import type { SeenOffersStore } from "../domain/ports/SeenOffersStore.js";

export interface CheckOffersResult {
  fetched: number;
  newOffers: Offer[];
  notified: boolean;
}

/** A site to watch, with its own memory of already-notified offers (IDs are only unique per site). */
export interface WatchedSource {
  source: OfferSource;
  store: SeenOffersStore;
}

interface SourceCheck {
  watched: WatchedSource;
  fetched: number;
  newOffers: Offer[];
  currentIds: Set<string>;
}

/**
 * Core use case, wired purely from ports. For every watched source it:
 *   1. fetches the current offers,
 *   2. keeps only those never seen before,
 * then sends ONE notification grouping the new offers by source (nothing if
 * there are none), and finally records every currently-available offer as "seen".
 *
 * Note on the last step: we persist the IDs of *all* offers currently online,
 * not just the new ones. This lets an offer that disappears and reappears
 * re-notify, and keeps the state from growing unbounded with stale IDs.
 *
 * Sources are independent: if one fails, the others are still checked and
 * notified, and only then does the run fail — so one site being down never
 * hides the offers of the other. A failed source keeps its previous state.
 */
export class CheckOffersUseCase {
  constructor(
    private readonly sources: WatchedSource[],
    private readonly notifier: Notifier,
    private readonly logger: { info: (m: string) => void } = console,
  ) {}

  async execute(): Promise<CheckOffersResult> {
    const settled = await Promise.allSettled(this.sources.map((w) => this.check(w)));

    const checks: SourceCheck[] = [];
    const failures: { name: string; message: string }[] = [];
    settled.forEach((r, i) => {
      if (r.status === "fulfilled") checks.push(r.value);
      else {
        const reason: unknown = r.reason;
        failures.push({
          name: this.sources[i].source.name,
          message: reason instanceof Error ? reason.message : String(reason),
        });
      }
    });

    const groups: OfferGroup[] = checks
      .filter((c) => c.newOffers.length > 0)
      .map((c) => ({ sourceName: c.watched.source.name, offers: c.newOffers }));

    if (groups.length > 0) await this.notifier.notify(groups);
    else this.logger.info("No new offer — no email sent.");

    // Only after the notification succeeded: a failed email must re-notify next run.
    for (const c of checks) await c.watched.store.save(c.currentIds);

    if (failures.length > 0) {
      // First line = which sources failed: it is what the failure throttle dedups on.
      throw new Error(
        `Failed source(s): ${failures.map((f) => f.name).join(", ")}\n` +
          failures.map((f) => `[${f.name}] ${f.message}`).join("\n"),
      );
    }

    return {
      fetched: checks.reduce((n, c) => n + c.fetched, 0),
      newOffers: checks.flatMap((c) => c.newOffers),
      notified: groups.length > 0,
    };
  }

  private async check(watched: WatchedSource): Promise<SourceCheck> {
    const { source, store } = watched;
    const offers = await source.fetchOffers();
    this.logger.info(`[${source.name}] ${offers.length} offer(s) available.`);

    const seen = await store.load();
    const newOffers = offers.filter((o) => !seen.has(o.id));
    this.logger.info(`[${source.name}] ${newOffers.length} new offer(s).`);

    return { watched, fetched: offers.length, newOffers, currentIds: new Set(offers.map((o) => o.id)) };
  }
}
