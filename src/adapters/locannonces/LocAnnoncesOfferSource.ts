import type { Offer } from "../../domain/entities/Offer.js";
import type { OfferSource } from "../../domain/ports/OfferSource.js";

/**
 * Loc'annonces (Ville de Paris, logements sociaux) offer source.
 *
 * No login: the list of available offers and each offer's page are public; the
 * account only personalises the list and is needed to apply. So this adapter
 * has no credentials, and does what the account would do by hand: it keeps only
 * the offers whose published criteria fit the configured household.
 *
 * The site first tries a silent SSO login (a chain of redirects) unless the
 * URL already says "login was tried and is required" — hence {@link ANONYMOUS}.
 */

const BASE = "https://teleservices.paris.fr/locannonces";
const ANONYMOUS = "?error_login=login_required";

/** Income-ceiling category of an offer: A (PLAI), B (PLUS), C (PLS), D (PLI). */
export type Ceiling = "A" | "B" | "C" | "D";

export interface LocAnnoncesSearchOptions {
  /** Keep only offers open to a household of this many people (e.g. 1). Omit for all. */
  householdSize?: number;
  /** Drop offers of these categories, e.g. ["A"] when your income is above the PLAI ceiling. */
  excludedCategories?: Ceiling[];
}

export class LocAnnoncesOfferSource implements OfferSource {
  readonly name = "Loc'annonces";

  constructor(private readonly search: LocAnnoncesSearchOptions = {}) {}

  async fetchOffers(): Promise<Offer[]> {
    const offers = parseOffers(await get(`${BASE}/${ANONYMOUS}`));

    const { householdSize: size, excludedCategories: excluded = [] } = this.search;
    if (size == null && excluded.length === 0) return offers;

    // Both criteria only exist on each offer's own page: one request per offer.
    const eligible = await Promise.all(
      offers.map(async (o) => {
        const page = await get(`${BASE}/logement/${o.id}${ANONYMOUS}`);
        return (
          (size == null || acceptsHousehold(parseHouseholdRange(page), size)) &&
          acceptsCeiling(parseCeiling(page), excluded)
        );
      }),
    );
    return offers.filter((_, i) => eligible[i]);
  }
}

/**
 * Extracts the offers from the public list page.
 *
 * shortcut: regex over the site's HTML, no parser dependency — upgrade to a real
 * HTML parser if the markup gets more complex. A redesign is not silent: a page
 * without the list section throws, which triggers the failure alert.
 */
export function parseOffers(html: string): Offer[] {
  if (!html.includes('id="logts"')) {
    throw new Error("Loc'annonces: the offer list was not found on the page (did the site change?).");
  }

  const offers: Offer[] = [];
  for (const [, id, card] of html.matchAll(/<a href="logement\/(\d+)">([\s\S]*?)<\/a>/g)) {
    const img = /<img\s+src="([^"]+)"/.exec(card)?.[1];
    const deadline = /jusqu'au (\d{2}\/\d{2}\/\d{4})/.exec(card)?.[1];
    const offer: Offer = {
      id,
      price: cardText(card, "loyer") ?? "Prix N/C",
      detailUrl: `${BASE}/logement/${id}`,
    };
    const surface = cardText(card, "surface");
    const typology = cardText(card, "pieces");
    const location = cardText(card, "loc");
    if (surface) offer.surface = surface;
    if (typology) offer.typology = typology;
    if (location) offer.location = location;
    if (img) offer.imageUrl = new URL(img, `${BASE}/`).href;
    if (deadline) offer.deadline = deadline;
    offers.push(offer);
  }
  return offers;
}

/**
 * Reads "Comportant entre 1 et 2 personnes" from an offer page: the household
 * sizes the offer is open to. Undefined if the page words it differently.
 */
export function parseHouseholdRange(html: string): { min: number; max: number } | undefined {
  const m = /Comportant\s+entre\s+(\d+)\s+et\s+(\d+)\s+personnes/.exec(html);
  return m ? { min: Number(m[1]), max: Number(m[2]) } : undefined;
}

/** Unreadable criteria keep the offer: a useless extra mail beats a missed offer. */
export function acceptsHousehold(range: { min: number; max: number } | undefined, size: number): boolean {
  return !range || (size >= range.min && size <= range.max);
}

/** Reads "plafond C (PLS)" from an offer page: the income ceiling category. Undefined if worded differently. */
export function parseCeiling(html: string): Ceiling | undefined {
  return /plafond\s+([A-D])\s*\(/.exec(html)?.[1] as Ceiling | undefined;
}

/** Unreadable category keeps the offer, like {@link acceptsHousehold}. */
export function acceptsCeiling(ceiling: Ceiling | undefined, excluded: Ceiling[]): boolean {
  return ceiling === undefined || !excluded.includes(ceiling);
}

// ── small helpers ────────────────────────────────────────────────────────
async function get(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Loc'annonces GET ${url} failed (HTTP ${res.status}).`);
  return res.text();
}

/** Text of the first <span class="cls"> of a card; for "loyer" only what comes before the nested <span>. */
function cardText(card: string, cls: string): string | undefined {
  const m = new RegExp(`class="${cls}">([\\s\\S]*?)(?:<span>|</span>)`).exec(card);
  return (m && text(m[1])) || undefined;
}

const ENTITIES: Record<string, string> = { nbsp: " ", sup2: "²", eacute: "é", egrave: "è", amp: "&" };

/** Strips tags, decodes the few HTML entities the site uses, collapses whitespace (incl. narrow no-break spaces). */
function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&(\w+);/g, (m, n: string) => ENTITIES[n] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}
