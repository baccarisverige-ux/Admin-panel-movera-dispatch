import contract from "../../../contracts/contract.json" with { type: "json" };
import { readNumber } from "../pricing/numberInput.ts";

/**
 * v0.18.229 P2 step K3 (contract.json#appPaymentMethods; owner order 2026-12-16, Fable K0 ruling): Settings › Pay in the
 * app. Klarna, Revolut Pay and Link each have a switch per country (CountryRules.appPaymentMethods.<m>.enabled on the
 * country Standard, default OFF) and a readiness the server decides (all false in v0.18.229, set only by a server
 * release with the hold step). The admin sees why a switch is locked from GET /admin/config/country_rules
 * (appPaymentMethodsStatus); an older server or the demo build reads the same from the contract. Beside the switches:
 * how long a rider has to approve a higher price in the Klarna / Revolut app (approveWaitSeconds, 30-600, default 120).
 */
type Spec = {
  methods: string[];
  support: Record<string, Record<string, string[]>>;
  ready: Record<string, Record<string, boolean>>;
  approveWait: { min: number; max: number; default: number };
  errorTexts: Record<string, { en: string }>;
};
const A = (contract as unknown as { appPaymentMethods: Spec }).appPaymentMethods;

export const APP_METHODS = ["klarna", "revolut_pay", "link"] as const;
export type AppMethod = (typeof APP_METHODS)[number];
export const APP_METHOD_LABEL: Record<AppMethod, string> = { klarna: "Klarna", revolut_pay: "Revolut Pay", link: "Link" };
/** The admin always sees the real id (contract appPaymentMethods.viewers.admin): its name, or null for any other method. */
export function appMethodName(method: string | null | undefined): string | null {
  return (APP_METHODS as readonly string[]).includes(method ?? "") ? APP_METHOD_LABEL[method as AppMethod] : null;
}
export const APPROVE_WAIT = { min: A.approveWait.min, max: A.approveWait.max, default: A.approveWait.default };

export type MethodStatus = { supported: boolean; ready: boolean };
export type AppStatus = Record<AppMethod, MethodStatus>;
export type Lock = "not_supported" | "not_ready" | null;

const plain = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The contract's own view: offered on paper in the country, ready only where the released table says true. */
function contractStatus(country: string): AppStatus {
  return Object.fromEntries(APP_METHODS.map((m) => {
    const supported = Boolean(A.support[m]?.[country]);
    return [m, { supported, ready: supported && A.ready[m]?.[country] === true }];
  })) as AppStatus;
}

/** The server's appPaymentMethodsStatus when it is whole (every method, two booleans), else the contract's. */
export function appStatusOf(served: unknown, country: string): AppStatus {
  const whole = plain(served) && APP_METHODS.every((m) => plain(served[m]) && typeof (served[m] as MethodStatus).supported === "boolean" && typeof (served[m] as MethodStatus).ready === "boolean");
  if (!whole) return contractStatus(country);
  return Object.fromEntries(APP_METHODS.map((m) => [m, { supported: (served[m] as MethodStatus).supported, ready: (served[m] as MethodStatus).ready }])) as AppStatus;
}

/** Why the switch cannot be turned on: not offered by the payment company here first, then the payment test not done. */
export function lockOf(status: MethodStatus): Lock {
  if (!status.supported) return "not_supported";
  if (!status.ready) return "not_ready";
  return null;
}

/** The switches of a country document: anything but exactly `enabled: true` is OFF. */
export function appSwitchesOf(doc: unknown): Record<AppMethod, boolean> {
  const block = plain(doc) && plain(doc["appPaymentMethods"]) ? (doc["appPaymentMethods"] as Record<string, unknown>) : {};
  return Object.fromEntries(APP_METHODS.map((m) => [m, plain(block[m]) && (block[m] as { enabled?: unknown }).enabled === true])) as Record<AppMethod, boolean>;
}

const wholeInRange = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= APPROVE_WAIT.min && value <= APPROVE_WAIT.max;

/** The stored wait in seconds; missing or not valid reads as the default (as the server reads it). */
export function approveWaitOf(doc: unknown): number {
  const block = plain(doc) && plain(doc["appPaymentMethods"]) ? (doc["appPaymentMethods"] as Record<string, unknown>) : {};
  return wholeInRange(block["approveWaitSeconds"]) ? block["approveWaitSeconds"] : APPROVE_WAIT.default;
}

/** The server's refusals of this section, with the contract's English text (the key of tr()). */
export const APP_REFUSAL_TEXT: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(A.errorTexts).map(([reason, texts]) => [reason, texts.en]));

/** The field check, the same rule and text as the server's approve_wait_out_of_range; null when fine. */
export function waitProblem(value: unknown): string | null {
  const n = typeof value === "string" ? readNumber(value, 0) : value;
  return wholeInRange(n) ? null : APP_REFUSAL_TEXT["approve_wait_out_of_range"]!;
}

/** 120 → "2 min", 90 → "1 min 30 s", 30 → "30 s" (shown beside the seconds). */
export function waitAsMinutes(seconds: number): string {
  const min = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (!min) return `${s} s`;
  return s ? `${min} min ${s} s` : `${min} min`;
}

/** The document with only appPaymentMethods changed (keys inside the block the admin does not show are kept). */
export function withAppPaymentMethods<T extends Record<string, unknown>>(doc: T, change: { switches?: Partial<Record<AppMethod, boolean>>; approveWaitSeconds?: number }): T & { appPaymentMethods: Record<string, unknown> } {
  const block: Record<string, unknown> = plain(doc["appPaymentMethods"]) ? structuredClone(doc["appPaymentMethods"] as Record<string, unknown>) : {};
  for (const [m, on] of Object.entries(change.switches ?? {})) if (typeof on === "boolean") block[m] = { ...(plain(block[m]) ? (block[m] as Record<string, unknown>) : {}), enabled: on };
  if (change.approveWaitSeconds !== undefined) block["approveWaitSeconds"] = change.approveWaitSeconds;
  return { ...doc, appPaymentMethods: block };
}

/** The English text of a server refusal of this section, or null when it is not one of its four reasons. */
export function appMethodRefusalText(error: unknown): string | null {
  const reason = plain(error) || error instanceof Error ? (error as { reason?: unknown }).reason : undefined;
  return typeof reason === "string" ? (APP_REFUSAL_TEXT[reason] ?? null) : null;
}
