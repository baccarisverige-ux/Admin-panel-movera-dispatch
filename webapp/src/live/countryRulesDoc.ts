/**
 * A whole country's Dispatch rules (work hours and rest, the driver's share of the no-show fee, the cancel reasons) as
 * the country Standard's driver and rider documents hold them. A document this page does not understand is "not read"
 * (null), never the built-in values. What the documents have no place for (the cancel rate limit, whether a reason
 * counts, the admin and system reasons) stays as `base` has it.
 */
import { CANCEL_GROUPS, LANGS, cancelReasonsDefault, reasonText, type CancelReason, type CancelReasonBook, type LangId } from "../dispatch/offers.ts";
import { countryDefault, countryLines, type CountryDispatch } from "../dispatch/rules.ts";
import type { Doc } from "./configDocs.ts";

const isPlain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);
const DRIVER_GROUPS = ["driverBeforeTrip", "driverDuringTrip", "driverNextTrip", "scheduled"] as const;
const SENT_GROUPS = [...DRIVER_GROUPS, "rider"] as const;
type Texts = CancelReason["title"];

/** The keys of each document a country's rules live in (`texts`: only the cancel reasons' own lines can differ). */
export const COUNTRY_KEYS = { driver: ["drivingLimits", "waiting", "cancelReasons", "texts"], rider: ["cancelReasons"] } as const;

const allReasons = (book: CancelReasonBook) => [book.noShow, ...CANCEL_GROUPS.flatMap((group) => book.groups[group.id])];
/** A reason the server names by its code only: this panel's own knowledge of it, else nothing but the code. */
function known(code: string, base: CancelReasonBook): CancelReason {
  const built = allReasons(cancelReasonsDefault()).find((item) => item.code === code);
  const counts = (allReasons(base).find((item) => item.code === code) ?? built)?.counts ?? true;
  return { code, title: { ...(built?.title ?? { en: code }) }, subtitle: { ...(built?.subtitle ?? {}) }, counts };
}

/** `base` with what the driver document holds; null when a value is not of the kind this page knows. */
export function withDriverRules(base: CountryDispatch, driver: Doc): CountryDispatch | null {
  const start = countryDefault(base.country);
  const limits = driver["drivingLimits"] ?? {};
  const waiting = driver["waiting"];
  const lists = driver["cancelReasons"] ?? {};
  if (!isPlain(limits) || !isPlain(waiting) || !isPlain(lists)) return null;
  const rest = { ...start.rest };
  for (const [key, field] of [["maxHoursPerDay", "workHours"], ["restMinutes", "restMinutes"], ["resetAfterOfflineHours", "resetAfterOfflineHours"], ["warnFirstMin", "warnFirstMin"], ["warnLastMin", "warnLastMin"]] as const) {
    if (limits[key] === undefined) continue;
    if (typeof limits[key] !== "number" || !Number.isFinite(limits[key])) return null;
    rest[field] = limits[key];
  }
  for (const key of ["on", "blockOnline"] as const) {
    if (limits[key] === undefined) continue;
    if (typeof limits[key] !== "boolean") return null;
    rest[key] = limits[key];
  }
  const share = waiting["driverSharePct"] ?? start.noShowDriverSharePct;
  if (typeof share !== "number" || !Number.isFinite(share)) return null;
  const byLanguage = isPlain(driver["texts"]) && isPlain(driver["texts"]["byLanguage"]) ? driver["texts"]["byLanguage"] : {};
  /** The words drivers read; a reason whose words the server does not hold shows the app's built-in ones. */
  const read = (code: string): CancelReason => {
    const reason = known(code, base.cancelReasons);
    for (const { id } of LANGS) {
      const own = isPlain(byLanguage[id]) ? byLanguage[id] : {};
      const title = own[`cancelReason.${code}`];
      const subtitle = own[`cancelReason.${code}.subtitle`];
      if (typeof title !== "string") continue;
      reason.title[id] = title;
      reason.subtitle[id] = typeof subtitle === "string" ? subtitle : "";
    }
    return reason;
  };
  const groups = { ...base.cancelReasons.groups };
  for (const group of DRIVER_GROUPS) {
    const list = lists[group];
    if (list !== undefined && !(Array.isArray(list) && list.every((code) => typeof code === "string"))) return null;
    groups[group] = ((list as string[] | undefined) ?? start.cancelReasons.groups[group].map((item) => item.code)).map(read);
  }
  return { ...base, rest, noShowDriverSharePct: share, cancelReasons: { groups, noShow: read(start.cancelReasons.noShow.code) } };
}

/** `base` with the rider's cancel reasons of the rider document (one text each); null when not understood. */
export function withRiderRules(base: CountryDispatch, rider: Doc): CountryDispatch | null {
  const stored = rider["cancelReasons"] ?? cancelReasonsDefault().groups.rider.map((item) => ({ code: item.code, title: reasonText(item.title, "en") }));
  if (!Array.isArray(stored) || !stored.every((item) => isPlain(item) && typeof item["code"] === "string" && typeof item["title"] === "string")) return null;
  const list = (stored as Array<{ code: string; title: string }>).map((item): CancelReason => ({ code: item.code, title: { en: item.title }, subtitle: {}, counts: known(item.code, base.cancelReasons).counts }));
  return { ...base, cancelReasons: { ...base.cancelReasons, groups: { ...base.cancelReasons.groups, rider: list } } };
}

/** An empty language is sent as the English text, so both sides are compared that way. */
function asSent(country: CountryDispatch): CountryDispatch {
  const fill = (texts: Texts): Texts => Object.fromEntries(LANGS.map(({ id }) => [id, reasonText(texts, id as LangId)]));
  const one = (item: CancelReason): CancelReason => ({ ...item, title: fill(item.title), subtitle: fill(item.subtitle) });
  const { groups, noShow } = country.cancelReasons;
  return { ...country, cancelReasons: { noShow: one(noShow), groups: { ...groups, ...Object.fromEntries(SENT_GROUPS.map((id) => [id, groups[id].map((item) => (id === "rider" ? { ...one(item), subtitle: {} } : one(item)))])) } } };
}

/** What the admin asked for that the written documents would not hold (plain lines, [] = everything arrives). */
export const notCarried = (written: CountryDispatch, asked: CountryDispatch): string[] => countryLines(asSent(written), asSent(asked));
