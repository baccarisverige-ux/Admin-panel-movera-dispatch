import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Minus, X } from "lucide-react";
import { tr } from "../../i18n";
import { useLiveSession } from "../../live/LiveSessionContext";
import { ErrorLine } from "../../live/ui";
import { readUncounted } from "../../live/listTotalParam";
import { deskCall, deskRefusal } from "../../live/supportDesk";
import { isRiderTicket } from "../../live/supportInbox";
import type { Page, SupportSettings, SupportTicket } from "../../live/types";
import { MARKETS } from "../../markets/markets";
import { useMarketScope } from "../../markets/useMarketScope";
import { finishCall, writerName } from "./ticketState";
import { answerSent, editAnswerDraft, useAnswerDraft } from "./answerDrafts";
import "../../styles/chatDock.css";
import { MY_CHATS_PATH, isMine, myChats, personPath, refreshEvery, unreadCount } from "./dock";

/** The first name; without one (an older server, an erased account) "Rider" or "Driver". */
const who = (ticket: SupportTicket) => ticket.person?.firstName ?? (isRiderTicket(ticket) ? tr("Rider") : tr("Driver"));

/**
 * Job 19 (owner 2026-12-22): the chats I work on are tabs at the bottom of every page. A click opens a small window;
 * "−" puts it back (still mine), "X" leaves the chat, so it waits for any admin again.
 */
export function ChatDock() {
  const { client, admin, can } = useLiveSession();
  const queryClient = useQueryClient();
  const on = can("support.reply");
  const [openId, setOpenId] = useState("");
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [leaving, setLeaving] = useState("");
  const [error, setError] = useState<{ id: string; failure: unknown } | null>(null);
  const list = useQuery({ queryKey: ["live", "tickets", "dock"], queryFn: () => readUncounted<Page<SupportTicket>>(client, MY_CHATS_PATH), enabled: on, refetchInterval: (query) => refreshEvery(myChats(query.state.data?.items ?? [], admin?.adminId)) });
  const chats = myChats(list.data?.items ?? [], admin?.adminId);
  // The messages of the open chat and of those where the person waits (for the number on the tab).
  const wanted = [...new Set([...chats.filter((c) => c.unreadForAdmin || c.waitingSince).map((c) => c.ticketId), ...(openId ? [openId] : [])])];
  const read = useQueries({ queries: wanted.map((id) => ({ queryKey: ["live", "ticket", id], queryFn: () => client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(id)}`), enabled: on, refetchInterval: refreshEvery(chats.filter((c) => c.ticketId === id)) })) });
  const details = new Map(wanted.map((id, at) => [id, read[at]?.data]));
  const open = details.get(openId) ?? chats.find((c) => c.ticketId === openId);

  /** Opens another chat, or none; what was on screen counts as seen. */
  const show = (next: string) => {
    const last = details.get(openId)?.messages?.at(-1);
    if (last) setSeen((all) => ({ ...all, [openId]: last.messageId }));
    setOpenId(next);
    setError(null);
  };
  const leave = async (id: string) => {
    if (leaving) return;
    setLeaving(id);
    setError(null);
    try {
      const call = deskCall(id, "leave");
      await client.post(call.path, call.body);
      if (id === openId) show("");
    } catch (failure) {
      setError({ id, failure: deskRefusal("leave", failure) });
    } finally {
      setLeaving("");
      void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] });
      void queryClient.invalidateQueries({ queryKey: ["live", "ticket", id] });
    }
  };

  // A chat that could not be left: inside the open window (never over its answer box), with the name when it is another one.
  const failed = error ? <>{error.id !== openId ? <b>{chats.find((c) => c.ticketId === error.id)?.subject}: </b> : null}<ErrorLine error={error.failure} onRetry={() => setError(null)} /></> : null;

  if (!on || (!chats.length && !open)) return null;
  return (
    <div className="chat-dock" data-testid="chat-dock">
      {open ? <ChatPopUp key={openId} ticket={open} mine={isMine(open, admin?.adminId)} leaveError={failed} loadError={read[wanted.indexOf(openId)]?.error} leaving={leaving === openId} onDown={() => show("")} onFinished={() => show("")} onLeave={() => void leave(openId)} /> : null}
      {failed && !open ? <div className="chat-dock-error" data-testid="chat-dock-error">{failed}</div> : null}
      <ul className="chat-tabs" aria-label={tr("My chats")}>
        {chats.map((chat) => {
          const id = chat.ticketId;
          const unread = id === openId ? 0 : unreadCount(details.get(id)?.messages, seen[id]);
          return (
            <li key={id} className={id === openId ? "chat-tab open" : "chat-tab"} data-testid={`chat-tab-${id}`}>
              <button type="button" className="chat-tab-name" data-command="admin.ticket.view" aria-expanded={id === openId} onClick={() => show(id === openId ? "" : id)}>
                <span>{who(chat)} · {chat.subject}</span>
                {unread ? <b className="chat-unread" aria-label={tr("{0} new messages", [String(unread)])}>{unread}</b> : null}
              </button>
              <button type="button" className="chat-x" data-command="admin.support.claim" aria-label={tr("Leave chat: {0}", [chat.subject])} title={tr("Leave ticket")} disabled={leaving === id} onClick={() => void leave(id)}><X size={15} aria-hidden="true" /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ChatPopUp({ ticket, mine, leaveError, loadError, leaving, onDown, onFinished, onLeave }: { ticket: SupportTicket; mine: boolean; leaveError: ReactNode; loadError: unknown; leaving: boolean; onDown: () => void; onFinished: () => void; onLeave: () => void }) {
  const { client } = useLiveSession();
  const queryClient = useQueryClient();
  const id = ticket.ticketId;
  const { text } = useAnswerDraft(id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const messages = ticket.messages ?? [];
  const thread = useRef<HTMLOListElement>(null);
  const last = messages.at(-1)?.messageId;
  useEffect(() => { if (thread.current) thread.current.scrollTop = thread.current.scrollHeight; }, [last]);
  const person = personPath(ticket);
  const name = ticket.person?.firstName ?? `${who(ticket)} ${(isRiderTicket(ticket) ? ticket.riderId : ticket.driverId) ?? ""}`.trim();
  // The ready answers of the ticket's own country (the Support page keeps them under the same key).
  const chosen = useMarketScope().market.id;
  const country = MARKETS.find((m) => m.zones.some((zone) => zone.id === ticket.zoneId))?.id ?? chosen;
  const settings = useQuery({ queryKey: ["live", "supportSettings", country], queryFn: () => client.json<SupportSettings>(`/admin/support/settings?country=${country}`) });
  const ready = settings.data?.replies ?? [];

  const send = async (finish: boolean) => {
    if (busy || !mine || (!finish && !text.trim())) return;
    setBusy(true);
    setError(null);
    try {
      const call = finish ? finishCall(id, text) : { path: `/admin/tickets/${encodeURIComponent(id)}/reply`, body: { text: text.trim(), status: "pending" } };
      await client.post(call.path, call.body);
      answerSent(id, text);
      if (finish) onFinished();
      void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] });
      void queryClient.invalidateQueries({ queryKey: ["live", "ticket", id] });
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="chat-pop" role="dialog" aria-label={`${name} · ${ticket.subject}`} data-testid="chat-pop" onKeyDown={(event) => { if (event.key === "Escape") onDown(); }}>
      <header>
        <h3>{person ? <Link to={person}>{name}</Link> : name} · {ticket.subject}</h3>
        <button type="button" data-command="admin.ticket.view" aria-label={tr("Put the chat down")} title={tr("Put the chat down")} onClick={onDown}><Minus size={18} aria-hidden="true" /></button>
        <button type="button" data-command="admin.support.claim" aria-label={mine ? tr("Leave ticket") : tr("Close")} title={mine ? tr("Leave ticket") : tr("Close")} disabled={leaving} onClick={mine ? onLeave : onDown}><X size={18} aria-hidden="true" /></button>
      </header>
      <ol ref={thread} className="chat-thread" aria-label={tr("Messages")} tabIndex={0}>
        {messages.map((message) => (
          <li key={message.messageId} className={message.from === "support" ? "us" : "them"}>
            <span>{message.text}</span>
            {message.from === "support" ? <small>{writerName(message)}</small> : null}
          </li>
        ))}
      </ol>
      {loadError ? <ErrorLine error={loadError} onRetry={() => void queryClient.invalidateQueries({ queryKey: ["live", "ticket", id] })} /> : null}
      {ticket.person?.blocked ? <p className="chat-note" data-testid="chat-blocked"><b className="danger-text">{tr("This rider is paused or banned.")}</b> {tr("They can still read and write here.")}</p> : null}
      <div className="chat-row">
        <Link className="chat-full" to={`/tickets/${encodeURIComponent(id)}`} onClick={onDown}>{tr("Open the full conversation")}</Link>
        <button type="button" className="chat-finish" data-command="admin.ticket.finish" disabled={busy || !mine} onClick={() => void send(true)}><Check size={14} aria-hidden="true" /> {text.trim() ? tr("Send and finish") : tr("Finish chat")}</button>
      </div>
      {!mine ? <p className="chat-note" role="status" data-testid="chat-not-mine">{tr("You no longer work on this chat. Your words are kept.")}</p> : null}
      {error ? <ErrorLine error={error} onRetry={() => setError(null)} /> : null}
      {leaveError ? <div className="chat-note" data-testid="chat-leave-error">{leaveError}</div> : null}
      {ready.length && mine ? (
        <div className="chat-ready" role="group" aria-label={tr("Ready answers")}>
          <b>{tr("Ready answers")}</b>
          {ready.map((r) => <button key={r.id} type="button" data-command="admin.ticket.view" lang={r.lang} title={r.text} onClick={() => editAnswerDraft(id, { text: text.trim() ? `${text.trimEnd()}\n${r.text}` : r.text })}><small>{r.lang}</small> {r.title}</button>)}
        </div>
      ) : null}
      <footer>
        <textarea aria-label={tr("Write an answer")} placeholder={tr("Write an answer")} rows={2} maxLength={5000} value={text} onChange={(event) => editAnswerDraft(id, { text: event.target.value })} />
        <button type="button" className="primary-btn" data-command="admin.support.reply" disabled={busy || !mine || !text.trim()} onClick={() => void send(false)}>{tr("Send")}</button>
      </footer>
    </section>
  );
}
