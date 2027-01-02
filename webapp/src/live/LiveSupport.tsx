import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Settings, SquarePen } from "lucide-react";
import "../styles/support.css";
import { useLocation, useNavigationType, useParams } from "react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { useLiveSession } from "./LiveSessionContext";
import { WholeBox } from "../ui/WholeBox";
import { FieldErrorScope, useFieldErrors } from "../ui/fieldErrors";
import { readUncounted } from "./listTotalParam";
import { ErrorLine, LoadMore } from "./ui";
import type { ReadyReply, SupportSettings, SupportTicket } from "./types";
import { useMarketScope } from "../markets/useMarketScope";
import { NO_FILTER, zoneFilterOf } from "./zoneFilter";
import { useLiveZonesFailure } from "./LiveZones";
import { settingsIssue } from "./supportDesk";
import { SupportAiSettings } from "../support/ai/SupportAiSettings";
import { LiveAutoMessages } from "../support/autoMessages/LiveAutoMessages";
import { adminLabel } from "./format";
import { inboxPath, isRiderTicket, joinInboxPages, oldInbox, rememberSide, rememberedSide, waitingSinceText, type InboxPage } from "./supportInbox";
import { isShut, lastWords, personName, rideTimeText, rowMark, rowTime, shutText, stageChip, whenOf } from "../support/chatDock/ticketState";
import "../styles/chatDock.css";
import { openChat, sayLine, useOpenChat } from "../support/chatDock/answerDrafts";
import { MoveraComposer } from "./MoveraComposer";
import { ticketTags } from "./moveraMessages";
import { FOLLOW_UP_DAYS_DEFAULT, isDeletionTicket } from "./deletedAccounts";
import { DeletionMark, categoryLabel } from "./ticketTopics";
import { noteOwnSettingsSave } from "../support/autoMessages/drafts";

/**
 * Live builds only (contract v0.9.0 §16; v0.18.15 §37 support desk, owner 2026-11-02 decisions/other-support-promos.md
 * QO-1 / QO-2 / QO-4 / QO-5): Admin › Support lists the tickets riders and drivers open in the apps, answers them
 * (the person answers back chat-style in the app) in the chat window of every page (support/chatDock), and keeps the
 * topics and time limits per country (Support settings).
 */

function LiveSupportSettings({ country }: { country: "SE" | "FR" | "TN" }) {
  const { client, can } = useLiveSession();
  const queryClient = useQueryClient();
  const saved = useQuery({ queryKey: ["live", "supportSettings", country], queryFn: () => client.json<SupportSettings>(`/admin/support/settings?country=${country}`) });

  const [draft, setDraft] = useState<SupportSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  // A number that is asked again keeps Save waiting; Undo takes its text away too (a new round of the boxes).
  const fieldErrors = useFieldErrors();
  const [round, setRound] = useState(0);
  const current = draft ?? saved.data;
  if (saved.isLoading) return <p className="state-line">{tr("Loading.")}</p>;
  if (saved.error || !current) return <ErrorLine error={saved.error} onRetry={() => void saved.refetch()} />;
  const editable = can("settings.edit");
  const issue = settingsIssue(current);
  const patch = (next: Partial<SupportSettings>) => setDraft({ ...current, ...next });
  const setTopic = (code: string, next: Partial<SupportSettings["topics"][number]>) => patch({ topics: current.topics.map((t) => (t.code === code ? { ...t, ...next } : t)) });
  const setReply = (index: number, next: Partial<ReadyReply>) => patch({ replies: (current.replies ?? []).map((r, at) => (at === index ? { ...r, ...next } : r)) });
  async function save() {
    if (!current || issue || fieldErrors.first) return;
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
      <FieldErrorScope key={round} value={fieldErrors.report}><fieldset className="sp-fieldset" disabled={!editable || busy}>
        <table className="op-table">
          <thead><tr><th>{tr("Topic")}</th><th>{tr("On")}</th><th>{tr("First answer (min)")}</th><th>{tr("Solve within (h)")}</th><th>{tr("New tickets go to")}</th></tr></thead>
          <tbody>
            {current.topics.map((t) => (
              <tr key={t.code}>
                <td>{categoryLabel(t.code)}</td>
                <td><input type="checkbox" aria-label={tr("{0} on", [categoryLabel(t.code)])} checked={t.on} onChange={(event) => setTopic(t.code, { on: event.target.checked })} /></td>
                <td><WholeBox label={tr("{0} first answer", [categoryLabel(t.code)])} value={t.firstReplyMin} onChange={(firstReplyMin) => setTopic(t.code, { firstReplyMin })} /></td>
                <td><WholeBox label={tr("{0} solve", [categoryLabel(t.code)])} value={t.solveHours} onChange={(solveHours) => setTopic(t.code, { solveHours })} /></td>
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
          <WholeBox label={tr("Deletion follow-up alert after (days)")} value={current.deletionFollowUpDays ?? FOLLOW_UP_DAYS_DEFAULT} onChange={(deletionFollowUpDays) => patch({ deletionFollowUpDays })} />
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
      </fieldset></FieldErrorScope>
      {issue ? <p className="error-line" role="alert">{issue}</p> : null}
      {error ? <ErrorLine error={error} onRetry={() => setError(null)} /> : null}
      {notice ? <p className="dx-calm" role="status">{notice}</p> : null}
      {editable ? (
        <div className="op-inline">
          <button type="button" className="secondary-btn" data-command="admin.ticket.view" disabled={(!draft && !fieldErrors.count) || busy} onClick={() => { setDraft(null); setRound((current) => current + 1); }}>{tr("Undo changes")}</button>
          <button type="button" className="primary-btn" data-command="admin.ticket.settings" disabled={!draft || busy || Boolean(issue) || fieldErrors.first !== null} onClick={() => void save()}>{tr("Save settings")}</button>
        </div>
      ) : null}
    </section>
  );
}

/** The server's stages (v0.18.299); solved and closed are one state for the staff. */
type Stage = "" | NonNullable<SupportTicket["stage"]>;
const CHIPS: readonly { stage: Stage; label: Parameters<typeof tr>[0] }[] = [
  { stage: "", label: "Tickets: all" },
  { stage: "new", label: "Tickets: new" },
  { stage: "ongoing", label: "Tickets: ongoing" },
  { stage: "closed", label: "Tickets: closed" },
];

/** One conversation: letter, name, topic, the last words, the time, what waits, its ride and its state. */
function TicketRow({ item, open, me, shut, onOpen }: { item: SupportTicket; open: boolean; me: string | undefined; shut: boolean; onOpen: () => void }) {
  const rider = isRiderTicket(item);
  const name = personName(item);
  const chip = stageChip(item.stage);
  const late = item.late?.reply || item.late?.solve || item.late?.followUp;
  const unread = Boolean(item.unreadForAdmin);
  const mark = rowMark(item);
  const safety = item.category === "safety";
  const at = item.lastMessage?.at ?? item.lastMessageAt ?? item.updatedAt;
  const ride = item.trip;
  const when = whenOf(item.timeZone);
  return (
    <li>
      <button type="button" className={open ? "sp-row active" : "sp-row"} data-command="admin.ticket.view" aria-expanded={open} title={[shut ? "" : item.subject, waitingSinceText(item, when)].filter(Boolean).join(" · ")} onClick={onOpen}>
        <span className={rider ? "sp-letter" : "sp-letter driver"} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
        <span className="sp-row-main">
          <span className="sp-line"><b className="sp-name">{name}</b><time dateTime={at}>{rowTime(at, item)}</time></span>
          <span className="sp-line">{safety ? <b className="danger-text">{tr("Safety")}</b> : <small>{isDeletionTicket(item.category) ? <DeletionMark createdAt={item.createdAt} /> : categoryLabel(item.category)}</small>}{late ? <b className="danger-text">{tr("Late")}</b> : null}</span>
          {shut && !unread ? null : <span className="sp-line"><span className={unread ? "sp-words unread" : "sp-words"}>{shut ? "" : lastWords(item, me)}</span>{unread ? <b className="chat-unread" data-testid="ticket-unread" aria-label={tr("Unread reply")}>{item.unreadCountForAdmin || ""}</b> : null}</span>}
          <span className="sp-chips">
            {item.tripId ? <span className="sp-chip ride" data-testid="ticket-ride-chip">{ride ? tr("Ride · {0}", [rideTimeText(ride.startsAt, ride.zoneId ? ride : item)]) : tr("Movera ride")}</span> : null}
            {mark ? <span className="sp-chip mark" data-testid={mark.kind === "who" ? "ticket-who" : "live-ticket-unfinished"}>{mark.text}</span> : null}
            {chip ? <span className={`sp-chip ${chip.tone}`} data-testid="ticket-state">{chip.text}</span> : null}
            {ticketTags(item).filter((tag) => tag !== "Unread reply").map((tag) => <span key={tag} className="sp-chip" data-testid="live-ticket-tag">{tr(tag as Parameters<typeof tr>[0])}</span>)}
          </span>
        </span>
      </button>
    </li>
  );
}

export function LiveSupport() {
  const { client, admin } = useLiveSession();
  const queryClient = useQueryClient();
  const scope = useMarketScope();
  const [view, setView] = useState<"tickets" | "settings">("tickets");
  const [side, setSide] = useState<"rider" | "driver">(() => rememberedSide(admin?.adminId));
  const pickSide = (who: "rider" | "driver") => { setSide(who); rememberSide(admin?.adminId, who); };
  const [status, setStatus] = useState<Stage>("");
  const [assigned, setAssigned] = useState<"" | "me" | "none">("");
  // v0.18.202 (moveraSend): Movera tickets filter and the "New message" panel.
  const [origin, setOrigin] = useState<"" | "movera" | "person">("");
  const [filters, setFilters] = useState(false);
  const [composing, setComposing] = useState(false);
  const [composed, setComposed] = useState("");
  // The conversation is the chat window of every page (ChatDock); a click here, or /tickets/<id> (an alert, a person's
  // page), opens it. Nothing opens by itself: a reload, a saved link or Back is no touch.
  const linked = useParams()["id"] ?? "";
  const touched = useNavigationType() !== "POP";
  const { key: visit } = useLocation();
  const openId = useOpenChat();
  useEffect(() => { if (linked && touched) openChat(linked); }, [linked, touched, visit]);
  // The list shows the side of the linked conversation, once the window has read it.
  const linkedTicket = useQuery<SupportTicket>({ queryKey: ["live", "ticket", linked], queryFn: () => client.json<SupportTicket>(`/admin/tickets/${encodeURIComponent(linked)}`), enabled: false }).data;
  const linkedSide = linkedTicket ? (isRiderTicket(linkedTicket) ? "rider" : "driver") : null;
  useEffect(() => { if (linkedSide) setSide(linkedSide); }, [linkedSide]);
  // v0.17.2: the tickets of the country and zones picked in the top bar.
  // No zone could be read, so there is none to pick from: then no filter is sent, and the server gives his own zones.
  const zoneFilter = useLiveZonesFailure()?.empty ? NO_FILTER : zoneFilterOf(scope.effective);
  const zoneQuery = new URLSearchParams(zoneFilter.params).toString();
  const country = (["SE", "FR", "TN"] as const).find((c) => c === scope.market.id) ?? "SE";
  // Another country closes the chat ("Hand to" and the ready answers are that country's). Its half-written text stays.
  const shownCountry = useRef(country);
  useEffect(() => { if (shownCountry.current !== country) { shownCountry.current = country; openChat(""); } }, [country]);
  // BQ-A04 (owner item 109): 50 at a time with "Load more", in the server's order; the panel never sorts. v0.18.299
  // (contract.json#supportDesk.staffInbox): riders and drivers are two lists, the newest message first.
  const [older, setOlder] = useState(false);
  const list = useInfiniteQuery({
    queryKey: ["live", "tickets", status, assigned, origin, zoneQuery].concat(older ? "older" : side),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => (zoneFilter.denied ? Promise.resolve({ items: [], nextCursor: null } as InboxPage) : readUncounted<InboxPage>(client, inboxPath({ status: "", assigned, zoneQuery, origin, ...(older ? {} : { stage: status, side }) }, pageParam))),
    retry: (count, failure) => !oldInbox(failure) && count < 1,
    getNextPageParam: (last) => last.nextCursor,
  });
  // A server from before the two lists refuses the new filters: then today's one list, and the page says so.
  const refusedOld = oldInbox(list.error);
  useEffect(() => { if (refusedOld) setOlder(true); }, [refusedOld]);
  const items = joinInboxPages(list.data?.pages ?? []);
  const waiting = list.data?.pages[0]?.counts;
  // A colleague's chat stands in the list and does not open; only a Super admin reads it (the server enforces it).
  const shut = (item: SupportTicket) => isShut(item, admin?.adminId, admin?.role === "super");
  const picked = [origin, assigned].filter(Boolean).length;

  return (
    <div className="dx-page sp-page" data-testid="live-support">
      <header className="sp-head">
        {view === "tickets" ? <h2>{tr("Support")}</h2> : <button type="button" data-command="admin.ticket.view" onClick={() => setView("tickets")}><ArrowLeft size={18} aria-hidden="true" /> {tr("Tickets")}</button>}
        {view === "tickets" ? <button type="button" data-command="admin.ticket.view" data-testid="movera-new" aria-label={tr("New message")} title={tr("New message")} aria-pressed={composing} onClick={() => { setComposed(""); setComposing(!composing); }}><SquarePen size={17} aria-hidden="true" /></button> : null}
        {view === "tickets" ? <button type="button" data-command="admin.ticket.view" aria-label={tr("Settings")} title={tr("Settings")} onClick={() => setView("settings")}><Settings size={17} aria-hidden="true" /></button> : null}
        {view === "tickets" ? <button type="button" data-command="admin.ticket.view" aria-expanded={filters} onClick={() => setFilters(!filters)}>{tr("Filters")}{picked ? ` · ${picked}` : null}</button> : null}
      </header>
      {view === "settings" ? <><LiveAutoMessages country={country} /><LiveSupportSettings country={country} /><SupportAiSettings country={country} /></> : (
        <>
          {composing ? <MoveraComposer onSent={(done) => { setComposed(done); setComposing(false); void queryClient.invalidateQueries({ queryKey: ["live", "tickets"] }); }} /> : null}
          {composed ? <p role="status">{composed}</p> : null}
          {filters ? (
            <div className="sp-filters">
              <label>{tr("Ticket origin")}
                <select aria-label={tr("Ticket origin")} value={origin} onChange={(event) => setOrigin(event.target.value as typeof origin)}>
                  <option value="">{tr("All")}</option>
                  <option value="movera">{tr("From Movera")}</option>
                  <option value="person">{tr("From the person")}</option>
                </select>
              </label>
              <label>{tr("Who works on it")}
                <select aria-label={tr("Who works on it")} value={assigned} onChange={(event) => setAssigned(event.target.value as typeof assigned)}>
                  <option value="">{tr("Everyone")}</option>
                  <option value="me">{tr("Mine")}</option>
                  <option value="none">{tr("Nobody yet")}</option>
                </select>
              </label>
            </div>
          ) : null}
          {older ? <p className="op-help" data-testid="support-one-list">{`${tr("Riders")} · ${tr("Drivers")}: ${tr("Not available yet")}`}</p> : <>
          <div className="sp-sides" role="group" aria-label={tr("Who wrote it")}>
            {(["rider", "driver"] as const).map((who) => <button key={who} type="button" data-command="admin.ticket.view" aria-pressed={side === who} onClick={() => pickSide(who)}>{who === "rider" ? tr("Riders") : tr("Drivers")}{waiting?.[who].unread ? <b className="chat-unread" aria-label={`${tr("Unread reply")}: ${waiting[who].unread}`}>{waiting[who].unread}</b> : null}</button>)}
          </div>
          <div className="sp-states" role="group" aria-label={tr("Status")}>
            {CHIPS.map((chip) => <button key={chip.stage} type="button" data-command="admin.ticket.view" aria-pressed={status === chip.stage} onClick={() => setStatus(chip.stage)}>{tr(chip.label)}</button>)}
          </div></>}
          {list.error && !refusedOld ? <ErrorLine error={list.error} onRetry={() => void list.refetch()} /> : null}
          {items.length ? (
            <ul className="sp-rows" aria-label={tr("Tickets")} data-testid="live-ticket-list">
              {items.map((item) => <TicketRow key={item.ticketId} item={item} open={item.ticketId === openId} me={admin?.firstName} shut={shut(item)} onOpen={() => { if (shut(item)) sayLine(shutText(item)); else openChat(item.ticketId); }} />)}
              {list.hasNextPage ? <li className="pm-list-more" data-testid="live-ticket-more"><LoadMore hasMore={Boolean(list.hasNextPage)} loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()} /></li> : null}
            </ul>
          ) : list.error ? null : list.isLoading ? <p className="state-line">{tr("Loading.")}</p> : <p className="dx-calm">{tr("No tickets.")}</p>}
        </>
      )}
    </div>
  );
}
