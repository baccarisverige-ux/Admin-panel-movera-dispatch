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
import { starsText } from "./ticketState";

export type Desk = (verb: Parameters<typeof deskCall>[1], body: Record<string, unknown>, done: string) => void;

/** The three dots of a conversation: every function besides reading, answering and closing. */
export function ChatMenu({ ticket, settings, othersClaim, busy, when, desk, onFinish, onLeave }: {
  ticket: SupportTicket; settings: SupportSettings | undefined; othersClaim: boolean; busy: boolean; when: (iso: string) => string;
  desk: Desk; onFinish: () => void; onLeave: () => void;
}) {
  const { admin, can } = useLiveSession();
  const id = ticket.ticketId;
  const { text, after, reason, note, assignee } = useAnswerDraft(id);
  const edit = (part: Partial<AnswerDraft>) => editAnswerDraft(id, part);
  const solved = showReopen(ticket);
  const mine = Boolean(admin && ticket.assignedTo?.adminId === admin.adminId);
  const off = othersClaim || busy;
  const ready = settings?.replies ?? [];
  const waiting = waitingSinceText(ticket, when);
  // Admins to hand a ticket to: me, the country's support staff (the server's own list) and who has it now.
  const people = new Map<string, string>();
  if (admin) people.set(admin.adminId, adminLabel(admin.firstName));
  for (const agent of settings?.agents ?? []) if (!people.has(agent.adminId)) people.set(agent.adminId, adminLabel(agent.name));
  if (ticket.assignedTo && !people.has(ticket.assignedTo.adminId)) people.set(ticket.assignedTo.adminId, adminLabel(ticket.assignedTo.name));
  const needsReason = !reason.trim() ? tr("Write a reason first.") : undefined;

  return (
    <div className="chat-menu" data-testid="chat-menu" role="group" aria-label={tr("Tools")}>
      <p data-testid="live-ticket-desk">
        {ticket.assignedTo ? tr("Works on it: {0}", [adminLabel(ticket.assignedTo.name)]) : tr("Nobody works on it yet.")}
        {ticket.workedBefore?.length ? <> · {tr("Earlier: {0}", [ticket.workedBefore.map(adminLabel).join(", ")])}</> : null}
        {waiting ? <> · <span data-testid="live-ticket-waiting">{waiting}</span></> : null}
        {ticket.firstReplyDueAt && !ticket.firstReplyAt ? <> · {tr("Answer by {0}", [when(ticket.firstReplyDueAt)])}</> : null}
        {ticket.solveDueAt && !solved ? <> · {tr("Solve by {0}", [when(ticket.solveDueAt)])}</> : null}
        {ticket.late?.reply ? <> · <b className="danger-text">{tr("First answer late")}</b></> : null}
        {ticket.late?.solve ? <> · <b className="danger-text">{tr("Solve late")}</b></> : null}
        {ticketTags(ticket).includes("From Movera") ? <> · <b data-testid="live-ticket-tag">{tr("From Movera")}</b></> : null}
        {ticket.incidentId ? <> · <Link to="/incidents">{tr("Safety case {0}", [ticket.incidentId])}</Link></> : null}
        {ticket.tripId && !can("trips.read") ? <> · <Link to={`/trips/${ticket.tripId}`}>{ticket.tripId}</Link></> : null}
      </p>
      {isDeletionTicket(ticket.category) ? <p><DeletionMark createdAt={ticket.createdAt} />{followUpText(ticket, when) ? <><br /><b className={ticket.late?.followUp ? "danger-text" : undefined} data-testid="ticket-follow-up">{followUpText(ticket, when)}</b></> : null}<br />{tr("Follow-up only: the deletion cannot be blocked or undone from here.")}</p> : null}
      {ticket.feedback ? <p data-testid="live-ticket-feedback">{ticket.feedback.stars ? <><b>{tr("Their rating")}:</b> <span role="img" aria-label={tr("{0} of 5 stars", [String(ticket.feedback.stars)])}>{starsText(ticket.feedback.stars)}</span></> : null}{ticket.feedback.stars && ticket.feedback.text ? " · " : null}{ticket.feedback.text ? <><b>{tr("Their comment after solving")}:</b> {ticket.feedback.text}</> : null} · {when(ticket.feedback.at)}</p> : null}

      {ready.length && ticket.status !== "closed" ? (
        <div className="chat-ready" role="group" aria-label={tr("Ready answers")}>
          <b>{tr("Ready answers")}</b>
          {ready.map((r) => <button key={r.id} type="button" data-command="admin.ticket.view" disabled={othersClaim} lang={r.lang} title={r.text} onClick={() => edit({ text: text.trim() ? `${text.trimEnd()}\n${r.text}` : r.text })}><small>{r.lang}</small> {r.title}</button>)}
        </div>
      ) : null}

      <div className="chat-tools">
        {!solved && !mine && !othersClaim ? <button type="button" data-command="admin.support.claim" disabled={busy} onClick={() => desk("claim", {}, tr("Claimed. Other admins see that you work on it."))}>{tr("Claim")}</button> : null}
        {othersClaim && admin?.role === "super" && !solved ? <button type="button" data-command="admin.support.claim" disabled={busy} onClick={() => desk("claim", {}, tr("You took over this ticket. It is written in the audit log."))}>{tr("Take over")}</button> : null}
        {mine && !solved ? <button type="button" data-command="admin.support.claim" disabled={busy} onClick={onLeave}>{tr("Leave ticket")}</button> : null}
        {!solved ? <button type="button" data-command="admin.ticket.finish" disabled={off} onClick={onFinish}>{text.trim() ? tr("Send and finish") : tr("Finish chat")}</button> : null}
        {!solved ? <button type="button" data-command="admin.ticket.waiting" disabled={off} onClick={() => desk("waiting", { waiting: ticket.status !== "pending" }, ticket.status === "pending" ? tr("Back in the queue.") : tr("Waiting for their answer."))}>{ticket.status === "pending" ? tr("They answered") : tr("Waiting for them")}</button> : null}
      </div>

      <label>{tr("Topic")}
        <select aria-label={tr("Ticket topic")} value={ticket.category} disabled={off} data-command="admin.ticket.topic" onChange={(event) => desk("topic", { category: event.target.value }, tr("Topic changed to {0}.", [categoryLabel(event.target.value)]))}>
          {!TOPIC_CODES.includes(ticket.category) ? <option value={ticket.category}>{categoryLabel(ticket.category)}</option> : null}
          {TOPIC_CODES.map((code) => <option key={code} value={code}>{categoryLabel(code)}</option>)}
        </select>
      </label>
      {ticket.status !== "closed" ? (
        <label>{tr("After the answer")}
          <select aria-label={tr("Ticket status after the answer")} value={after} onChange={(event) => edit({ after: event.target.value as AnswerDraft["after"] })}>
            <option value="pending">{tr("Waiting for them")}</option>
            <option value="resolved">{tr("Solved")}</option>
            <option value="closed">{tr("Closed")}</option>
          </select>
        </label>
      ) : null}
      {!solved ? (
        <>
          <label>{tr("Private note (not sent to the app)")}<input aria-label={tr("Private note")} value={note} maxLength={2000} onChange={(event) => edit({ note: event.target.value })} /></label>
          <div className="chat-tools"><button type="button" data-command="admin.ticket.solve" disabled={off} onClick={() => desk("solve", note.trim() ? { note: note.trim() } : {}, tr("Ticket solved."))}>{tr("Solve without a message")}</button></div>
        </>
      ) : null}
      <label>{tr("Reason (assign, reopen, safety case)")}<input aria-label={tr("Reason")} value={reason} maxLength={500} onChange={(event) => edit({ reason: event.target.value })} /></label>
      <label>{tr("Hand to")}
        <select aria-label={tr("Hand to")} value={assignee} onChange={(event) => edit({ assignee: event.target.value })}>
          <option value="">{tr("Choose")}</option>
          {[...people].map(([adminId, name]) => <option key={adminId} value={adminId}>{name}</option>)}
          <option value="-">{tr("Nobody")}</option>
        </select>
      </label>
      <div className="chat-tools">
        <button type="button" data-command="admin.support.assign" disabled={off || !assignee || !reason.trim()} title={needsReason} onClick={() => desk("assign", { adminId: assignee === "-" ? null : assignee, reason: reason.trim() }, tr("Ticket handed over."))}>{tr("Assign")}</button>
        {solved ? <button type="button" data-command="admin.ticket.reopen" disabled={off || !reason.trim()} title={needsReason} onClick={() => desk("reopen", { reason: reason.trim() }, tr("Ticket opened again."))}>{tr("Reopen")}</button> : null}
        {ticket.tripId && !ticket.incidentId ? <button type="button" className="danger" data-command="admin.ticket.case" disabled={off || !reason.trim()} title={needsReason} onClick={() => desk("case", { reason: reason.trim() }, tr("Safety case opened. The safety team sees it in Incidents."))}>{tr("Open a safety case")}</button> : null}
      </div>
    </div>
  );
}
