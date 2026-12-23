import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config.js";

const base = {
  ALIN_LOGIN: "l",
  ALIN_PASSWORD: "p",
  SMTP_USER: "u@example.com",
  SMTP_PASS: "x",
  MAIL_TO: "to@example.com",
};

test("excluded categories accept letters or names, in any case", () => {
  const cfg = loadConfig({ ...base, LOCANNONCES_EXCLUDED_CATEGORIES: "plai, B" });
  assert.deepEqual(cfg.locAnnoncesSearch.excludedCategories, ["A", "B"]);
});

test("no excluded category by default", () => {
  assert.deepEqual(loadConfig(base).locAnnoncesSearch.excludedCategories, []);
});

test("an unknown category fails loudly instead of silently filtering nothing", () => {
  assert.throws(
    () => loadConfig({ ...base, LOCANNONCES_EXCLUDED_CATEGORIES: "Z" }),
    /LOCANNONCES_EXCLUDED_CATEGORIES/,
  );
});
