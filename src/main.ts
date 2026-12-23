import "dotenv/config";
import { loadConfig } from "./config.js";
import { AlInOfferSource } from "./adapters/alin/AlInOfferSource.js";
import { LocAnnoncesOfferSource } from "./adapters/locannonces/LocAnnoncesOfferSource.js";
import { SmtpNotifier } from "./adapters/email/SmtpNotifier.js";
import { FileSeenOffersStore } from "./adapters/storage/FileSeenOffersStore.js";
import { CheckOffersUseCase } from "./application/CheckOffersUseCase.js";

/**
 * Composition root: this is the ONLY place that knows which concrete adapters
 * are used. To watch another site, add an OfferSource (and its own store) to `watched`.
 */
async function run(): Promise<void> {
  const config = loadConfig();

  const watched = [
    {
      source: new AlInOfferSource(config.alinCredentials, config.alinSearch),
      store: new FileSeenOffersStore(config.stateFile),
    },
    {
      source: new LocAnnoncesOfferSource(config.locAnnoncesSearch),
      store: new FileSeenOffersStore(config.locAnnoncesStateFile),
    },
  ];
  const notifier = new SmtpNotifier(config.smtp);

  const useCase = new CheckOffersUseCase(watched, notifier);
  const result = await useCase.execute();

  console.log(
    `Done. fetched=${result.fetched}, new=${result.newOffers.length}, emailSent=${result.notified}`,
  );
}

run().catch((err) => {
  console.error("fetch-bot failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
