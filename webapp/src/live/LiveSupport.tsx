import { useState } from "react";
import "../styles/support.css";
import { Link, useParams } from "react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, uiLocale } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { readUncounted } from "./listTotalParam";
import { ErrorLine, LoadMore } from "./ui";
import { ApiError } from "../api/httpClient";
import { TicketRide } from "./TicketRide";
import type { Page, ReadyReply, SupportSettings, SupportTicket } from "./types";
import { useMarketScope } from "../markets/useMarketScope";
import { zoneFilterOf } from "./zoneFilter";
import { deskCall, deskRefusal, settingsIssue } from "./supportDesk";
import { LiveAutoMessages } from "../support/autoMessages/LiveAutoMessages";
import { adminLabel } from "./format";
import { inboxPath, isRiderTicket, joinInboxPages, waitingSinceText } from "./supportInbox";
import { finishCall, notFinishedText, starsText, writerName } from "../support/chatDock/ticketState";
import "../styles/chatDock.css";
import { answerSent, editAnswerDraft, useAnswerDraft, type AnswerDraft } from "../support/chatDock/answerDrafts";
import { MoveraComposer } from "./MoveraComposer";
import { closeCall, showReopen, ticketTags } from "./moveraMessages";
import { FOLLOW_UP_DAYS_DEFAULT, followUpText, isDeletionTicket, openSinceText } from "./deletedAccounts";
import { noteOwnSettingsSave } from "../support/autoMessages/drafts";

/**
 * Live builds only (contract v0.9.0 §16; v0.18.15 §37 support desk, owner 2026-11-02 decisions/other-support-promos.md
 * QO-1 / QO-2 / QO-4 / QO-5): Admin › Support lists the tickets riders and drivers open in the apps, answers them
 * (the person answers back chat-style in the app), claims / assigns, changes the topic, marks waiting / solved,
 * reopens, opens a safety case, and keeps the topics and time limits per country (Support settings).
 */

const CATEGORY_LABEL: Record<string, string> = {
  ride_dispute: "Ride dispute",
  help: "Help",
  lost_item: "Lost item",
  payment: "Payment",
  account: "Account",
  safety: "Safety",
  other: "Other",
};
export const TOPIC_CODES = Object.keys(CATEGORY_LABEL);
const STATUS_LABEL: Record<SupportTicket["status"], string> = { open: "New", pending: "Waiting for them", resolved: "Solved", closed: "Closed" };

export function categoryLabel(code: string): string {
  // v0.18.188 (contract.json#deletionFollowUp.adminTicket): the server-only follow-up topic, never in TOPIC_CODES.
  if (isDeletionTicket(code)) return tr("Account deleted");
  // A topic this page does not know yet (a newer server): a neutral word, never the code nor another topic.
  const label = CATEGORY_LABEL[code] ?? "Unknown topic";
  return tr(label as Parameters<typeof tr>[0]);
}

/** v0.18.188: the red "Account deleted" mark with the open-since age (deletion follow-up tickets). */
function DeletionMark({ createdAt }: { createdAt: string }) {
  return <b className="danger-text" data-testid="ticket-deletion-mark">{tr("Account deleted")} · {openSinceText(createdAt, new Date())}</b>;
}

function when(iso: string): string {
  return new Date(iso).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
}

function LiveSupportSettings({ country }: { country: "SE" | "FR" | "TN" }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const saved = useQuery({ queryKey: ["live", "supportSettings", country], queryFn: () => client.json<SupportSettings>(`/admin/support/settings?country=${country}`) });

  const [draft, setDraft] = useState<SupportSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const current = draft ?? saved.data;
  if (saved.isLoading) return <p className="state-line">{tr("Loading.")}</p>;
  if (saved.error || !current) return <ErrorLine error={saved.error} onRetry={() => void saved.refetch()} />;
  const editable = can("settings.edit");
  const issue = settingsIssue(current);
  const patch = (next: Partial<SupportSettings>) => setDraft({ ...current, ...next });
  const setTopic = (code: string, next: Partial<SupportSettings["topics"][number]>) => patch({ topics: current.topics.map((t) => (t.code === code ? { ...t, ...next } : t)) });
  const setReply = (index: number, next: Partial<ReadyReply>) => patch({ replies: (current.replies ?? []).map((r, at) => (at === index ? { ...r, ...next } : r)) });
  async function save() {
    if (!current || issue) return;
    setBusy(true);
    setError(null);
    try {
      const { country: c, topics, replies, deletionFollowUpDays } = current;
      // Checker LOW: the revision read; someone else's newer save gives a clear error to reload.
      const done = await client.put<SupportSettings>(`/admin/support/settings`, { country: c, expectedRev: saved.data?.rev ?? 1, topics, replies: replies ?? [], ...(deletionFollowUpDays !== undefined ? { deletionFollowUpDays } : {}) });
      // B11 (row L-AUTO-MESSAGES-OWN-SAVE): this save keeps the stored automatic messages; their unsaved changes stay savable.
      noteOwnSettingsSave(c, saved.data?.rev ?? 1, done.rev);
      setDraft(null);
      setNotice(tr("Support settings saved."));
      void queryClient.invalidateQueries({ queryKey: ["live", "supportSettings", country] });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" data-testid="live-support-settings">
      <h3>{tr("Support settings")} · {country}</h3>
      <p className="op-help">{tr("Topics both apps show, and the time limits per topic. Late tickets are marked in the list.")}</p>
      {!editable ? <p className="dx-readonly">{tr("Only admins who can edit settings can change these.")}</p> : null}
      <fieldset className="sp-fieldset" disabled={!editable || busy}>
        <table className="op-table">
          <thead><tr><th>{tr("Topic")}</th><th>{tr("On")}</th><th>{tr("First answer (min)")}</th><th>{tr("Solve within (h)")}</th><th>{tr("New tickets go to")}</th></tr></thead>
          <tbody>
            {current.topics.map((t) => (
              <tr key={t.code}>
                <td>{categoryLabel(t.code)}</td>
                <td><input type="checkbox" aria-label={tr("{0} on", [categoryLabel(t.code)])} checked={t.on} onChange={(event) => setTopic(t.code, { on: event.target.checked })} /></td>
                <td><input type="number" min={1} max={10080} aria-label={tr("{0} first answer", [categoryLabel(t.code)])} value={t.firstReplyMin} onChange={(event) => setTopic(t.code, { firstReplyMin: Number(event.target.value) })} /></td>
                <td><input type="number" min={1} max={720} aria-label={tr("{0} solve", [categoryLabel(t.code)])} value={t.solveHours} onChange={(event) => setTopic(t.code, { solveHours: Number(event.target.value) })} /></td>
                <td>
                  <select aria-label={tr("{0} goes to", [categoryLabel(t.code)])} value={t.assignTo ?? ""} onChange={(event) => setTopic(t.code, { assignTo: event.target.value || undefined })}>
                    <option value="">{tr("Nobody")}</option>
                    {(saved.data?.agents ?? []).map((p) => <option key={p.adminId} value={p.adminId}>{adminLabel(p.name)}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {/* v0.18.188 (owner 2026-11-29 "Yes, 30 days alert"; contract.json#deletionFollowUp.deadline). */}
        <label className="field" data-testid="deletion-follow-up-days"><span>{tr("Deletion follow-up alert after (days)")}</span>
          <input type="number" min={1} max={365} value={current.deletionFollowUpDays ?? FOLLOW_UP_DAYS_DEFAULT} onChange={(event) => patch({ deletionFollowUpDays: Number(event.target.value) })} />
          <small className="op-help">{tr("An Account deleted ticket still open after this many days raises an alert in Alerts.")}</small>
        </label>
        <h4>{tr("Ready replies")}</h4>
        <p className="op-help">{tr("Agents pick one, change it and send it. One list per language.")}</p>
        <ul className="pm-list" data-testid="live-support-replies">
          {(current.replies ?? []).map((r, index) => (
            <li key={r.id} className="op-inline wrap">
              <select aria-label={tr("Reply {0} language", [index + 1])} value={r.lang} onChange={(event) => setReply(index, { lang: event.target.value as ReadyReply["lang"] })}>
                <option value="sv">{tr("Swedish")}</option><option value="fr">{tr("French")}</option><option value="en">{tr("English")}</option>
              </select>
              <input aria-label={tr("Reply {0} title", [index + 1])} value={r.title} maxLength={80} onChange={(event) => setReply(index, { title: event.target.value })} />
              <textarea aria-label={tr("Reply {0} text", [index + 1])} value={r.text} maxLength={2000} onChange={(event) => setReply(index, { text: event.target.value })} />
              <button type="button" className="dash-btn small ghost" data-command="admin.ticket.view" onClick={() => patch({ replies: (current.replies ?? []).filter((_, at) => at !== index) })}>{tr("Remove {0}", [r.title || r.id])}</button>
            </li>
          ))}
        </ul>
        <button type="button" className="dash-btn small ghost" data-command="admin.ticket.view" onClick={() => patch({ replies: [...(current.replies ?? []), { id: `r${Date.now().toString(36)}`, lang: country === "FR" ? "fr" : country === "SE" ? "sv" : "fr", title: "", text: "" }] })}>{tr("Add a reply")}</button>
      </fieldset>
      {issue ? <p className="error-line" role="alert">{issue}</p> : null}
      {error ? <ErrorLine error={error} onRetry={() => setError(null)} /> : null}
      {notice ? <p className="dx-calm" role="status">{notice}</p> : null}
      {editable ? (
        <div className="op-inline">
          <button type="button" className="secondary-btn" data-command="admin.ticket.view" disabled={!draft || busy} onClick={() => setDraft(null)}>{tr("Undo changes")}</button>
          <button type="button" className="primary-btn" data-command="admin.ticket.settings" disabled={!draft || busy || Boolean(issue)} onClick={() => void save()}>{tr("Save settings")}</button>
        </div>
      ) : null}
    </section>
  );
}

export function LiveSupport() {
  const { client, admin, can } = useLiveSession();
  const queryClient = useQueryClient();
  const scope = useMarketScope();
  const [view, setView] = useState<"tickets" | "settings">("tickets");
  const [status, setStatus] = useState<"" | SupportTicket["status"]>("");
  const [assigned, setAssigned] = useState<"" | "me" | "none">("");
  // v0.18.202 (moveraSend): Movera tickets filter and the "New message" panel.
  const [origin, setOrigin] = useState<"" | "movera" | "person">("");
  const [composing, setComposing] = useState(false);
  // The open ticket stays the open one, whatever a refresh does to the list (an answer went to another person's ticket
  // when this was "the clicked one, else the first in the list"). chosen: clicked, typed on or acted on.
  // /tickets/<id> (an alert, a person's page, the chat pop-up) opens that ticket, not the first of the list.
  const linked = useParams()["id"] ?? "";
  const [opened, setOpened] = useState<{ id: string; chosen: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // What a button did, per ticket: an answer that ends late, after another ticket was opened, says so on its own ticket.
  const [results, setResults] = useState<Record<string, { notice?: string; error?: unknown }>>({});
  const setResult = (id: string, result: { notice?: string; error?: unknown }) => setResults((all) => ({ ...all, [id]: result }));
  const [composed, setComposed] = useState("");
  // v0.17.2: the tickets of the country and zones picked in the top bar.
  const zoneFilter = zoneFilterOf(scope.effective);
  const zoneQuery = new URLSearchParams(zoneFilter.params).toString();
  const country = (["SE", "FR", "TN"] as const).find((c) => c === scope.market.id) ?? "SE";
  // v0.18.15 (owner "Yes"): the country's ready replies, picked into the answer box.
  const supportSettings = useQuery({ queryKey: ["live", "supportSettings", country], queryFn: () => client.json<SupportSettings>(`/admin/support/settings?country=${country}`) });
  const readyReplies = supportSettings.data?.replies ?? [];
  // BQ-A04 (v0.18.112, contract.json#supportDesk.inboxOrder; owner item 109): the server's order (the oldest waiting
  // ticket first), 50 at a time with "Load more"; the panel never sorts.
  const list = useInfiniteQuery({
    queryKey: ["live", "tickets", status, assigned, origin, zoneQuery],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => (zoneFilter.denied ? Promise.resolve({ items: [], nextCursor: null } as Page<SupportTicket>) : readUncounted<Page<SupportTicket>>(client, inboxPath({ status, assigned, zoneQuery, origin }, pageParam))),
    getNextPageParam: (last) => last.nextCursor,
  });
  const items = joinInboxPages(list.data?.pages ?? []);
  // The first ticket opens by itself; a filter picked by the admin may open another first one while nothing was chosen.
  // Another country closes the ticket: "Hand to" and the ready replies are that country's. Its half-written text stays.
  const listKey = [status, assigned, origin, zoneQuery, country].join("|");
  const [shown, setShown] = useState({ listKey, country, linked: "" });
  if (shown.listKey !== listKey || shown.linked !== linked) {
    setShown({ listKey, country, linked });
    if (linked && shown.linked !== linked) setOpened({ id: linked, chosen: true });
    else if (opened && (!opened.chosen || shown.country !== country)) setOpened(null);
  } else if (!opened && items[0]) setOpened({ id: items[0].ticketId, chosen: false });
  const openId = opened?.id ?? "";
  const inList = items.find((item) => item.ticketId === openId);
  const detail = useQuery({ queryKey: ["live", "ticket", openId], queryFn: () => client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(openId)}`), enabled: Boolean(openId) });
  const { text, after, reason, note, assignee } = useAnswerDraft(openId);
  const { notice, error } = results[openId] ?? {};
  const editDraft = (id: string, part: Partial<AnswerDraft>) => {
    editAnswerDraft(id, part);
    setOpened((now) => (now?.id === id ? { id, chosen: true } : now));
  };
  // Admins to hand a ticket to: me, the country's support staff (the server's own list) and who works in this list.
  const people = new Map<string, string>();
  if (admin) people.set(admin.adminId, adminLabel(admin.firstName));
  for (const agent of supportSettings.data?.agents ?? []) if (!people.has(agent.adminId)) people.set(agent.adminId, adminLabel(agent.name));
  for (const item of items) if (item.assignedTo) people.set(item.assignedTo.adminId, adminLabel(item.assignedTo.name));

  async function run(ticketId: string, call: () => Promise<unknown>, done: string, verb?: Parameters<typeof deskCall>[1]) {
    if (!ticketId || busy) return;
    setOpened((now) => (now?.id === ticketId ? { id: ticketId, chosen: true } : now));
    setBusy(true);
    setResult(ticketId, {});
    try {
      await call();
      setResult(ticketId, { notice: done });
      void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] });
      void queryClient.invalidateQueries({ queryKey: ["live", "ticket", ticketId] });
    } catch (failure) {
      // A colleague closed it meanwhile: read it again, so the page stops offering an answer.
      if (failure instanceof ApiError && failure.reason === "ticket_closed") void queryClient.invalidateQueries({ queryKey: ["live", "ticket", ticketId] });
      setResult(ticketId, { error: verb ? deskRefusal(verb, failure) : failure });
    } finally {
      setBusy(false);
    }
  }
  const desk = (verb: Parameters<typeof deskCall>[1], body: Record<string, unknown>, done: string) => {
    if (!openId) return;
    const callIt = deskCall(openId, verb, body);
    void run(openId, () => client.post(callIt.path, callIt.body), done, verb);
  };
  // The ticket id and the text come from the same draft, so an answer can only reach the ticket it was written on.
  const reply = (id: string, draft: AnswerDraft) => void run(id, async () => { await client.post(`/admin/tickets/${encodeURIComponent(id)}/reply`, { text: draft.text.trim(), status: draft.after }); answerSent(id, draft.text); }, tr("Answer sent. It shows in their app."));
  const finish = (id: string, answer: string) => void run(id, async () => { const call = finishCall(id, answer); await client.post(call.path, call.body); answerSent(id, answer); }, tr("The chat is finished."));
  const ticket = detail.data ?? inList;
  const solved = ticket ? ticket.status === "resolved" || ticket.status === "closed" : false;
  // Checker MED1 (owner "Never" + "Leave ticket"): another admin's claimed ticket is read-only here.
  const othersClaim = Boolean(ticket?.assignedTo && ticket.assignedTo.adminId !== admin?.adminId);

  return (
    <div className="dx-page sp-page" data-testid="live-support">
      <header className="dx-head">
        <div className="dx-head-text"><h2>{tr("Support")}</h2><p>{tr("Tickets riders and drivers open in the apps. Your answer shows in their app.")}</p></div>
        <div className="op-inline">
          <button type="button" className={view === "tickets" ? "primary-btn" : "secondary-btn"} data-command="admin.ticket.view" onClick={() => setView("tickets")}>{tr("Tickets")}</button>
          <button type="button" className={view === "settings" ? "primary-btn" : "secondary-btn"} data-command="admin.ticket.view" onClick={() => setView("settings")}>{tr("Settings")}</button>
          {view === "tickets" ? <button type="button" className={composing ? "primary-btn" : "secondary-btn"} data-command="admin.ticket.view" data-testid="movera-new" aria-pressed={composing} onClick={() => setComposing(!composing)}>{tr("New message")}</button> : null}
        </div>
      </header>
      {view === "settings" ? <><LiveAutoMessages country={country} /><LiveSupportSettings country={country} /></> : (
        <>
          {composing ? <MoveraComposer onSent={(done) => { setComposed(done); setComposing(false); void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] }); }} /> : null}
          {composed ? <p role="status">{composed}</p> : null}
          <div className="op-inline wrap">
            <label className="field">{tr("Ticket origin")}
              <select aria-label={tr("Ticket origin")} value={origin} onChange={(event) => setOrigin(event.target.value as typeof origin)}>
                <option value="">{tr("All")}</option>
                <option value="movera">{tr("From Movera")}</option>
                <option value="person">{tr("From the person")}</option>
              </select>
            </label>
            <label className="field">{tr("Status")}
              <select aria-label={tr("Ticket status")} value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
                <option value="">{tr("All")}</option>
                {(Object.keys(STATUS_LABEL) as SupportTicket["status"][]).map((id) => <option key={id} value={id}>{tr(STATUS_LABEL[id] as Parameters<typeof tr>[0])}</option>)}
              </select>
            </label>
            <label className="field">{tr("Who works on it")}
              <select aria-label={tr("Who works on it")} value={assigned} onChange={(event) => setAssigned(event.target.value as typeof assigned)}>
                <option value="">{tr("Everyone")}</option>
                <option value="me">{tr("Mine")}</option>
                <option value="none">{tr("Nobody yet")}</option>
              </select>
            </label>
          </div>
          {list.isLoading ? <p className="state-line">{tr("Loading.")}</p> : list.error ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : items.length === 0 && !openId ? <p className="dx-calm">{tr("No tickets.")}</p> : (
            <div className="dx-rules">
              {items.length === 0 ? <p className="dx-calm">{tr("No tickets.")}</p> : <div className="sp-list"><ul aria-label={tr("Tickets")} data-testid="live-ticket-list">
                {items.map((item) => {
                  const waiting = waitingSinceText(item, when);
                  return (
                  <li key={item.ticketId}>
                    <button type="button" className={`sp-ticket${item.ticketId === openId ? " active" : ""}${item.late?.reply || item.late?.solve || item.late?.followUp ? " late" : ""}`} data-command="admin.ticket.view" onClick={() => { setOpened({ id: item.ticketId, chosen: true }); setResult(openId, {}); setComposed(""); }}>
                      <span className="sp-ticket-top"><b>{item.subject}</b></span>
                      <small className="sp-help">
                        {isDeletionTicket(item.category) ? <DeletionMark createdAt={item.createdAt} /> : categoryLabel(item.category)} · {isRiderTicket(item) ? tr("Rider") : tr("Driver")} · {tr(STATUS_LABEL[item.status] as Parameters<typeof tr>[0])} · {when(item.updatedAt)}
                        {item.assignedTo ? <> · {adminLabel(item.assignedTo.name)}</> : null}
                        {item.late?.reply || item.late?.solve || item.late?.followUp ? <> · <b className="danger-text">{tr("Late")}</b></> : null}
                        {waiting ? <> · <span data-testid="live-ticket-waiting">{waiting}</span></> : null}
                        {item.notFinished ? <> · <b className="sp-tag warn" data-testid="live-ticket-unfinished">{tr("Not finished · needs someone")}</b></> : null}
                        {ticketTags(item).map((tag) => <span key={tag}> · <b className={tag === "Unread reply" ? "danger-text" : undefined} data-testid="live-ticket-tag">{tr(tag as Parameters<typeof tr>[0])}</b></span>)}
                      </small>
                    </button>
                  </li>
                  );
                })}
                {list.hasNextPage ? <li className="pm-list-more" data-testid="live-ticket-more"><LoadMore hasMore={Boolean(list.hasNextPage)} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} /></li> : null}
              </ul></div>}
              {ticket ? (
                <article className="sp-conversation" data-testid="live-ticket">
                  <div className="sp-conv-head"><h3>{ticket.subject}</h3></div>
                  {!inList && !list.isLoading ? <p className="op-help" data-testid="live-ticket-gone">{tr("This ticket is no longer in this list.")}</p> : null}
                  {isDeletionTicket(ticket.category) ? <p className="op-help"><DeletionMark createdAt={ticket.createdAt} />{followUpText(ticket, when) ? <><br /><b className={ticket.late?.followUp ? "danger-text" : undefined} data-testid="ticket-follow-up">{followUpText(ticket, when)}</b></> : null}<br />{tr("Follow-up only: the deletion cannot be blocked or undone from here.")}</p> : null}
                  <p className="op-help">
                    {categoryLabel(ticket.category)} · {isRiderTicket(ticket) && ticket.riderId ? <Link className="link-action" to={`/riders/${ticket.riderId}`}>{ticket.person?.firstName ? tr("{0} (rider)", [ticket.person.firstName]) : <>{tr("Rider")} {ticket.riderId}</>}</Link> : ticket.driverId ? <Link className="link-action" to={`/drivers/${ticket.driverId}`}>{ticket.person?.firstName ? tr("{0} (driver)", [ticket.person.firstName]) : <>{tr("Driver")} {ticket.driverId}</>}</Link> : null}
                    {ticket.tripId && !can("trips.read") ? <> · <Link className="link-action" to={`/trips/${ticket.tripId}`}>{ticket.tripId}</Link></> : null} · {tr(STATUS_LABEL[ticket.status] as Parameters<typeof tr>[0])}
                  </p>
                  {ticket.tripId && can("trips.read") ? <TicketRide key={ticket.tripId} ticket={ticket} tripId={ticket.tripId} /> : null}
                  {ticket.notFinished ? <p className="chat-unfinished" role="status" data-testid="live-ticket-not-finished">{notFinishedText(ticket, when)}</p> : null}
                  {ticket.person?.blocked ? <p className="op-help" data-testid="live-ticket-blocked"><b className="danger-text">{tr("This rider is paused or banned.")}</b> {tr("They can still read and write here.")}</p> : null}
                  <p className="op-help" data-testid="live-ticket-desk">
                    {ticket.assignedTo ? tr("Works on it: {0}", [adminLabel(ticket.assignedTo.name)]) : tr("Nobody works on it yet.")}
                    {ticket.workedBefore?.length ? <> · {tr("Earlier: {0}", [ticket.workedBefore.map(adminLabel).join(", ")])}</> : null}
                    {ticket.firstReplyDueAt && !ticket.firstReplyAt ? <> · {tr("Answer by {0}", [when(ticket.firstReplyDueAt)])}</> : null}
                    {ticket.solveDueAt && !solved ? <> · {tr("Solve by {0}", [when(ticket.solveDueAt)])}</> : null}
                    {ticket.late?.reply ? <> · <b className="danger-text">{tr("First answer late")}</b></> : null}
                    {ticket.late?.solve ? <> · <b className="danger-text">{tr("Solve late")}</b></> : null}
                    {ticket.incidentId ? <> · <Link to="/incidents">{tr("Safety case {0}", [ticket.incidentId])}</Link></> : null}
                  </p>
                  {detail.error ? <ErrorLine error={detail.error} onRetry={() => void detail.refetch()} /> : null}
                  {ticket.feedback ? <p className="op-help" data-testid="live-ticket-feedback">{ticket.feedback.stars ? <><b>{tr("Their rating")}:</b> <span role="img" aria-label={tr("{0} of 5 stars", [String(ticket.feedback.stars)])}>{starsText(ticket.feedback.stars)}</span></> : null}{ticket.feedback.stars && ticket.feedback.text ? " · " : null}{ticket.feedback.text ? <><b>{tr("Their comment after solving")}:</b> {ticket.feedback.text}</> : null} · {when(ticket.feedback.at)}</p> : null}
                  <ol className="op-chat" aria-label={tr("Messages")}>
                    {(detail.data?.messages ?? []).map((message) => (
                      <li key={message.messageId} className={message.from === "support" ? "driver" : "rider"}>
                        <span>{message.text}</span>
                        <small>{writerName(message)} · {when(message.at)}</small>
                      </li>
                    ))}
                  </ol>
                  {othersClaim ? <p className="dx-calm" data-testid="live-ticket-others">{tr("{0} works on this ticket. Only they can answer or change it until they leave it.", [adminLabel(ticket.assignedTo?.name)])}</p> : null}
                  <div className="sp-actions" aria-label={tr("Ticket tools")}>
                    <button type="button" className="dash-btn ghost" data-command="admin.support.claim" disabled={othersClaim || busy || solved || ticket.assignedTo?.adminId === admin?.adminId} onClick={() => desk("claim", {}, tr("Claimed. Other admins see that you work on it."))}>{tr("Claim")}</button>
                    {othersClaim && admin?.role === "super" && !solved ? <button type="button" className="dash-btn ghost" data-command="admin.support.claim" disabled={busy} onClick={() => desk("claim", {}, tr("You took over this ticket. It is written in the audit log."))}>{tr("Take over")}</button> : null}
                    {ticket.assignedTo?.adminId === admin?.adminId && !solved ? <button type="button" className="dash-btn ghost" data-command="admin.support.claim" disabled={othersClaim || busy} onClick={() => desk("leave", {}, tr("You left the ticket. It waits for any admin again."))}>{tr("Leave ticket")}</button> : null}
                    <label className="sp-inline">{tr("Hand to")}
                      <select aria-label={tr("Hand to")} value={assignee} onChange={(event) => editDraft(openId, { assignee: event.target.value })}>
                        <option value="">{tr("Choose")}</option>
                        {[...people].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                        <option value="-">{tr("Nobody")}</option>
                      </select>
                    </label>
                    <button type="button" className="dash-btn ghost" data-command="admin.support.assign" disabled={othersClaim || busy || !assignee || !reason.trim()} title={!reason.trim() ? tr("Write a reason first.") : undefined} onClick={() => desk("assign", { adminId: assignee === "-" ? null : assignee, reason: reason.trim() }, tr("Ticket handed over."))}>{tr("Assign")}</button>
                    <label className="sp-inline">{tr("Topic")}
                      <select aria-label={tr("Ticket topic")} value={ticket.category} disabled={othersClaim || busy} onChange={(event) => desk("topic", { category: event.target.value }, tr("Topic changed to {0}.", [categoryLabel(event.target.value)]))} data-command="admin.ticket.topic">
                        {!TOPIC_CODES.includes(ticket.category) ? <option value={ticket.category}>{categoryLabel(ticket.category)}</option> : null}
                        {TOPIC_CODES.map((code) => <option key={code} value={code}>{categoryLabel(code)}</option>)}
                      </select>
                    </label>
                    {!solved ? <button type="button" className="dash-btn ghost" data-command="admin.ticket.waiting" disabled={othersClaim || busy} onClick={() => desk("waiting", { waiting: ticket.status !== "pending" }, ticket.status === "pending" ? tr("Back in the queue.") : tr("Waiting for their answer."))}>{ticket.status === "pending" ? tr("They answered") : tr("Waiting for them")}</button> : null}
                  </div>
                  <label className="sp-field">{tr("Reason (assign, reopen, safety case)")}<input aria-label={tr("Reason")} value={reason} maxLength={500} onChange={(event) => editDraft(openId, { reason: event.target.value })} /></label>
                  {!solved ? <label className="sp-field">{tr("Private note (not sent to the app)")}<input aria-label={tr("Private note")} value={note} maxLength={2000} onChange={(event) => editDraft(openId, { note: event.target.value })} /></label> : null}
                  <div className="sp-actions">
                    {!solved ? (
                      <>
                        <button type="button" className="dash-btn ghost" data-command="admin.ticket.solve" disabled={othersClaim || busy} onClick={() => desk("solve", note.trim() ? { note: note.trim() } : {}, tr("Ticket solved."))}>{tr("Solve without a message")}</button>
                        {/* v0.18.202 (moveraSend): Close sends the written answer and closes the ticket (POST /admin/tickets/{id}/reply status closed). */}
                        <button type="button" className="dash-btn ghost" data-command="admin.support.reply" data-testid="ticket-close" disabled={othersClaim || busy || !closeCall(ticket, text)} title={!closeCall(ticket, text) ? tr("Write the message (1-2000 characters).") : undefined} onClick={() => { const call = closeCall(ticket, text); if (call) void run(openId, async () => { await client.post(call.path, call.body); editDraft(openId, { text: "" }); }, tr("Ticket closed.")); }}>{tr("Close ticket")}</button>
                        <button type="button" className="dash-btn ghost chat-finish" data-command="admin.ticket.finish" disabled={othersClaim || busy} onClick={() => finish(openId, text)}>{text.trim() ? tr("Send and finish") : tr("Finish chat")}</button>
                      </>
                    ) : (
                      showReopen(ticket) ? <button type="button" className="dash-btn ghost" data-command="admin.ticket.reopen" disabled={othersClaim || busy || !reason.trim()} title={!reason.trim() ? tr("Write a reason first.") : undefined} onClick={() => desk("reopen", { reason: reason.trim() }, tr("Ticket opened again."))}>{tr("Reopen")}</button> : null
                    )}
                    {ticket.tripId && !ticket.incidentId ? <button type="button" className="dash-btn danger-ghost" data-command="admin.ticket.case" disabled={othersClaim || busy || !reason.trim()} title={!reason.trim() ? tr("Write a reason first.") : undefined} onClick={() => desk("case", { reason: reason.trim() }, tr("Safety case opened. The safety team sees it in Incidents."))}>{tr("Open a safety case")}</button> : null}
                  </div>
                  {notice ? <p className="dx-calm" role="status">{notice}</p> : null}
                  {error ? <ErrorLine error={error} onRetry={() => setResult(openId, {})} /> : null}
                  {ticket.status === "closed" ? <p className="dx-calm">{tr("This ticket is closed.")}</p> : (
                    <div className="sp-compose">
                      {readyReplies.length ? (
                        <label className="sp-field">{tr("Ready reply")}
                          <select aria-label={tr("Ready reply")} value="" onChange={(event) => { const picked = readyReplies.find((r) => r.id === event.target.value); if (picked) editDraft(openId, { text: picked.text }); }}>
                            <option value="">{tr("Choose")}</option>
                            {readyReplies.map((r) => <option key={r.id} value={r.id}>{r.lang} · {r.title}</option>)}
                          </select>
                        </label>
                      ) : null}
                      <label className="sp-field">{tr("Answer")}<textarea aria-label={tr("Answer")} rows={4} value={text} maxLength={5000} onChange={(event) => editDraft(openId, { text: event.target.value })} /></label>
                      <label className="sp-field">{tr("Then")}
                        <select aria-label={tr("Ticket status after the answer")} value={after} onChange={(event) => editDraft(openId, { after: event.target.value as AnswerDraft["after"] })}>
                          <option value="pending">{tr("Waiting for them")}</option>
                          <option value="resolved">{tr("Solved")}</option>
                          <option value="closed">{tr("Closed")}</option>
                        </select>
                      </label>
                      <div className="sp-actions">
                      <button type="button" className="dash-btn" data-command="admin.support.reply" disabled={othersClaim || busy || !text.trim()} onClick={() => reply(openId, { text, after, reason, note, assignee })}>{tr("Send answer")}</button>
                      </div>
                    </div>
                  )}
                </article>
              ) : detail.error ? <ErrorLine error={detail.error} onRetry={() => void detail.refetch()} /> : detail.isLoading ? <p className="state-line">{tr("Loading.")}</p> : null}
            </div>
          )}
        </>
      )}
    </div>
  );
}
