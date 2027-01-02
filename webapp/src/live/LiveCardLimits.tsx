import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { tr, trx, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { CARD_LIMITS_RULE, SOURCE_LABEL, cardLimitsErrorText, limitNumber, limitProblem, limitsPairProblem, loadCardLimits, loadRiderCardBlock, saveCardLimits, unblockRiderCards, type CardLimits } from "./cardLimits";

/**
 * v0.18.226 (Fable security H2, owner Q1; contract.json#cardPayments.cardTestingLimits): Payments › Card › Card attempt
 * limits (read finance.read, change settings.publish with a reason) and, on the rider page, the rider's card block with
 * Unblock (finance.edit, with a reason). Every number and state is the server's.
 */
export const CARD_LIMITS_KEY = ["live", "card-limits"] as const;
const FIELDS = [
  { key: "perHour", label: "Refused attempts per hour" },
  { key: "perDay", label: "Refused attempts per day" },
  { key: "blockHours", label: "Block time (hours)" },
] as const;
type Field = (typeof FIELDS)[number]["key"];

export function LiveCardLimits() {
  const session = useLiveSessionMaybe();
  const canRead = session?.can("finance.read") ?? false;
  const canEdit = session?.can("settings.publish") ?? false;
  const queries = useQueryClient();
  const read = useQuery({ queryKey: CARD_LIMITS_KEY, enabled: Boolean(session) && canRead, queryFn: () => loadCardLimits(session!.client) });
  const [draft, setDraft] = useState<Record<Field, string> | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  if (!session || !canRead) return null;
  if (read.error) return <article className="panel" data-testid="card-limits"><ErrorLine error={read.error} onRetry={() => void read.refetch()} /></article>;
  const shown: CardLimits | null | undefined = read.data;
  if (!shown) return <article className="panel" data-testid="card-limits"><p className="state-line">{tr("Loading.")}</p></article>;
  const values: Record<Field, string> = draft ?? { perHour: String(shown.perHour), perDay: String(shown.perDay), blockHours: String(shown.blockHours) };
  const problems = FIELDS.map((f) => limitProblem(f.key, values[f.key]) ?? (f.key === "perDay" ? limitsPairProblem(values.perHour, values.perDay) : null));
  const save = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await saveCardLimits(session.client, { perHour: limitNumber(values.perHour), perDay: limitNumber(values.perDay), blockHours: limitNumber(values.blockHours) }, reason);
      setNotice(tr("Saved. The new limits count from the next card attempt."));
      setDraft(null);
      setReason("");
      await queries.invalidateQueries({ queryKey: CARD_LIMITS_KEY });
    } catch (error) {
      setNotice(cardLimitsErrorText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <article className="panel" data-testid="card-limits">
      <h3><ShieldAlert size={16} aria-hidden="true" /> {tr("Card attempt limits")}</h3>
      <p className="dx-note">{tr(CARD_LIMITS_RULE)}</p>
      {FIELDS.map((f, i) => (
        <label key={f.key} className="field">
          <span>{trx(f.label)}</span>
          <input aria-label={trx(f.label)} inputMode="numeric" value={values[f.key]} disabled={!canEdit} data-testid={`card-limits-${f.key}`} onChange={(event) => setDraft({ ...values, [f.key]: event.target.value })} />
          {problems[i] ? <small className="pl-warn">{problems[i]}</small> : null}
        </label>
      ))}
      <small>{tr("Last change {0}", [shortDateTime(shown.updatedAt, uiLocale())])}</small>
      {canEdit && draft ? (
        <>
          <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="button" className="dash-btn small" data-command="admin.server.cardLimitsSave" disabled={busy || problems.some(Boolean) || reason.trim().length < 3} onClick={() => void save()}>{tr("Save")}</button>
        </>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </article>
  );
}

/** One box per rider: what was said about one is not shown on the next one's page. */
export function LiveRiderCardBlock({ riderId }: { riderId: string }) {
  return <RiderCardBlockBox key={riderId} riderId={riderId} />;
}

function RiderCardBlockBox({ riderId }: { riderId: string }) {
  const session = useLiveSessionMaybe();
  const canRead = session?.can("finance.read") ?? false;
  const canEdit = session?.can("finance.edit") ?? false;
  const queries = useQueryClient();
  const key = ["live", "rider-card-block", riderId];
  const read = useQuery({ queryKey: key, enabled: Boolean(session) && canRead, queryFn: () => loadRiderCardBlock(session!.client, riderId) });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const block = read.data;
  // Nothing to say: no block, no refused attempt counted and no answer to read.
  if (!session || !canRead || !block || (!block.blocked && block.failuresLastDay === 0 && !notice)) return null;
  const unblock = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await unblockRiderCards(session.client, riderId, reason);
      setNotice(tr("Unblocked. The rider can pay by card again."));
      setReason("");
    } catch (error) {
      setNotice(cardLimitsErrorText(error));
    } finally {
      await queries.invalidateQueries({ queryKey: key });
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <section className="fd-box" data-testid="live-rider-card-block">
      <h3><ShieldAlert size={16} aria-hidden="true" /> {tr("Card attempts")}</h3>
      {block.blocked && block.until ? <p className="fd-banner red" role="alert">{tr("Card payments blocked until {0}: too many refused card attempts. Pay in car still works.", [shortDateTime(block.until, uiLocale())])}</p> : null}
      <p>{tr("Refused card attempts: {0} in the last hour, {1} in the last 24 hours.", [String(block.failuresLastHour), String(block.failuresLastDay)])}</p>
      {block.lastSources.length ? <ul className="rd-owed-trips">{block.lastSources.map((s, i) => <li key={`${s}-${i}`}>{trx(SOURCE_LABEL[s])}</li>)}</ul> : null}
      {block.blocked && canEdit ? (
        <>
          <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="button" className="dash-btn small ghost" data-command="admin.server.riderCardUnblock" disabled={busy || reason.trim().length < 3} onClick={() => void unblock()}>{tr("Unblock")}</button>
        </>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}
