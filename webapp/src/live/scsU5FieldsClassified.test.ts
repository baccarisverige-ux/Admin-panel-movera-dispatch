import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appConfigState, driverAppConfig, riderAppConfig } from "../config/appConfigs.ts";
import { defaultCountrySettings } from "../config/countrySettings.ts";
import { emptyDispatchBook, liveRules } from "../dispatch/rules.ts";
import { defaultDoc, wireDocument } from "../drivers/onboardingSettings.ts";
import { defaultZoneBook } from "../pricing/zonePricing.ts";
import { COUNTRY_RULES_DRAFT_STANDARD_ONLY, COUNTRY_RULES_PANEL_KEYS, COUNTRY_RULES_STANDARD_ONLY_KEPT, OWNED, countryRulesOf, dispatchDocumentOf, patchChanged, pricingDocumentOf, withoutRemovedPricingKeys, type Doc } from "./configDocs.ts";
import { withPickupLock, type PickupLockState } from "../pricing/pickupLock.ts";

/**
 * SCS U5 (Rules audits/impact/safe-config-saves.md "U5", ledger row "SCS U5"; closes SF-F1-1): every contract field of
 * the 6 config documents the admin saves (top level, and one level down for object blocks) is in exactly one list:
 * owned by the admin's builder for that document, kept from the stored document on a save, or a server stamp. Then
 * each kept field is proved kept: it is put into a stored document and must come out of the real save merge
 * (patchChanged with the page's keys, countryRulesOf) unchanged. It replaces the by-hand count of the F1 supervisor
 * ("17 + 4 = 21"). A contract copy sync that adds a field nobody classified fails here, and so does a save helper that
 * stops keeping a field.
 */

/* ------------------------------------------------ the contract copy (contracts/openapi.yaml), read without a YAML library */

const LINES = readFileSync(new URL("../../../contracts/openapi.yaml", import.meta.url), "utf8").split("\n");
const indent = (line: string) => line.length - line.trimStart().length;

function schema(name: string): string[] {
  const at = LINES.indexOf(`    ${name}:`);
  assert.ok(at >= 0, `schema ${name} not in contracts/openapi.yaml`);
  const out: string[] = [];
  for (let i = at + 1; i < LINES.length; i++) {
    const line = LINES[i]!;
    if (line.trim() && indent(line) <= 4) break;
    out.push(line.slice(4));
  }
  return out;
}

/** The `properties:` of a block whose keys sit at `depth`: each property name with its own lines. */
function propertyBlocks(block: readonly string[], depth: number): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const at = block.findIndex((line) => line === `${" ".repeat(depth)}properties:`);
  if (at < 0) return out;
  const key = new RegExp(`^ {${depth + 2}}([A-Za-z_][A-Za-z0-9_]*):(?: |$)`);
  let name: string | null = null;
  for (let i = at + 1; i < block.length; i++) {
    const line = block[i]!;
    if (line.trim() && indent(line) <= depth) break;
    const match = key.exec(line);
    if (match) { name = match[1]!; out.set(name, []); continue; }
    if (name) out.get(name)!.push(line);
  }
  return out;
}

/** "key" and "key.child" for every property; a child block is inline properties or one direct $ref / allOf $ref (not list items or maps). */
function contractPaths(name: string): string[] {
  const out: string[] = [];
  for (const [key, inner] of propertyBlocks(schema(name), 2)) {
    out.push(key);
    let children = [...propertyBlocks(inner, 6).keys()];
    if (!children.length) {
      const refs = inner.map((line) => /^ {6}\$ref: '#\/components\/schemas\/(\w+)'|^ {8}- \$ref: '#\/components\/schemas\/(\w+)'/.exec(line)).map((match) => match?.[1] ?? match?.[2]).filter((ref): ref is string => Boolean(ref));
      if (refs.length === 1) children = [...propertyBlocks(schema(refs[0]!), 2).keys()];
    }
    out.push(...children.map((child) => `${key}.${child}`));
  }
  return out;
}

/* ------------------------------------------------ the admin's builders */

const plain = (value: unknown): value is Doc => typeof value === "object" && value !== null && !Array.isArray(value);
const pathsOf = (doc: Doc) => Object.entries(doc).flatMap(([key, value]) => [key, ...(plain(value) ? Object.keys(value).map((child) => `${key}.${child}`) : [])]);

/** The admin's edit: every number one higher, every switch the other way (ids and texts stay, so lists keep their items). */
function edit(value: unknown): unknown {
  if (typeof value === "number") return value + 1;
  if (typeof value === "boolean") return !value;
  if (Array.isArray(value)) return value.map(edit);
  if (plain(value)) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, edit(inner)]));
  return value;
}

const SENTINEL = { scsU5: "stored value the save must keep" };
function withSentinels(doc: Doc, paths: readonly string[]): Doc {
  const next = structuredClone(doc);
  for (const path of paths) {
    const [top, child] = path.split(".") as [string, string | undefined];
    if (child === undefined) { next[top] = structuredClone(SENTINEL); continue; }
    next[top] = { ...(plain(next[top]) ? next[top] : {}), [child]: structuredClone(SENTINEL) };
  }
  return next;
}
const at = (doc: Doc, path: string) => path.split(".").reduce<unknown>((value, part) => (plain(value) ? value[part] : undefined), doc);

// v0.18.222 (contract.json#pickupLock.adminRead): pickupLock.source is served only (own | standard | default), never stored.
const STAMPS = ["version", "publishedAt", "usesStandard", "zoneId", "pickupLock.source"] as const;
const ZONE = "Z001";
const NOW = "2026-10-19T08:00:00Z";
const appState = appConfigState({ now: NOW });
const settings = defaultCountrySettings("SE");
const countryInput = {
  tips: settings.tips.filter((tip) => tip.enabled).map((tip) => tip.amount),
  raiseSteps: settings.raiseSteps.filter((step) => step.enabled).map((step) => step.amount),
  driverBonus: { defaultLimit: settings.driverBonusLimit, hardMax: settings.driverBonusLimit * 2 },
  driverPayChangeMax: settings.driverPayChangeMax, bonusCampaignMax: settings.bonusCampaignMax, personLimits: settings.personLimits,
  onTripMinDonePct: settings.onTripMinDonePct, chainLateFreeCancelMin: settings.chainLateFreeCancelMin, calls: settings.calls, chat: settings.chat, driverSound: settings.driverSound,
  dontMatchAgain: settings.dontMatchAgain, walletCreditMax: settings.walletCreditMax, maxRiderDebt: settings.maxRiderDebt,
  driverOwesLimit: settings.driverOwesLimit, driverPayRequest: settings.driverPayRequest, emergencyNumbers: settings.emergencyNumbers, sosContactsSms: settings.sosContactsSms, smsSignIn: settings.smsSignIn, riderFeeStripe: settings.riderFeeStripe, biometricSignIn: settings.biometricSignIn,
};

/** The keys each admin publish of an app document passes to patchChanged (liveSettings.ts publishAppParts callers). */
const RIDER_WRITERS: Record<string, readonly string[]> = { dispatch: OWNED.dispatch.rider, settings: OWNED.settings.rider, content: OWNED.content.rider, tipsAndLimits: ["tipRules"], paymentsAndLanguages: ["paymentMethods", "languages", "wallet"] };
const DRIVER_WRITERS: Record<string, readonly string[]> = { dispatch: OWNED.dispatch.driver, settings: OWNED.settings.driver, content: OWNED.content.driver, paymentsAndLanguages: ["paymentMethods", "languages"] };

type Entry = {
  schema: string;
  /** What the admin's builder writes (stamps left out). */
  built: Doc;
  /** Only these top-level keys are written by a save (app documents); undefined = the whole built document. */
  writers?: Record<string, readonly string[]>;
  /** Owned too, but only written when set (a default leaves them out of the built document). */
  ownedWhenSet?: readonly string[];
  /** Contract fields the admin deliberately never sends (each with its reason); checked absent from every save. */
  notSent?: readonly string[];
  /** Not written by the admin: a save keeps the stored value. */
  kept: readonly string[];
  /** The real save merge: the stored document and the built one in, the document sent out. */
  save: (stored: Doc, built: Doc, keys?: readonly string[]) => Doc;
};

const merge = (stored: Doc, built: Doc, keys?: readonly string[]) => patchChanged(stored, built, edit(built) as Doc, keys);

const ENTRIES: Entry[] = [
  {
    schema: "PricingDocument",
    built: pricingDocumentOf(defaultZoneBook(ZONE), ZONE, null),
    // v0.18.222 (contract.json#pickupLock): written only when edited or already the document's own (pricing/pickupLock.ts).
    ownedWhenSet: ["minTripMeters", "pickupLock", "pickupLock.meters"],
    kept: ["surge.maxMultiplier", "surge.notifyDrivers"],
    // The real publish path (liveSettings.ts publishPricing): the admin's change over the stored document, then withPickupLock.
    save: (stored, built, keys) => withoutRemovedPricingKeys(withPickupLock(merge(stored, built, keys), defaultZoneBook(ZONE).fees.pickupLock).document),
  },
  {
    schema: "DispatchDocument",
    built: dispatchDocumentOf(liveRules(emptyDispatchBook(), ZONE), ZONE, null),
    // v0.18.219 (contract.json#oldPositionOffers.setting): exclusive.oldPositionSeconds is written when not the default 8 or already stored.
    // v0.18.241 (contract.json#dispatchReoffer, job 34): reoffer is written when it is not the start values or already stored.
    ownedWhenSet: ["reoffer", "reoffer.afterExclusive", "reoffer.afterRadar", "reoffer.as", "reoffer.othersFirst", "reoffer.waitSeconds", "exclusive.oldPositionSeconds", "limits.maxPickupKm", "neighbours.afterStep", "liveTraffic", "liveTraffic.offRouteMeters", "liveTraffic.offRouteSeconds", "liveTraffic.behindMinutes", "liveTraffic.roadLines", "livePickupEta", "livePickupEta.pollAfterSeconds", "livePickupEta.staleAfterSeconds", "livePickupEta.freshFixSeconds", "guestBooking"],
    kept: ["radar.steps", "radar.reaskAfterSeconds", "exclusive.steps", "exclusive.reaskAfterSeconds",
      // v0.18.219 (contract.json#oldPositionOffers): the radar side has no admin setting; kept as stored.
      "radar.oldPositionSeconds",
      // v0.18.336 (contract.json#ownTurns.setting): no admin page writes it yet (its card waits); every save keeps what the server has.
      "ownTurns"],
    save: merge,
  },
  {
    schema: "CountryRules",
    built: countryRulesOf("SE", "SEK", countryInput, null),
    // v0.18.184 (contract.json#smsProviders): providerOrder is written only when the admin picks a non-default order.
    // v0.18.189 (contract.json#biometricSignIn): written only when not the default (on, no limit) or already stored.
    // v0.18.218 (contract.json#staleFix.setting): staleFixMaxMinutes is written when not the default 20 or already stored.
    // Decision 122 repair (leading 06:27): chat.awayPush is never sent: the server has no push yet and refuses On (awayPushNotBuilt.ts).
    notSent: ["chat.awayPush"],
    // v0.18.346 (contract.json#driverSound): driverSound is written when not the start values or already stored (driverSoundPart).
    ownedWhenSet: ["driverSound", "driverSound.tripVoice", "driverSound.offerSoundStart", "driverSound.tripEvents", "driverSound.deviceIssues", "driverSound.batteryWarnFirst", "driverSound.batteryWarnSecond", "driverSound.batteryWarnCritical", "driverSound.navigationVoice", "driverSound.navigationLower", "driverSound.alwaysPlayRequests", "driverSound.flash", "driverSound.torch", "driverSound.vibrate", "driverSound.volume", "staleFixMaxMinutes", "smsSignIn.providerOrder", "smsSignInOtherCountries.providerOrder", "biometricSignIn", "biometricSignIn.enabled", "biometricSignIn.maxAgeDays", "biometricSignIn.askScreen", "biometricSignIn.invitePush", "biometricSignIn.askAgainDays", "biometricSignIn.autoScan", "biometricSignIn.keepAfterSignOut"],
    // v0.18.134 accountDeletion: written by Riders › Account deletion requests only (live/accountDeletion.ts); kept by the Tips & limits save.
    kept: ["payoutMode", "payoutSchedule", "calls.adminCallRoles", "calls.phoneProvider", "accountDeletion", "accountDeletion.eraseEnabled", "accountDeletion.eraseAfterDays", "smsSignInOtherCountries", "smsSignInOtherCountries.enabled", "smsSignInOtherCountries.dailyCap", "smsSignInOtherCountries.perCodeDailyCap", "smsSignInOtherCountries.perMinuteCap", "smsSignInOtherCountries.blockedCallingCodes",
      // v0.18.209 (contract.json#moveraCredit.switch): written by Payouts › Movera discount credit only (live/LiveMoveraCredit.tsx).
      "moveraCredit", "moveraCredit.enabled",
      // v0.18.209 owner D6 (contract.json#moveraCredit.weeklyCap, .pairs): written by the same card (live/LiveCreditCap.tsx).
      "moveraCredit.weeklyCapPerDriver", "moveraCredit.pairTripsPerWeek",
      // v0.18.209 owner 2026-12-11 (contract.json#moveraCredit.taximeter.setting): written by the same card (live/LiveTaximeterLine.tsx).
      "moveraCredit.taximeterLine",
      // v0.18.208 (contract.json#mapCars.settings): written through PUT /admin/maps/cars-on-roads only; no screen here yet.
      // Every mapCars field of the contract copy is kept the same way, so the list is read from the copy.
      ...contractPaths("CountryRules").filter((path) => path === "mapCars" || path.startsWith("mapCars.")),
      // v0.18.213 (contract.json#promotions.setting): written by Riders › Promotions only (riders/promotionForm/countrySetting.ts).
      "promotions", "promotions.enabled",
      // v0.18.229 (contract.json#appPaymentMethods.switch): written by Settings › Pay in the app only (config/AppPaymentMethodsPanel.tsx).
      ...contractPaths("CountryRules").filter((path) => path === "appPaymentMethods" || path.startsWith("appPaymentMethods."))],
    save: (stored) => countryRulesOf("SE", "SEK", countryInput, stored),
  },
  {
    schema: "RiderAppConfig",
    built: riderAppConfig(ZONE, appState) as unknown as Doc,
    writers: RIDER_WRITERS,
    // v0.18.228 (contract.json#debtWallet.settings; P3 step 7): Dispatch › Card debt tries writes it once the zone has its own value (never set = not sent).
    ownedWhenSet: ["cardDebtRetry"],
    kept: [
      // v0.18.204 (contract.json#livePickupEta.riderConfig): served by the server from the dispatch switch; a stored value is kept as is.
      "features.livePickupEta",
      // v0.18.205 (contract.json#guestBooking.flag): served by the server from the dispatch switch (default on).
      "features.guestBooking",
      // v0.18.229 (contract.json#promotions.vouchers.riderConfig): served by GET /rider/config from the country's promotions switch; the admin never writes it.
      "vouchersEnabled",
      // v0.18.257 (decision 180): built on claude/acct2-b-walk-toprated (Dispatch › Safety). On this branch the admin does not
      // build them, so a served value is kept as is.
      "walkToPickup", "walkToPickup.maxMeters", "topRatedRow",
      "currency", "timeZone", "country", "catalog", "catalog.categories", "tips", "raiseSteps", "promoCap", "pickupFee", "pickupFee.byCategory",
      "booking.reservationsOn", "cancelFees.driverSharePct", "cancelFees.earlyEnd", "waiting", "waiting.freeWaitMin", "waiting.perMin",
      "waiting.noShowAfterMin", "waiting.noShowFee", "waiting.byCategory", "waiting.cancelAfterArrivedIsNoShow", "waiting.farPickup",
      "waiting.rideTypes", "waiting.stopFreeWaitMin", "waiting.perMinShown", "rideCheck", "rideCheck.stopMinutes", "rideCheck.offRouteKm",
      "rideCheck.endFarMeters", "rideCheck.noAnswerSeconds", "rideCheck.repeatMinutes", "rideCheck.noAnswerAlarm", "rideCheck.scanEverySeconds",
      // v0.18.233 (job 32): the switches are written in the driver document; the rider document keeps what it has.
      "rideCheck.farCheckOn", "rideCheck.stopCheckOn", "rideCheck.routeCheckOn", "rideCheck.longerCheckOn", "rideCheck.crashCheckOn",
      "appUpdate.storeUrl", "raisePrice", "raisePrice.maxFactor", "dontMatchAgain", "routeChange", "paymentOptions", "emergencyNumbers",
      // v0.18.154 P16c: written by Settings › Minimum app version (config/AppUpdatePanel.tsx) only; kept by every other save.
      "appUpdate.minVersion", "appUpdate.storeUrls",
      // v0.18.144 live location: the admin writes share and adjustPickupMeters; sendEverySeconds stays the server's (dispatch/rules/liveLocation.ts).
      "liveLocation.sendEverySeconds",
    ],
    save: merge,
  },
  {
    schema: "DriverAppConfig",
    built: driverAppConfig(ZONE, appState) as unknown as Doc,
    writers: DRIVER_WRITERS,
    // Job 21, v0.18.236 (contract.json#longRide): Dispatch › Rides & stops › Long ride writes it once the zone has its own value (never set = not sent = off).
    ownedWhenSet: contractPaths("DriverAppConfig").filter((path) => path === "longRide" || path.startsWith("longRide.")),
    kept: [
      "currency", "timeZone", "country", "catalog", "catalog.categories", "offers.exclusiveReasons", "pickupPay", "pickupPay.offers", "pickupPay.display",
      "pickupPay.byCategory", "pickupPay.perKm", "pickupPay.perMin", "pickupPay.freeKm", "pickupPay.freeMin", "pickupPay.ranges", "pickupPay.maxPerRide",
      "driverBonus", "driverBonus.defaultLimit", "driverBonus.hardMax", "appUpdate.storeUrl", "dontMatchAgain", "paymentOptions",
      "emergencyNumbers", "sosContactsSms", "sosContactsSms.connected",
      // v0.18.233 (job 32): "Possible crash" is not active yet: no switch, never sent, a stored value stays.
      "rideCheck.crashCheckOn",
      // v0.18.155 driver profile: the server serves the zone's rider-document driverProfile in the driver document; the admin never writes it there.
      "driverProfile", "driverProfile.reviews",
      // v0.18.154 P16c: written by Settings › Minimum app version (config/AppUpdatePanel.tsx) only; kept by every other save.
      "appUpdate.minVersion", "appUpdate.storeUrls",
      // v0.18.271 / v0.18.272 bank payouts switch: no admin page writes it yet; every save keeps what the server has.
      "bankPayouts",
      // v0.18.281 (contract.json#driverBankDetails.zoneMode): changed only by its own switch (live/bankDetailsMode.ts), like bankPayouts.
      "bankDetails", "bankDetails.mode",
      // v0.18.346 (contract.json#driverSound.apps): the server serves the zone's CountryRules.driverSound in the driver document; the admin never writes it there.
      "driverSound",
    ],
    save: merge,
  },
  {
    schema: "OnboardingSettings",
    built: wireDocument(defaultDoc("SE")) as unknown as Doc,
    kept: ["documentTypes"],
    // v0.18.164 (vehicleRules.maxAge): the editor writes them when the admin turns the car age on (FR by default; SE has none).
    // v0.18.166 (signupV2): the editor writes them when the admin changes a sign-up field or a Recto verso switch.
    ownedWhenSet: ["vehicles.maxAgeYears", "vehicles.hybridElectricExempt", "signUpFields", "signUpFields.dateOfBirth", "signUpFields.personalNumber", "signUpFields.taxiLicenseNumber", "signUpFields.language", "signUpFields.address", "twoSidedTypes"],
    save: merge,
  },
];

function ownedOf(entry: Entry): Set<string> {
  const keys = entry.writers ? new Set(Object.values(entry.writers).flat()) : null;
  const built = pathsOf(entry.built).filter((path) => !keys || keys.has(path.split(".")[0]!));
  return new Set([...built, ...(entry.ownedWhenSet ?? [])].filter((path) => !(STAMPS as readonly string[]).includes(path)));
}

for (const entry of ENTRIES) {
  test(`SCS U5 ${entry.schema}: every contract field is owned, kept or a server stamp (exactly one)`, () => {
    const contract = contractPaths(entry.schema);
    assert.ok(contract.length > 5, `${entry.schema}: the contract copy was not read (${contract.length} fields)`);
    const owned = ownedOf(entry);
    const kept = new Set(entry.kept);
    const stamps = new Set<string>(STAMPS);
    const problems: string[] = [];
    for (const path of contract) {
      const lists = [owned.has(path) && "owned", kept.has(path) && "kept", stamps.has(path) && "server stamp", (entry.notSent ?? []).includes(path) && "not sent"].filter(Boolean);
      if (lists.length === 0) problems.push(`${path}: in no list (classify it: owned by the builder, kept, or a server stamp)`);
      if (lists.length > 1) problems.push(`${path}: in ${lists.join(" and ")}`);
    }
    const known = new Set(contract);
    for (const path of [...entry.kept, ...(entry.ownedWhenSet ?? [])]) if (!known.has(path)) problems.push(`${path}: listed but not a contract field of ${entry.schema}`);
    assert.deepEqual(problems, []);
  });

  test(`SCS U5 ${entry.schema}: a field the admin never sends is absent from every save`, () => {
    const sent: string[] = [];
    for (const path of entry.notSent ?? []) if (at(entry.built, path) !== undefined || at(entry.save(withSentinels(entry.built, [path]), entry.built, undefined), path) !== undefined) sent.push(path);
    assert.deepEqual(sent, []);
  });

  test(`SCS U5 ${entry.schema}: every kept field survives the admin's save of the stored document`, () => {
    const stored = withSentinels(entry.built, entry.kept);
    const runs: [string, readonly string[] | undefined][] = entry.writers ? Object.entries(entry.writers).filter(([, keys]) => keys.length) : [["save", undefined]];
    const lost: string[] = [];
    for (const [writer, keys] of runs) {
      const sent = entry.save(stored, entry.built, keys);
      for (const path of entry.kept) if (JSON.stringify(at(sent, path)) !== JSON.stringify(at(stored, path))) lost.push(`${writer}: ${path}`);
    }
    assert.deepEqual(lost, []);
  });
}

test("SCS U5 CountryRules: the top level is exactly the panel keys + the Standard-only kept keys (the F1 by-hand count 17 + 4 = 21)", () => {
  const top = contractPaths("CountryRules").filter((path) => !path.includes("."));
  assert.deepEqual([...top].sort(), [...new Set([...COUNTRY_RULES_PANEL_KEYS, ...COUNTRY_RULES_STANDARD_ONLY_KEPT, ...COUNTRY_RULES_DRAFT_STANDARD_ONLY])].sort());
});

test("v0.18.222 pickupLock (Fable 2 M11): a pricing save of a changed zone never sends the served pickupLock back", () => {
  const stored = { ...pricingDocumentOf(defaultZoneBook(ZONE), ZONE, null), pickupLock: { meters: 150, source: "standard" } } as Doc;
  const before = pricingDocumentOf(defaultZoneBook(ZONE), ZONE, stored);
  const after = edit(before) as Doc;
  const lock: PickupLockState = { meters: 150, source: "standard", served: 150 };
  // The real publish path (liveSettings.ts publishPricing): only what the admin changed goes over the stored document.
  const sent = withPickupLock(patchChanged(stored, before, after), lock);
  assert.notDeepEqual(sent.document["categories"], stored["categories"], "the admin's price change is sent");
  assert.equal("pickupLock" in sent.document, false, "untouched: left out, the server keeps what it stores (an inherited value stays inherited)");
  assert.deepEqual(sent.removeKeys, []);
  // Off (0) stored as the zone's own (admin decision 2026-12-15, option A): re-sent as the stored { meters: 0 }, never
  // replaced by the default 300 and never with source.
  const off = { ...stored, pickupLock: { meters: 0, source: "own" } } as Doc;
  const offLock: PickupLockState = { meters: 0, source: "own", served: 0 };
  assert.deepEqual(withPickupLock(patchChanged(off, before, after), offLock).document["pickupLock"], { meters: 0 });
  // A changed value is sent as { meters } only (source is served only).
  assert.deepEqual(withPickupLock(patchChanged(off, before, after), { ...offLock, meters: 120 }).document["pickupLock"], { meters: 120 });
});
