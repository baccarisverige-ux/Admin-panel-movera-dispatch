import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { tr } from "../../i18n";
import { adminLabel } from "../../live/format";
import { useLiveSession } from "../../live/LiveSessionContext";
import { followUpText, isDeletionTicket } from "../../live/deletedAccounts";
import { showReopen, ticketTags } from "../../live/moveraMessages";
import { deskCall } from "../../live/supportDesk";
import { waitingSinceText } from "../../live/supportInbox";
import { DeletionMark, TOPIC_CODES, categoryLabel } from "../../live/ticketTopics";
import type { SupportSettings, SupportTicket } from "../../live/types";
import { editAnswerDraft, useAnswerDraft, type AnswerDraft } from "./answerDrafts";
import { BackButton, RowLine, RowWords } from "./ChatLines";
import { heldByOther, starsText } from "./ticketState";

export type Desk = (verb: Parameters<typeof deskCall>[1], body: Record<string, unknown>, done: string) => void;

/** The three dots of a conversation: a short list of lines. Closing is the button on top, the one way to end a conversation (owner 2026-12-25). */
export function ChatMenu({ ticket, settings, othersClaim, busy, when, desk, onLeave, onNote }: {
  ticket: SupportTicket; settings: SupportSettings | undefined; othersClaim: boolean; busy: boolean; when: (iso: string) => string;
  desk: Desk; onLeave: () => void; onNote: (note: string) => void;
}) {
  const { admin, can } = useLiveSession();
  const id = ticket.ticketId;
  const { text, reason, assignee, note } = useAnswerDraft(id);
  const [part, setPart] = useState("");
  const edit = (part: Partial<AnswerDraft>) => editAnswerDraft(id, part);
  const solved = showReopen(ticket);
  const mine = Boolean(admin && ticket.assignedTo?.adminId === admin.adminId);
  // Also an ended one a colleague still has: the server takes nothing on it from me.
  const off = Boolean(admin && heldByOther(ticket, admin.adminId)) || busy;
  const ready = settings?.replies ?? [];
  const waiting = waitingSinceText(ticket, when);
  // Admins to hand a ticket to: me, the country's support staff (the server's own list) and who has it now.
  const people = new Map<string, string>();
  if (admin) people.set(admin.adminId, adminLabel(admin.firstName));
  for (const agent of settings?.agents ?? []) if (!people.has(agent.adminId)) people.set(agent.adminId, adminLabel(agent.name));
  if (ticket.assignedTo && !people.has(ticket.assignedTo.adminId)) people.set(ticket.assignedTo.adminId, adminLabel(ticket.assignedTo.name));
  const needsReason = !reason.trim() ? tr("Write a reason first.") : undefined;

  const act: Desk = (verb, body, done) => { setPart(""); desk(verb, body, done); };
  const why = <label>{tr("Reason")}<input value={reason} maxLength={500} onChange={(event) => edit({ reason: event.target.value })} /></label>;

  /** The functions that need more than one touch: each its own small page. */
  const parts: Record<string, { name: string; sum?: string; body: () => ReactNode }> = {
    ready: { name: tr("Ready answers"), sum: String(ready.length), body: () => (
      <div className="chat-ready" role="group" aria-label={tr("Ready answers")}>
        {ready.map((r) => <button key={r.id} type="button" data-command="admin.ticket.view" disabled={othersClaim} lang={r.lang} title={r.text} onClick={() => edit({ text: text.trim() ? `${text.trimEnd()}\n${r.text}` : r.text })}><small>{r.lang}</small> {r.title}</button>)}
      </div>
    ) },
    topic: { name: tr("Topic"), sum: categoryLabel(ticket.category), body: () => (
      <select aria-label={tr("Ticket topic")} value={ticket.category} disabled={off} data-command="admin.ticket.topic" onChange={(event) => act("topic", { category: event.target.value }, tr("Topic changed to {0}.", [categoryLabel(event.target.value)]))}>
        {!TOPIC_CODES.includes(ticket.category) ? <option value={ticket.category}>{categoryLabel(ticket.category)}</option> : null}
        {TOPIC_CODES.map((code) => <option key={code} value={code}>{categoryLabel(code)}</option>)}
      </select>
    ) },
    assign: { name: tr("Hand to a colleague"), body: () => <>
      <label>{tr("Hand to")}
        <select aria-label={tr("Hand to")} value={assignee} onChange={(event) => edit({ assignee: event.target.value })}>
          <option value="">{tr("Choose")}</option>
          {[...people].map(([adminId, name]) => <option key={adminId} value={adminId}>{name}</option>)}
          <option value="-">{tr("Nobody")}</option>
        </select>
      </label>
      {why}
      <button type="button" data-command="admin.support.assign" disabled={off || !(assignee && reason.trim())} title={needsReason} onClick={() => act("assign", { adminId: assignee === "-" ? null : assignee, reason: reason.trim() }, tr("Ticket handed over."))}>{tr("Assign")}</button>
    </> },
    reopen: { name: tr("Reopen"), body: () => <>{why}<button type="button" data-command="admin.ticket.reopen" disabled={off || !reason.trim()} title={needsReason} onClick={() => act("reopen", { reason: reason.trim() }, tr("Ticket opened again."))}>{tr("Reopen")}</button></> },
    note: { name: tr("Private note"), body: () => <>
      <label>{tr("Private note (not sent to the app)")}<input aria-label={tr("Private note")} value={note} maxLength={2000} onChange={(event) => edit({ note: event.target.value })} /></label>
      <button type="button" data-command="admin.support.note" disabled={off || !note.trim()} onClick={() => { setPart(""); onNote(note); }}>{tr("Save")}</button>
    </> },
    case: { name: tr("Open a safety case"), body: () => <>{why}<button type="button" className="danger" data-command="admin.ticket.case" disabled={off || !reason.trim()} title={needsReason} onClick={() => act("case", { reason: reason.trim() }, tr("Safety case opened. The safety team sees it in Incidents."))}>{tr("Open a safety case")}</button></> },
  };
  const line = (id: string, danger = false) => <RowLine testId={`menu-${id}`} name={parts[id]!.name} {...(parts[id]!.sum === undefined ? {} : { sum: parts[id]!.sum })} disabled={off} danger={danger} open={() => setPart(id)} />;
  // A closed conversation is closed (owner 2026-12-25): it is not handed on, also when it ends while this page is open.
  const shown = (part === "assign" || part === "note") && solved ? undefined : parts[part];

  // One line, its parts with a dot between them; a closed conversation does not say that nobody works on it yet.
  const facts = [
    ticket.assignedTo ? tr("Works on it: {0}", [adminLabel(ticket.assignedTo.name)]) : solved ? null : tr("Nobody works on it yet."),
    ticket.workedBefore?.length ? <>{tr("Earlier: {0}", [ticket.workedBefore.map(adminLabel).join(", ")])}</> : null,
    waiting ? <><span data-testid="live-ticket-waiting">{waiting}</span></> : null,
    ticket.firstReplyDueAt && !ticket.firstReplyAt ? <>{tr("Answer by {0}", [when(ticket.firstReplyDueAt)])}</> : null,
    ticket.solveDueAt && !solved ? <>{tr("Solve by {0}", [when(ticket.solveDueAt)])}</> : null,
    ticket.late?.reply ? <><b className="danger-text">{tr("First answer late")}</b></> : null,
    ticket.late?.solve ? <><b className="danger-text">{tr("Solve late")}</b></> : null,
    ticketTags(ticket).includes("From Movera") ? <><b data-testid="live-ticket-tag">{tr("From Movera")}</b></> : null,
    ticket.incidentId ? <><Link to="/incidents">{tr("Safety case {0}", [ticket.incidentId])}</Link></> : null,
    ticket.tripId && !can("trips.read") ? <><Link to={`/trips/${ticket.tripId}`}>{ticket.tripId}</Link></> : null,
  ].filter(Boolean);

  if (shown) return (
    <div className="chat-menu" data-testid="chat-menu" role="group" aria-label={shown.name}>
      <div className="chat-menu-head"><BackButton onClick={() => setPart("")} /><b>{shown.name}</b></div>
      {shown.body()}
    </div>
  );
  return (
    <div className="chat-menu" data-testid="chat-menu" role="group" aria-label={tr("Tools")}>
      <p data-testid="live-ticket-desk">
        {facts.map((fact, at) => <Fragment key={at}>{at ? " · " : null}{fact}</Fragment>)}
      </p>
      {isDeletionTicket(ticket.category) ? <p><DeletionMark createdAt={ticket.createdAt} />{followUpText(ticket, when) ? <><br /><b className={ticket.late?.followUp ? "danger-text" : undefined} data-testid="ticket-follow-up">{followUpText(ticket, when)}</b></> : null}<br />{tr("Follow-up only: the deletion cannot be blocked or undone from here.")}</p> : null}
      {ticket.feedback ? <p data-testid="live-ticket-feedback">{ticket.feedback.stars ? <><b>{tr("Their rating")}:</b> <span role="img" aria-label={tr("{0} of 5 stars", [String(ticket.feedback.stars)])}>{starsText(ticket.feedback.stars)}</span></> : null}{ticket.feedback.stars && ticket.feedback.text ? " · " : null}{ticket.feedback.text ? <><b>{tr("Their comment after solving")}:</b> {ticket.feedback.text}</> : null} · {when(ticket.feedback.at)}</p> : null}

      <div className="rr-list">
        {ready.length && !solved ? line("ready") : null}
        {!solved && !mine && !othersClaim ? <button type="button" className="rr" data-testid="menu-claim" data-command="admin.support.claim" disabled={busy} onClick={() => desk("claim", {}, tr("Claimed. Other admins see that you work on it."))}><RowWords name={tr("Claim")} /></button> : null}
        {othersClaim && admin?.role === "super" && !solved ? <button type="button" className="rr" data-testid="menu-over" data-command="admin.support.claim" disabled={busy} onClick={() => desk("claim", {}, tr("You took over this ticket. It is written in the audit log."))}><RowWords name={tr("Take over")} /></button> : null}
        {mine && !solved ? <button type="button" className="rr" data-testid="menu-leave" data-command="admin.support.claim" disabled={busy} onClick={onLeave}><RowWords name={tr("Leave ticket")} /></button> : null}
        {!solved ? line("assign") : null}
        {line("topic")}
        {!solved ? <button type="button" className="rr" data-testid="menu-waiting" data-command="admin.ticket.waiting" disabled={off} onClick={() => desk("waiting", { waiting: ticket.status !== "pending" }, ticket.status === "pending" ? tr("Back in the queue.") : tr("Waiting for their answer."))}><RowWords name={ticket.status === "pending" ? tr("They answered") : tr("Waiting for them")} /></button> : null}
        {solved ? line("reopen") : null}
        {ticket.notes && !solved ? line("note") : null}
        {ticket.tripId && !ticket.incidentId ? line("case", true) : null}
      </div>
    </div>
  );
}
