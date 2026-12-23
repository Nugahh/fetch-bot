import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LocAnnoncesOfferSource,
  parseOffers,
  parseHouseholdRange,
  acceptsHousehold,
  parseCeiling,
  acceptsCeiling,
} from "./LocAnnoncesOfferSource.js";

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

test("parseOffers reads every card of the public list", () => {
  const offers = parseOffers(fixture("home.html"));

  assert.deepEqual(
    offers.map((o) => o.id),
    ["18948", "18951", "18958", "18965", "18945", "18960"],
  );
  assert.deepEqual(offers[0], {
    id: "18948",
    price: "775 €",
    surface: "36 m²",
    typology: "1 pièce",
    location: "PARIS 18e",
    imageUrl: "https://teleservices.paris.fr/locannonces/photos/18948_1_jra1q2ub-800w.jpg",
    detailUrl: "https://teleservices.paris.fr/locannonces/logement/18948",
    deadline: "28/12/2026",
  });
});

test("parseOffers returns [] when the page has no offer", () => {
  assert.deepEqual(parseOffers('<div id="logts"><h1>Appartements à louer</h1></div>'), []);
});

test("parseOffers throws when the page is not the offer list anymore", () => {
  // A redesign or an error page must raise the failure alert, not look like "0 offers".
  assert.throws(() => parseOffers("<html><body>Maintenance</body></html>"), /Loc'annonces/);
});

test("parseHouseholdRange reads the household size the offer accepts", () => {
  assert.deepEqual(parseHouseholdRange(fixture("logement-18948.html")), { min: 1, max: 2 });
  assert.deepEqual(parseHouseholdRange(fixture("logement-18965.html")), { min: 2, max: 5 });
  assert.equal(parseHouseholdRange("<p>autre formulation</p>"), undefined);
});

test("acceptsHousehold keeps the offer when the criteria are unreadable", () => {
  assert.equal(acceptsHousehold({ min: 2, max: 5 }, 1), false);
  assert.equal(acceptsHousehold({ min: 1, max: 3 }, 1), true);
  assert.equal(acceptsHousehold(undefined, 1), true);
});

test("parseCeiling reads the income ceiling category of an offer", () => {
  assert.equal(parseCeiling(fixture("logement-18948.html")), "C"); // plafond C (PLS)
  assert.equal(parseCeiling(fixture("logement-18958.html")), "B"); // plafond B (PLUS)
  assert.equal(parseCeiling("<p>autre formulation</p>"), undefined);
});

test("acceptsCeiling drops excluded categories but keeps unreadable ones", () => {
  assert.equal(acceptsCeiling("A", ["A"]), false);
  assert.equal(acceptsCeiling("B", ["A"]), true);
  assert.equal(acceptsCeiling(undefined, ["A"]), true);
  assert.equal(acceptsCeiling("A", []), true);
});

/** Serves the fixtures instead of the network, and records what was requested. */
function stubFetch(): { urls: string[]; restore: () => void } {
  const original = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    const id = /\/logement\/(\d+)/.exec(url)?.[1];
    const body = fixture(id ? `logement-${id}.html` : "home.html");
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return { urls, restore: () => (globalThis.fetch = original) };
}

test("with a household of 1, only the offers a single person can apply to are kept", async () => {
  const net = stubFetch();
  try {
    const offers = await new LocAnnoncesOfferSource({ householdSize: 1 }).fetchOffers();
    // Same three offers the user sees when logged in (775 €, 778 €, 879 €).
    assert.deepEqual(
      offers.map((o) => o.id),
      ["18948", "18951", "18958"],
    );
    // Anonymous mode: without this parameter the site answers with a login redirect.
    assert.ok(net.urls.every((u) => u.includes("error_login=login_required")), net.urls.join("\n"));
  } finally {
    net.restore();
  }
});

test("without a household size, no detail page is fetched", async () => {
  const net = stubFetch();
  try {
    const offers = await new LocAnnoncesOfferSource().fetchOffers();
    assert.equal(offers.length, 6);
    assert.equal(net.urls.length, 1);
  } finally {
    net.restore();
  }
});

test("excluded categories are dropped, alone or together with the household size", async () => {
  const net = stubFetch();
  try {
    // In the fixtures, 18958 and 18960 are category B (PLUS); the other four are C (PLS).
    const noB = await new LocAnnoncesOfferSource({ excludedCategories: ["B"] }).fetchOffers();
    assert.deepEqual(
      noB.map((o) => o.id),
      ["18948", "18951", "18965", "18945"],
    );

    const noBAlone = await new LocAnnoncesOfferSource({
      householdSize: 1,
      excludedCategories: ["B"],
    }).fetchOffers();
    assert.deepEqual(
      noBAlone.map((o) => o.id),
      ["18948", "18951"],
    );
  } finally {
    net.restore();
  }
});
