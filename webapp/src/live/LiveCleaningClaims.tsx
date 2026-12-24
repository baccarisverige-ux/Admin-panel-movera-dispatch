import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, uiLocale } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { liveMoney, parseMinor, shortDateTime } from "./format";
import { ErrorLine } from "./ui";
import { CLAIM_STATES, approveClaim, approveMaxMinor, claimOf, claimsOf, decideAllowed, listPath, photoPath, refuseClaim, waitingForStaff, type CleaningClaim, type ClaimPhoto, type ClaimState } from "./cleaningClaims";

/** Contract 0.18.259: the claims list (waiting for staff first), one claim's photos and words, approve or refuse. */
const STATE_LABEL: Record<ClaimState, string> = {
  get asked() { return tr("Waiting for support"); },
  get approved() { return tr("Approved: waiting for the customer"); },
  get refused() { return tr("Refused"); },
  get paid() { return tr("Paid"); },
  get disagreed() { return tr("Customer does not agree"); },
  get no_answer() { return tr("No answer from the customer"); },
  get upheld() { return tr("Upheld"); },
};

export function LiveCleaningClaims() {
  const { client, admin } = useLiveSession();
  const canEdit = Boolean(admin?.permissions.includes("finance.edit"));
  const [state, setState] = useState<string>("waiting");
  const [open, setOpen] = useState<string | null>(null);
  // A decided claim may leave the shown list (e.g. Waiting for support): what was done is said here, above the list.
  const [done, setDone] = useState("");
  const states = state === "waiting" ? waitingForStaff : state === "all" ? [""] : [state];
  const list = useInfiniteQuery({
    queryKey: ["live", "cleaning-claims", state],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const pages = await Promise.all(states.map((s) => client.json<unknown>(listPath({ state: s || undefined, cursor: pageParam }))));
      const parts = pages.map(claimsOf);
      return { items: parts.flatMap((p) => p.items).sort((a, b) => b.askedAt.localeCompare(a.askedAt)), nextCursor: states.length === 1 ? parts[0]!.nextCursor : null };
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="dx-card" data-testid="cleaning-claims">
      <label className="op-inline">
        <span>{tr("Show")}</span>
        <select aria-label={tr("Show")} value={state} onChange={(e) => setState(e.target.value)}>
          <option value="waiting">{tr("Waiting for support")}</option>
          {CLAIM_STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
          <option value="all">{tr("All")}</option>
        </select>
      </label>
      {done ? <p role="status" data-testid="cleaning-claims-done">{done}</p> : null}
      {list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
      {!list.isLoading && !list.error && items.length === 0 ? <p className="dx-calm" data-testid="cleaning-claims-empty">{tr("No claims here.")}</p> : null}
      <ul className="cc-list">
        {items.map((claim) => (
          <li key={claim.claimId} data-testid="cleaning-claim-row">
            <button type="button" className="link-action" data-command="admin.server.cleaningClaims" aria-expanded={open === claim.claimId} onClick={() => setOpen(open === claim.claimId ? null : claim.claimId)}>
              {liveMoney(claim.amountAsked)} · {STATE_LABEL[claim.state]}
            </button>
            {" · "}<Link to={`/trips/${encodeURIComponent(claim.tripId)}`}>{claim.tripId}</Link>
            {claim.driverId ? <>{" · "}<Link to={`/drivers/${encodeURIComponent(claim.driverId)}`}>{claim.driverFirstName ?? claim.driverId}</Link></> : null}
            {claim.zoneId ? <span className="live-muted"> · {claim.zoneId}</span> : null}
            <span className="live-muted"> · {shortDateTime(claim.askedAt, uiLocale())}</span>
            {open === claim.claimId ? <ClaimDetail claimId={claim.claimId} canEdit={canEdit} onDone={setDone} /> : null}
          </li>
        ))}
      </ul>
      {list.hasNextPage ? <button type="button" className="secondary-btn" data-command="admin.server.cleaningClaims" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{tr("Load more")}</button> : null}
    </section>
  );
}

function ClaimDetail({ claimId, canEdit, onDone }: { claimId: string; canEdit: boolean; onDone: (text: string) => void }) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const path = `/admin/cleaning-claims/${encodeURIComponent(claimId)}`;
  const one = useQuery({ queryKey: ["live", "cleaning-claim", claimId], queryFn: async () => claimOf(await client.json<unknown>(path)) });
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const claim = one.data;
  if (one.error) return <ErrorLine error={one.error} onRetry={() => void one.refetch()} />;
  if (!claim) return <p className="state-line">{tr("Loading.")}</p>;
  const max = approveMaxMinor(claim);
  const minor = parseMinor(amount, claim.amountAsked.currency);
  const amountIssue = amount.trim() === "" ? null : minor === null || minor < 1 ? tr("Write an amount.") : minor > max ? tr("At most {0}.", [liveMoney({ amountMinor: max, currency: claim.amountAsked.currency })]) : null;
  const after = async (done: CleaningClaim | null, text: string) => {
    onDone(text); setAmount(""); setNote("");
    if (done) queryClient.setQueryData(["live", "cleaning-claim", claimId], done);
    await queryClient.invalidateQueries({ queryKey: ["live", "cleaning-claims"] });
  };
  const run = (work: () => Promise<void>) => { setBusy(true); setError(null); onDone(""); void work().catch(setError).finally(() => setBusy(false)); };
  return (
    <div className="cc-detail" data-testid="cleaning-claim-detail">
      <p><strong>{tr("Asked")}:</strong> {liveMoney(claim.amountAsked)}{claim.maxAmount ? <span className="live-muted"> ({tr("highest allowed: {0}", [liveMoney(claim.maxAmount)])})</span> : null}</p>
      {claim.amountApproved ? <p><strong>{tr("Approved")}:</strong> {liveMoney(claim.amountApproved)}</p> : null}
      {claim.answerBy ? <p><strong>{tr("Customer answers by")}:</strong> {shortDateTime(claim.answerBy, uiLocale())}</p> : null}
      <p><strong>{tr("Driver's words")}:</strong> {claim.words}</p>
      {claim.riderWords ? <p><strong>{tr("Customer's words")}:</strong> {claim.riderWords}</p> : null}
      {claim.adminNote ? <p><strong>{tr("Support note")}:</strong> {claim.adminNote}</p> : null}
      <div className="cc-photos">{claim.photos.map((photo) => <ClaimPhotoView key={photo.photoId} claimId={claim.claimId} photo={photo} />)}</div>
      {decideAllowed(claim.state) && canEdit ? (
        <div className="op-inline wrap" data-testid="cleaning-claim-decide">
          <label className="op-money"><input aria-label={tr("Amount to approve")} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={liveMoney({ amountMinor: max, currency: claim.amountAsked.currency })} /></label>
          <input aria-label={tr("Note")} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={tr("Note (needed to refuse)")} />
          <button type="button" className="dash-btn small" data-command="admin.server.cleaningClaimApprove" disabled={busy || minor === null || Boolean(amountIssue)}
            onClick={() => run(async () => { const done = await approveClaim(client, claim.claimId, minor!, note); await after(done, tr("Approved: {0}.", [liveMoney(done?.amountApproved ?? { amountMinor: minor!, currency: claim.amountAsked.currency })])); })}>{tr("Approve")}</button>
          <button type="button" className="secondary-btn small" data-command="admin.server.cleaningClaimRefuse" disabled={busy || !note.trim()}
            onClick={() => run(async () => { const done = await refuseClaim(client, claim.claimId, note); await after(done, tr("Refused.")); })}>{tr("Refuse")}</button>
          {amountIssue ? <small className="fee-note" role="alert" data-testid="cleaning-claim-amount-issue">{amountIssue}</small> : null}
        </div>
      ) : null}
      <ErrorLine error={error} />
    </div>
  );
}

/** A claim photo, read with the admin's own sign-in (finance.read), shown from a local blob URL. */
function ClaimPhotoView({ claimId, photo }: { claimId: string; photo: ClaimPhoto }) {
  const { client } = useLiveSession();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let alive = true;
    client.blob(photoPath(photo, claimId)).then(({ blob }) => { if (!alive) return; made = URL.createObjectURL(blob); setUrl(made); }, () => alive && setFailed(true));
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [client, claimId, photo]);
  if (failed) return <span className="live-muted" data-testid="cleaning-claim-photo-failed">{tr("The photo could not be read.")}</span>;
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={tr("Claim photo")} className="cc-photo" data-testid="cleaning-claim-photo" /></a> : <span className="live-muted">{tr("Loading.")}</span>;
}
