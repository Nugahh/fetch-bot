import type { AlInCredentials, AlInSearchOptions } from "./adapters/alin/AlInOfferSource.js";
import type { Ceiling, LocAnnoncesSearchOptions } from "./adapters/locannonces/LocAnnoncesOfferSource.js";
import type { SmtpConfig } from "./adapters/email/SmtpNotifier.js";

export interface AppConfig {
  alinCredentials: AlInCredentials;
  alinSearch: AlInSearchOptions;
  locAnnoncesSearch: LocAnnoncesSearchOptions;
  smtp: SmtpConfig;
  stateFile: string;
  locAnnoncesStateFile: string;
}

/** Read + validate configuration from environment variables. Throws on missing required values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    alinCredentials: {
      login: required(env, "ALIN_LOGIN"),
      password: required(env, "ALIN_PASSWORD"),
    },
    alinSearch: {
      postalCodes: list(env.ALIN_POSTAL_CODES),
      departments: list(env.ALIN_DEPARTMENTS),
      minRent: numberOrUndefined(env.ALIN_MIN_RENT),
      maxRent: numberOrUndefined(env.ALIN_MAX_RENT),
      kind: kindOrUndefined(env.ALIN_KIND),
      perPage: numberOrUndefined(env.ALIN_PER_PAGE) ?? 100,
    },
    locAnnoncesSearch: {
      householdSize: numberOrUndefined(env.LOCANNONCES_HOUSEHOLD_SIZE),
      excludedCategories: ceilings(env.LOCANNONCES_EXCLUDED_CATEGORIES),
    },
    smtp: {
      host: env.SMTP_HOST ?? "smtp.gmail.com",
      port: numberOrUndefined(env.SMTP_PORT) ?? 465,
      secure: (env.SMTP_SECURE ?? "true").toLowerCase() !== "false",
      user: required(env, "SMTP_USER"),
      pass: required(env, "SMTP_PASS"),
      from: env.MAIL_FROM ?? required(env, "SMTP_USER"),
      to: required(env, "MAIL_TO"),
    },
    stateFile: env.STATE_FILE ?? "data/seen-offers.json",
    locAnnoncesStateFile: env.LOCANNONCES_STATE_FILE ?? "data/seen-locannonces.json",
  };
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const v = env[key];
  if (!v || v.trim() === "") {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return v.trim();
}
function list(v: string | undefined): string[] {
  if (!v) return [];
  return v.split(",").map((s) => s.trim()).filter((s) => s !== "");
}
const CEILING_NAMES: Record<string, Ceiling> = { PLAI: "A", PLUS: "B", PLS: "C", PLI: "D" };
/** "A, plus" -> ["A", "B"]. Throws on an unknown value: a typo must not silently filter nothing. */
function ceilings(v: string | undefined): Ceiling[] {
  return list(v).map((s) => {
    const up = s.toUpperCase();
    const c = CEILING_NAMES[up] ?? (/^[A-D]$/.test(up) ? (up as Ceiling) : undefined);
    if (!c) {
      throw new Error(`LOCANNONCES_EXCLUDED_CATEGORIES: unknown category "${s}" (use A-D or PLAI/PLUS/PLS/PLI).`);
    }
    return c;
  });
}
function numberOrUndefined(v: string | undefined): number | undefined {
  if (!v || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
function kindOrUndefined(v: string | undefined): "APT" | "MIN" | undefined {
  const up = v?.trim().toUpperCase();
  return up === "APT" || up === "MIN" ? up : undefined;
}
