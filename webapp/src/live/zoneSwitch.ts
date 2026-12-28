import { contractAtLeast } from "../dispatch/rideCheckServer.ts";
import { countryOfStandard, liveDocumentOf, readDraft, SettingsChanged, unpublishedKeys, type ConfigHttp, type Doc, type Draft } from "./configDocs.ts";
import { switchCodeOf } from "./twoFactor.ts";

/**
 * A zone's switch that only a Super admin changes, kept in DriverAppConfig: the bank payouts (contract.json#bankPayouts,
 * v0.18.271, v0.18.272, v0.18.300: live/bankPayouts.ts) and how drivers give their bank (v0.18.281,
 * contract.json#driverBankDetails.modeSwitch: live/bankDetailsMode.ts). Missing = off, the country's Standard is not used.
 * The page shows the live value the server has and never one of its own: a value that could not be read is not shown as off
 * and cannot be changed. The server decides who may change it; these checks only keep the page from asking for what it
 * would refuse.
 */

/**
 * read: the live value. unread: the server's value is not known. no_server: this server has no switch.
 * country: a country's Standard, where it is not switched (contract.json#bankPayouts.standardRefused).
 * standard: the zone has no settings of its own, so it is off. draft_waiting: other saved changes of this zone wait to
 * be published and would go live with the switch. change_waiting: a change of the switch itself is saved but not
 * published (`on` = live, `asked` = saved, `others` = other saved changes wait too); no other admin can publish then.
 */
export type SwitchRead =
  | { state: "read"; on: boolean }
  | { state: "draft_waiting"; on: boolean }
  | { state: "change_waiting"; on: boolean; asked: boolean; others: boolean }
  | { state: "unread" }
  | { state: "no_server" }
  | { state: "country" }
  | { state: "standard" };
export type SwitchChange = { on: boolean; note: string; proof: { totpCode: string } | { recoveryCode: string } };
export type SwitchAnswer = { ok: SwitchChange } | { refused: "not_editable" | "same" | "reason" | "code" };
export type SwitchRefusal = "superOnly" | "publishOnly" | "perZone" | "wrongCode" | "notEnrolled" | "locked" | "reasonNeeded";

const DOC = "driver_app_config";

export function switchEditable(read: SwitchRead, role: string | null | undefined): boolean {
  return read.state === "read" && role === "super";
}

/** What may be done with a change that waits: with other saved changes beside it, a publish would make those live too. */
export function switchWaiting(read: SwitchRead, role: string | null | undefined): { publish: boolean; undo: boolean } {
  const mine = read.state === "change_waiting" && role === "super";
  return { publish: mine && !read.others, undo: mine };
}

/** What a Super admin asked for, checked before anything is sent. */
export function switchRequest({ read, role, on, reason, code }: { read: SwitchRead; role: string | null | undefined; on: boolean; reason: string; code: string }): SwitchAnswer {
  const open = switchEditable(read, role) || switchWaiting(read, role).publish;
  if (!open || (read.state !== "read" && read.state !== "change_waiting")) return { refused: "not_editable" };
  if (read.on === on) return { refused: "same" };
  const note = reason.trim();
  if (note.length < 3 || note.length > 300) return { refused: "reason" };
  const proof = switchCodeOf(code, false);
  return proof ? { ok: { on, note, proof } } : { refused: "code" };
}

/** The server's own draft document, without its mark. */
function own(draft: Draft): Doc {
  const document = structuredClone(draft.document);
  delete document["usesStandard"];
  return document;
}

/**
 * One switch: `key` and `field` in the document, the field's values for on and off, the first contract version whose
 * server keeps it on every save and asks the code once at the publish, its own refusal of a restore or the
 * Standard, and (zoneOnly) of a value saved on a country's Standard.
 */
export type ZoneSwitchSpec = { key: string; field: string; on: unknown; off: unknown; since: string; publishOnly: string; zoneOnly?: string };

export function zoneSwitch({ key, field, on: onValue, off: offValue, since, publishOnly, zoneOnly }: ZoneSwitchSpec) {
  /** The stored switch: missing = off; null = something that is neither on nor off. */
  function storedOn(document: Doc): boolean | null {
    const part = document[key];
    if (part === undefined) return false;
    if (typeof part !== "object" || part === null || Array.isArray(part)) return null;
    const value = (part as Doc)[field];
    if (value === undefined || value === offValue) return false;
    return value === onValue ? true : null;
  }

  /** `live`: the zone's newest published document, null = it has none of its own, undefined = it could not be read. */
  function of(draft: Draft | null, live: Doc | null | undefined, serverContract: string | null | undefined): SwitchRead {
    if (typeof serverContract !== "string" || !contractAtLeast(serverContract, "0.0.0")) return { state: "unread" };
    if (!contractAtLeast(serverContract, since)) return { state: "no_server" };
    if (live === undefined) return { state: "unread" };
    if (!draft || draft.usesStandard === true || live === null) return { state: "standard" };
    const on = storedOn(live);
    if (on === null) return { state: "unread" };
    // A draft that leaves the switch out keeps the live value (contract.json#bankPayouts.kept).
    const asked = key in draft.document ? storedOn(draft.document) : on;
    if (asked === null) return { state: "unread" };
    const others = unpublishedKeys(draft.document, live).some((one) => one !== key);
    if (asked !== on) return { state: "change_waiting", on, asked, others };
    return { state: others ? "draft_waiting" : "read", on };
  }

  /** A change of the switch is saved in `draft` and not live: the server refuses every publish without the code. */
  function changeWaits(draft: Draft | null, live: Doc | null | undefined): boolean {
    return Boolean(draft && !draft.usesStandard && live && key in draft.document && storedOn(draft.document) !== storedOn(live));
  }

  async function readZone(http: ConfigHttp, zoneId: string) {
    const [contract, draft, live] = await Promise.all([http.serverContract ? http.serverContract() : null, readDraft(http, DOC, zoneId), liveDocumentOf(http, DOC, zoneId)]);
    return { draft, live, read: of(draft, live, contract) };
  }

  /** Reads the zone's value from the server. Never throws and never writes: a failed read is "unread". */
  async function load(http: ConfigHttp, zoneId: string): Promise<SwitchRead> {
    if (countryOfStandard(zoneId)) return { state: zoneOnly ? "country" : "standard" };
    try {
      return (await readZone(http, zoneId)).read;
    } catch {
      return { state: "unread" };
    }
  }

  const refusals: Readonly<Record<string, { status: number; word: SwitchRefusal }>> = {
    super_admin_only: { status: 403, word: "superOnly" },
    [publishOnly]: { status: 409, word: "publishOnly" },
    ...(zoneOnly ? { [zoneOnly]: { status: 409, word: "perZone" as const } } : {}),
    invalid_totp_code: { status: 403, word: "wrongCode" },
    totp_not_enrolled: { status: 403, word: "notEnrolled" },
    sign_in_locked: { status: 429, word: "locked" },
    reason_required: { status: 400, word: "reasonNeeded" },
  };
  /** The word for a refusal of the server; null = not one of the switch's own, the usual error text is shown. */
  function refusal(error: unknown): SwitchRefusal | null {
    const { status, reason } = (error ?? {}) as { status?: number; reason?: string | null };
    const known = reason && Object.hasOwn(refusals, reason) ? refusals[reason] : undefined;
    return known && known.status === status ? known.word : null;
  }

  /** Sends one call; a document that changed since it was read is SettingsChanged, every other refusal stays as it is. */
  async function sent<T>(call: Promise<T>): Promise<T> {
    try {
      return await call;
    } catch (error) {
      throw (error as { status?: number } | null)?.status === 409 && !refusal(error) ? new SettingsChanged() : error;
    }
  }

  /**
   * MONEY: saves the change (only the switch differs from the server's document) and publishes it with the reason and the
   * code, which is asked once, at the publish. Everything is read again first: another value than the one the admin saw,
   * or other saved changes, stop it before anything is sent. A refused publish leaves the change waiting (nothing live).
   */
  async function publish(http: ConfigHttp, zoneId: string, { on, note, proof }: SwitchChange): Promise<void> {
    const { draft, read } = await readZone(http, zoneId);
    const waits = read.state === "change_waiting" && !read.others && read.asked === on;
    if (!draft || !(waits || (read.state === "read" && read.on !== on))) throw new SettingsChanged();
    let version = draft.version;
    if (!waits) {
      const document = { ...own(draft), [key]: { ...(draft.document[key] as Doc | undefined), [field]: on ? onValue : offValue } };
      version = (await sent(http.put<Draft>(`/admin/config/${DOC}`, { expectedVersion: version, zoneId, document }))).version;
    }
    await sent(http.post(`/admin/config/${DOC}/publish`, { expectedVersion: version, zoneId, note, ...proof }));
  }

  /** Puts the live value back in the saved draft; its other changes stay and nothing is published. */
  async function undo(http: ConfigHttp, zoneId: string): Promise<void> {
    const { draft, live, read } = await readZone(http, zoneId);
    if (!draft || !live || read.state !== "change_waiting") throw new SettingsChanged();
    const document = own(draft);
    delete document[key];
    // Live has no value: the draft must have none either, and only a named key is really left out.
    const back = key in live ? { document: { ...document, [key]: structuredClone(live[key]) } } : { document, removeKeys: [key] };
    await sent(http.put(`/admin/config/${DOC}`, { expectedVersion: draft.version, zoneId, ...back }));
  }

  return { of, changeWaits, load, refusal, publish, undo };
}
