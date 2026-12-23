import "dotenv/config";
import { AlInOfferSource } from "../adapters/alin/AlInOfferSource.js";
import { LocAnnoncesOfferSource } from "../adapters/locannonces/LocAnnoncesOfferSource.js";
import type { OfferSource } from "../domain/ports/OfferSource.js";

/**
 * Standalone test harness for the extraction only.
 *
 * Runs the offer fetch + mapping of each site, then prints the result.
 * Sends NO email and writes NO state. AL'in is only queried when ALIN_LOGIN /
 * ALIN_PASSWORD are set; Loc'annonces needs nothing (LOCANNONCES_HOUSEHOLD_SIZE
 * is optional). Run with `npm run preview` (add DEBUG_OFFERS=1 to dump raw
 * AL'in attributes).
 */
async function main(): Promise<void> {
  const sources: OfferSource[] = [];

  const login = process.env.ALIN_LOGIN;
  const password = process.env.ALIN_PASSWORD;
  if (login && password) sources.push(new AlInOfferSource({ login, password }));
  else console.log("(AL'in ignoré : ALIN_LOGIN / ALIN_PASSWORD absents de .env)\n");

  const household = process.env.LOCANNONCES_HOUSEHOLD_SIZE;
  sources.push(new LocAnnoncesOfferSource({ householdSize: household ? Number(household) : undefined }));

  for (const source of sources) {
    console.log(`Récupération des offres ${source.name}…\n`);
    const offers = await source.fetchOffers();
    console.log(`✅ ${offers.length} offre(s) récupérée(s) sur ${source.name}.\n`);

    offers.forEach((o, i) => {
      console.log(`── Offre ${i + 1} ──────────────────────────────`);
      console.log(`  id        : ${o.id}`);
      console.log(`  prix      : ${o.price}${o.priceExcludingCharges ? `  (${o.priceExcludingCharges})` : ""}`);
      console.log(`  surface   : ${o.surface ?? "—"}`);
      console.log(`  typologie : ${o.typology ?? "—"}`);
      console.log(`  lieu      : ${o.location ?? "—"}`);
      console.log(`  réservé   : ${o.reserved ? "oui" : "non"}`);
      console.log(`  date lim. : ${o.deadline ?? "—"}`);
      console.log(`  image     : ${o.imageUrl ?? "—"}`);
      console.log(`  lien      : ${o.detailUrl ?? "—"}`);
    });

    if (offers.length === 0) {
      console.log("(Aucune offre publiée en ce moment — c'est normal, pas une erreur.)");
    }
    console.log();
  }
}

main().catch((err) => {
  console.error("\n❌ Échec :", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
