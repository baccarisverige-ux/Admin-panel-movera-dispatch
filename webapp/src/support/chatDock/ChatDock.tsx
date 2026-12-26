import { useEffect, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { tr } from "../../i18n";
import { heldRefusalText } from "../../live/format";
import { useLiveSession } from "../../live/LiveSessionContext";
import { ApiError } from "../../api/httpClient";
import { ErrorLine } from "../../live/ui";
import { readUncounted } from "../../live/listTotalParam";
import { deskCall, deskRefusal } from "../../live/supportDesk";
import type { Page, SupportTicket } from "../../live/types";
import { ChatWindow, type ChatResult, type RunChat } from "./ChatWindow";
import { aiHasIt, heldByOther, heldText, isOver, personName } from "./ticketState";
import { openChat, openNow, readingNow, sayLine, setReading, useLine, useOpenChat, useReading } from "./answerDrafts";
import "../../styles/chatDock.css";
import { MY_CHATS_PATH, myChats, refreshEvery, unreadCount } from "./dock";

/**
 * Job 19 (owner 2026-12-22): the chats I work on are tabs at the bottom of every page. A click opens a small window;
 * "−" puts it back (still mine), "X" on the tab leaves the chat, so it waits for any admin again. The Support list and a
 * link to one ticket open the same window (openChat). Owner 2026-12-25: opening a free chat takes it; a chat of a
 * colleague opens only for a Super admin, to read, and an ended one is read only until it is opened again.
 */
export function ChatDock() {
  const { client, admin, can } = useLiveSession();
  const queryClient = useQueryClient();
  const on = can("support.reply");
  const openId = useOpenChat();
  const [results, setResults] = useState<Record<string, ChatResult>>({});
  const running = useRef(new Set<string>());
  /** The window closed with the chat (finished): the tabs' place says so. */
  const [over, setOver] = useState("");
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [leaving, setLeaving] = useState("");
  const [error, setError] = useState<{ id: string; failure: unknown } | null>(null);
  const list = useQuery({ queryKey: ["live", "tickets", "dock"], queryFn: () => readUncounted<Page<SupportTicket>>(client, MY_CHATS_PATH), enabled: on, refetchInterval: (query) => refreshEvery(myChats(query.state.data?.items ?? [], admin?.adminId)) });
  const chats = myChats(list.data?.items ?? [], admin?.adminId);
  // The messages of the open chat and of those where the person waits (for the number on the tab).
  const reading = useReading();
  const line = useLine();
  const wanted = [...new Set([...reading, ...chats.filter((c) => c.unreadForAdmin || c.waitingSince).map((c) => c.ticketId), ...(openId ? [openId] : [])])];
  const read = useQueries({ queries: wanted.map((id) => ({ queryKey: ["live", "ticket", id], queryFn: () => client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(id)}`), enabled: on, refetchInterval: (query: { state: { data?: SupportTicket } }) => refreshEvery(query.state.data ? [query.state.data] : chats.filter((c) => c.ticketId === id)) })) });
  const details = new Map(wanted.map((id, at) => [id, read[at]?.data]));
  const superAdmin = admin?.role === "super";
  const me = admin?.adminId;
  /** The chat whose window may show: read from the server after the touch, and mine, free before, over, or read by a Super. */
  const [admitted, setAdmitted] = useState("");
  const [refused, setRefused] = useState<unknown>(null);
  const opening = useRef("");
  const isIn = Boolean(openId) && admitted === openId;
  const open = isIn ? details.get(openId) : undefined;
  const denied = (failure: unknown): failure is ApiError => failure instanceof ApiError && failure.status === 403;
  /** Not for me: no window, one short line. */
  const away = (words: string) => { openChat(""); sayLine(words); };

  const enter = async (id: string) => {
    if (opening.current === id) return;
    opening.current = id;
    setRefused(null);
    const key = ["live", "ticket", id];
    const readNow = () => queryClient.fetchQuery({ queryKey: key, queryFn: () => client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(id)}`), staleTime: 0, retry: false });
    try {
      let ticket = await readNow();
      if (openNow() !== id) return;
      // A chat the AI has is only read (contract.json#supportDesk.aiFirst.handOver): "Claim" or an answer takes it.
      if (!isOver(ticket) && !ticket.assignedTo && !aiHasIt(ticket)) {
        try {
          const call = deskCall(id, "claim");
          await client.post(call.path, call.body);
        } catch (failure) {
          // Two at the same second: the first has it. Read who; anything else is said as it is.
          if (!(failure instanceof ApiError && failure.reason === "ticket_claimed")) throw failure;
        }
        void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] });
        ticket = await readNow();
      }
      if (openNow() !== id) return;
      if (!isOver(ticket) && heldByOther(ticket, me)) {
        if (!superAdmin) { away(heldText(ticket)); return; }
      }
      setAdmitted(id);
    } catch (failure) {
      if (openNow() !== id) return;
      if (denied(failure)) away(heldRefusalText(failure));
      else setRefused(failure);
    } finally {
      if (opening.current === id) opening.current = "";
    }
  };
  const enterNow = useRef(enter);
  enterNow.current = enter;
  useEffect(() => {
    setAdmitted("");
    if (!on || !openId) return;
    sayLine("");
    void enterNow.current(openId);
  }, [on, openId]);
  // While it is open: handed to, or taken over by, a colleague. Then it is his, and my window goes; my words are kept.
  const gone = isIn ? read[wanted.indexOf(openId)]?.error : null;
  const lost = open && !superAdmin && !isOver(open) && heldByOther(open, me) ? heldText(open) : denied(gone) ? heldRefusalText(gone) : "";
  useEffect(() => { if (lost) { openChat(""); sayLine(lost); } }, [lost]);
  // A Super admin's window stays, to read: then it is a tab of this device.
  const watched = Boolean(open && superAdmin && !isOver(open) && heldByOther(open, me));
  useEffect(() => { if (watched && !readingNow().includes(openId)) setReading([...readingNow(), openId]); }, [watched, openId]);
  useEffect(() => {
    if (!line) return;
    const timer = setTimeout(() => sayLine(""), 6000);
    return () => clearTimeout(timer);
  }, [line]);
  // The chats of colleagues I read: a tab until it is put away, becomes mine or ends.
  const others = reading.flatMap((id) => { const ticket = details.get(id); return ticket && !isOver(ticket) && heldByOther(ticket, me) ? [ticket] : []; });

  // What was on screen counts as seen, whoever closes the window (the list opens another chat, a tab, "−").
  const lastShown = open?.messages?.at(-1)?.messageId;
  useEffect(() => { if (openId && lastShown) setSeen((all) => ({ ...all, [openId]: lastShown })); }, [openId, lastShown]);
  // "Answer sent." has been read when its window goes; an error stays until the next try.
  useEffect(() => () => { if (openId) setResults((all) => (all[openId]?.notice ? { ...all, [openId]: {} } : all)); }, [openId]);
  const show = (next: string) => {
    openChat(next);
    setError(null);
    setOver("");
  };
  const reread = (id: string) => {
    void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] });
    void queryClient.invalidateQueries({ queryKey: ["live", "ticket", id] });
  };
  /** One action on one chat at a time: two quick touches send one answer. */
  const run: RunChat = (id, work, done, options) => {
    if (running.current.has(id)) return;
    running.current.add(id);
    const say = (result: ChatResult) => setResults((all) => ({ ...all, [id]: result }));
    say({ busy: true });
    void work().then(() => {
      say({ notice: options?.closes ? "" : done });
      if (options?.closes) { if (openNow() === id) openChat(""); setOver(done); }
    }, (failure: unknown) => say({ error: options?.verb ? deskRefusal(options.verb, failure) : failure })).finally(() => {
      running.current.delete(id);
      reread(id);
    });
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
      reread(id);
    }
  };

  // A chat that could not be left: inside the open window (never over its answer box), with the name when it is another one.
  const failed = error ? <>{error.id !== openId ? <b>{chats.find((c) => c.ticketId === error.id)?.subject}: </b> : null}<ErrorLine error={error.failure} onRetry={() => setError(null)} /></> : null;

  if (!on || (!chats.length && !others.length && !openId && !over && !line)) return null;
  return (
    <div className="chat-dock" data-testid="chat-dock">
      {openId ? <ChatWindow key={openId} id={openId} ticket={open} result={results[openId] ?? {}} leaveError={failed} loadError={refused ?? (isIn ? read[wanted.indexOf(openId)]?.error : null)} run={run} onRetry={() => (isIn ? reread(openId) : void enter(openId))} onDown={() => show("")} onLeave={() => void leave(openId)} /> : null}
      {line && !openId ? <p className="chat-dock-error" role="status" data-testid="chat-held">{line}</p> : null}
      {over && !openId ? <p className="chat-dock-error" role="status">{over}</p> : null}
      {failed && !openId ? <div className="chat-dock-error" data-testid="chat-dock-error">{failed}</div> : null}
      <ul className="chat-tabs" aria-label={tr("My chats")}>
        {[...chats, ...others].map((chat) => {
          const id = chat.ticketId;
          const mine = !others.includes(chat);
          const unread = id === openId ? 0 : unreadCount(details.get(id)?.messages, seen[id]);
          return (
            <li key={id} className={id === openId ? "chat-tab open" : "chat-tab"} data-testid={`chat-tab-${id}`}>
              <button type="button" className="chat-tab-name" data-command="admin.ticket.view" aria-expanded={id === openId} onClick={() => show(id === openId ? "" : id)}>
                <span>{personName(chat)} · {chat.subject}</span>
                {unread ? <b className="chat-unread" aria-label={tr("{0} new messages", [String(unread)])}>{unread}</b> : null}
              </button>
              {!mine ? <button type="button" className="chat-x" data-command="admin.ticket.view" aria-label={tr("Put away: {0}", [chat.subject])} title={tr("Put away")} onClick={() => { setReading(reading.filter((one) => one !== id)); if (id === openId) show(""); }}><X size={15} aria-hidden="true" /></button> :
              <button type="button" className="chat-x" data-command="admin.support.claim" aria-label={tr("Leave chat: {0}", [chat.subject])} title={tr("Leave ticket")} disabled={leaving === id} onClick={() => void leave(id)}><X size={15} aria-hidden="true" /></button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
