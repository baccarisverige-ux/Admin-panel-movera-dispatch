import { postOnce, unconfirmed, unsure } from "./sendOnce";
import { Fragment, Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowUp, Minus, MoreHorizontal } from "lucide-react";
import { tr, trn, uiLocale } from "../../i18n";
import { useLiveSession } from "../../live/LiveSessionContext";
import { TicketRide } from "../../live/TicketRide";
import { categoryLabel } from "../../live/ticketTopics";
import { deskCall } from "../../live/supportDesk";
import { closeCall, isMoveraTicket } from "../../live/moveraMessages";
import { isRiderTicket } from "../../live/supportInbox";
import type { SupportSettings, SupportTicket, TicketMessage } from "../../live/types";
import { ErrorLine } from "../../live/ui";
import { MARKETS } from "../../markets/markets";
import { useMarketScope } from "../../markets/useMarketScope";
import { answerSent, editAnswerDraft, noteSaved, useAnswerDraft } from "./answerDrafts";
import { ChatMenu, type Desk } from "./ChatMenu";
import { personPath } from "./dock";
import { clockText, dayClock, dayText, finishCall, heldByOther, heldText, isOver, notFinishedText, notesAt, partTime, partsAt, personName, stageChip, writerName } from "./ticketState";

/** With its map: loaded when "View ride" is touched. */
const RideDetails = lazy(() => import("./RideDetails").then((file) => ({ default: file.RideDetails })));

/** What a button did, kept per ticket by the dock: an answer that ends late says so on its own chat. */
export type ChatResult = { busy?: boolean; notice?: string; error?: unknown };
export type RunChat = (ticketId: string, work: () => Promise<unknown>, done: string, options?: { verb?: Parameters<typeof deskCall>[1]; closes?: boolean }) => void;

const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
const letter = (name: string) => name.trim().charAt(0).toUpperCase();

export function ChatWindow({ id, ticket, result, leaveError, loadError, run, onRetry, onDown, onLeave }: {
  id: string; ticket: SupportTicket | undefined; result: ChatResult; leaveError: ReactNode; loadError: unknown; run: RunChat; onRetry: () => void; onDown: () => void; onLeave: () => void;
}) {
  const { client, admin, can } = useLiveSession();
  const { text } = useAnswerDraft(id);
  const [menu, setMenu] = useState(false);
  const [ride, setRide] = useState(false);
  const messages = ticket?.messages ?? [];
  const thread = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.messageId;
  // The newest words are at the bottom.
  useEffect(() => { if (thread.current) thread.current.scrollTop = thread.current.scrollHeight; }, [last, menu, ride]);
  // The ready answers and the staff of the ticket's own country.
  const chosen = useMarketScope().market.id;
  const country = MARKETS.find((m) => m.zones.some((zone) => zone.id === ticket?.zoneId))?.id ?? chosen;
  const settings = useQuery({ queryKey: ["live", "supportSettings", country], queryFn: () => client.json<SupportSettings>(`/admin/support/settings?country=${country}`) });

  const down = <button type="button" className="chat-down" data-command="admin.ticket.view" aria-label={tr("Put the chat down")} title={tr("Put the chat down")} onClick={onDown}><ArrowLeft size={20} aria-hidden="true" /><Minus size={18} aria-hidden="true" /></button>;
  if (!ticket) return (
    <section className="chat-pop" role="dialog" aria-label={tr("Conversation")} data-testid="chat-pop">
      <header>{down}</header>
      {loadError ? <ErrorLine error={loadError} onRetry={onRetry} /> : <p className="state-line">{tr("Loading.")}</p>}
    </section>
  );

  const busy = Boolean(result.busy);
  const rider = isRiderTicket(ticket);
  const path = personPath(ticket);
  const name = ticket.personErased ? personName(ticket) : ticket.person?.firstName ?? `${personName(ticket)} ${(rider ? ticket.riderId : ticket.driverId) ?? ""}`.trim();
  const chip = stageChip(ticket.stage);
  // A colleague's chat is here for a Super admin only, to read (owner 2026-12-25).
  const othersClaim = !isOver(ticket) && heldByOther(ticket, admin?.adminId);

  const over = isOver(ticket);
  // Who had it, one head bar per time, where that time began.
  const parts = partsAt(ticket);
  const bars = (at: number) => parts.filter((one) => one.at === at).map(({ part }, n) => <li key={`part-${at}-${n}`} className="ah" data-testid="chat-part"><b>{part.adminFirstName || tr("Support")}</b>{partTime(part, ticket.zoneId) ? <span>{partTime(part, ticket.zoneId)}</span> : null}</li>);

  const desk: Desk = (verb, body, done) => { const call = deskCall(id, verb, body); run(id, () => client.post(call.path, call.body), done, { verb }); };
  const noted = notesAt(ticket);
  const notes = (at: number) => noted.filter((one) => one.at === at).map(({ note }, n) => <li key={`note-${at}-${n}`} className="ah staff-note" data-testid="chat-staff-note"><b>{tr("Private note")}{note.adminFirstName ? ` · ${note.adminFirstName}` : ""}</b><span>{dayClock(note.at, ticket.zoneId)}</span><p>{note.text}</p></li>);
  const saveNote = (note: string) => run(id, async () => { const call = deskCall(id, "note", { note: note.trim() }); await client.post(call.path, call.body); noteSaved(id, note); }, tr("Private note saved. It is not sent to the app."), { verb: "note" });
  const answer = { path: `/admin/tickets/${encodeURIComponent(id)}/reply`, body: { text: text.trim(), status: "pending" } };
  const send = () => {
    if (busy || othersClaim || !text.trim()) return;
    run(id, async () => {
      const ended = finishCall(id, text);
      // The same words went out with a finish whose answer was lost: if that one arrived, the chat is over and has them.
      if (unsure(ended.path, ended.body)) {
        const now = await client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(id)}`);
        if (isOver(now)) {
          if (!now.messages?.some((message) => message.from === "support" && message.text === text.trim())) throw new Error(tr("This conversation is closed."));
          answerSent(id, text);
          return;
        }
      }
      await postOnce(client, answer.path, answer.body);
      answerSent(id, text);
    }, tr("Answer sent. It shows in their app."));
  };
  /** The one way to end (owner 2026-12-25): the server's finish, with the written words if there are any. A ticket from Movera without words: its own close, which sends the driver nothing. */
  const finish = () => run(id, async () => {
    let words = text.trim();
    // The same words went out with Send, whose answer was lost: they are made sure of there, and the chat ends without them.
    if (words && unsure(answer.path, answer.body)) { await postOnce(client, answer.path, answer.body); answerSent(id, text); words = ""; }
    const call = finishCall(id, words);
    if (call.body.text) await postOnce(client, call.path, { text: call.body.text });
    else { const plain = isMoveraTicket(ticket) ? closeCall(ticket, "") ?? call : call; await client.post(plain.path, plain.body).catch((error: unknown) => { throw unconfirmed(error); }); }
    answerSent(id, text);
  }, tr("The chat is finished."), { closes: true });
  const label = (message: TicketMessage) => `${message.from === "support" ? writerName(message) : personName(ticket)} · ${clockText(message.at, ticket.zoneId)}`;

  return (
    <section className="chat-pop" role="dialog" aria-label={`${name} · ${ticket.subject}`} data-testid="chat-pop" onKeyDown={(event) => { if (event.key === "Escape") onDown(); }}>
      {ride && ticket.tripId ? <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}><RideDetails tripId={ticket.tripId} ticketId={id} onBack={() => setRide(false)} /></Suspense> : <>
      <header>
        {down}
        <span className={`sp-letter${rider ? "" : " driver"}`} aria-hidden="true">{letter(name)}</span>
        <div className="chat-who">
          <h3>{path ? <Link to={path}>{name}</Link> : name} {chip ? <span className={`sp-chip ${chip.tone}`} data-testid="chat-state">{chip.text}</span> : null}</h3>
          <small>{rider ? tr("Rider") : tr("Driver")} · {categoryLabel(ticket.category)}</small>
        </div>
        {!over && !othersClaim ? <button type="button" className="chat-close" data-command="admin.ticket.finish" data-testid="ticket-close" {...(text.trim() ? {} : { "aria-label": tr("Close ticket") })} disabled={busy} onClick={finish}>{text.trim() ? tr("Send and finish") : tr("Close")}</button> : null}
        <button type="button" data-command="admin.ticket.view" aria-label={tr("Tools")} title={tr("Tools")} aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal size={20} aria-hidden="true" /></button>
      </header>
      {menu ? <ChatMenu ticket={ticket} settings={settings.data} othersClaim={othersClaim} busy={busy} when={when} desk={desk} onLeave={onLeave} onNote={saveNote} /> : (
        <div ref={thread} className="chat-thread" tabIndex={0} role="group" aria-label={tr("Conversation")}>
          {ticket.tripId && can("trips.read") ? <TicketRide key={ticket.tripId} tripId={ticket.tripId} onView={() => setRide(true)} /> : null}
          {ticket.subject === categoryLabel(ticket.category) ? null : <p className="chat-day" data-testid="chat-subject">{ticket.subject}</p>}
          <ol className="chat-lines" aria-label={tr("Messages")}>
            {messages.map((message, at) => {
              const day = dayText(message.at, ticket.zoneId);
              return (
                <Fragment key={message.messageId}>
                  {at === 0 || dayText(messages[at - 1]!.at, ticket.zoneId) !== day ? <li className="chat-day" data-testid="talk-day">{day}</li> : null}
                  {bars(at)}
                  {notes(at)}
                  {message.auto === "support_joined" ? <li className="joined">{message.text}</li> : <li className={message.from === "support" ? "us" : "them"}><span>{message.text}</span><small>{label(message)}</small></li>}
                </Fragment>
              );
            })}
            {bars(messages.length)}
            {notes(messages.length)}
          </ol>
          {loadError ? <ErrorLine error={loadError} onRetry={onRetry} /> : null}
        </div>
      )}
      {ticket.notFinished ? <p className="chat-note" role="status" data-testid="live-ticket-not-finished">{notFinishedText(ticket, when)}</p> : null}
      {ticket.person?.blocked ? <p className="chat-note" data-testid="chat-blocked"><b className="danger-text">{tr("This rider is paused or banned.")}</b> {tr("They can still read and write here.")}</p> : null}
      {result.notice ? <p className="chat-note" role="status">{result.notice}</p> : null}
      {result.error ? <ErrorLine error={result.error} /> : null}
      {leaveError ? <div className="chat-note" data-testid="chat-leave-error">{leaveError}</div> : null}
      {othersClaim ? <footer className="chat-locked" data-testid="chat-read-only"><b>{heldText(ticket)}</b><span>{tr("Read only")}</span></footer> : over ? (
        <footer className="chat-locked" data-testid="chat-ended"><b>{tr("This conversation is closed.")}</b>{ticket.endedBy?.adminFirstName ? <span>{trn("Ended by {0}", <b>{ticket.endedBy.adminFirstName}</b>)}{ticket.endedBy.at ? ` · ${dayClock(ticket.endedBy.at, ticket.zoneId)}` : ""}</span> : null}</footer>
      ) : (
        <footer>
          <textarea aria-label={tr("Write an answer")} placeholder={tr("Write an answer")} rows={1} maxLength={5000} value={text} onChange={(event) => editAnswerDraft(id, { text: event.target.value })} />
          <button type="button" className="chat-send" data-command="admin.support.reply" aria-label={tr("Send")} title={tr("Send")} disabled={busy || !text.trim()} onClick={send}><ArrowUp size={20} aria-hidden="true" /></button>
        </footer>
      )}
      </>}
    </section>
  );
}
