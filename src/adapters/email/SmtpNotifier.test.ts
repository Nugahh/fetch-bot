import { test } from "node:test";
import assert from "node:assert/strict";
import { renderHtml, renderText } from "./SmtpNotifier.js";
import type { OfferGroup } from "../../domain/ports/Notifier.js";

const groups: OfferGroup[] = [
  { sourceName: "AL'in", offers: [{ id: "a1", price: "375 €" }] },
  {
    sourceName: "Loc'annonces",
    offers: [
      { id: "l1", price: "775 €", deadline: "28/12/2026" },
      { id: "l2", price: "778 €" },
    ],
  },
];

test("the email has one section per source, in order, with its own count", () => {
  for (const out of [renderText(groups), renderHtml(groups)]) {
    const alin = out.indexOf("AL'in");
    const loc = out.indexOf("Loc'annonces");
    assert.ok(alin >= 0 && loc > alin, "AL'in section must come before Loc'annonces");
  }
  assert.match(renderHtml(groups), /3 nouvelles offres/);
  assert.match(renderText(groups), /Loc'annonces[^\n]*\(2\)/);
});

test("the application deadline is shown when the source gives one", () => {
  assert.match(renderText(groups), /28\/12\/2026/);
  assert.match(renderHtml(groups), /28\/12\/2026/);
});
