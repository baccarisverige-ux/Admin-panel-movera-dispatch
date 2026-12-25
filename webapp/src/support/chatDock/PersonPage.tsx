import { Link } from "react-router";
import { formatNumber, tr, uiLocale } from "../../i18n";
import { statusLabel } from "../../domain/labels";
import { documentTypeName, shortDate } from "../../live/format";
import { useLiveSession } from "../../live/LiveSessionContext";
import { payText } from "../../live/TicketRide";
import { tripMoney } from "../../live/tripLive";
import type { LiveMoney } from "../../live/types";
import { Beside, RowLine, saysText, type Read } from "./ChatLines";
import { inside, partSays, type DriverContext, type PartState, type ReportKind, type RiderContext, type TicketContext, type TicketReports, type WarningKind } from "./rideContext";
import { openChat } from "./answerDrafts";
import { dayClock, starsText } from "./ticketState";

/**
 * Support › a conversation › View ride › Rider, or Driver and car: the person as lines (contract v0.18.306). First name
 * only; phone and e-mail stay behind the logged reveal on the person's own page. Reports, Warnings and Rating open
 * their own pages; only then is the second read asked for.
 */
type Side = "rider" | "driver";
export const PERSON_PAGES = ["reports", "warnings", "rating", "papers"] as const;
const money = (value: LiveMoney) => tripMoney(value.amountMinor, value.currency);
const average = (part: { average?: number; count?: number }) => [part.average === undefined ? "" : `★ ${formatNumber(part.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`, part.count === undefined ? "" : formatNumber(part.count)].filter(Boolean).join(" · ");

const REPORT_KIND: Record<ReportKind, string> = {
  get ride_dispute() { return tr("Ride dispute"); },
  get safety_ticket() { return tr("Safety ticket"); },
  get safety_case() { return tr("Safety case"); },
  get need_help() { return tr("Asked for help on Ride Check"); },
  get low_rating() { return tr("Low rating"); },
  get block() { return tr("Never match again"); },
  get cleaning_claim() { return tr("Cleaning claim"); },
};
/** Owner 2026-12-25: a rating says that it is a review; a request for help on Ride Check has no state of its own. */
const reportState = (row: { kind: ReportKind; outcome: string }) => row.kind === "low_rating" ? tr("Reviews") : row.kind === "need_help" ? ""
  : row.outcome === "open" ? tr("Report: open") : row.outcome === "ended" ? tr("Report: ended") : tr("No longer kept");
const WARNING_KIND: Record<WarningKind, string> = {
  get warning() { return tr("Warning"); },
  get pause() { return tr("Paused"); },
  get ban() { return tr("Banned"); },
  get blocked() { return tr("Blocked"); },
  get low_rating() { return tr("Automatic warning: low rating"); },
};
const PAPERS: Record<string, string> = {
  get all_valid() { return tr("All valid"); },
  get ends_soon() { return tr("Ends soon"); },
  get missing() { return tr("Something is missing"); },
  get in_review() { return tr("In review"); },
};

/** The line's fact, or the state words. */
function fact<T extends PartState>(from: Read<unknown>, whole: PartState | undefined, part: T | undefined, text: (part: T) => string): string {
  const one = inside(whole, part);
  const says = partSays(one, from.error, from.isPending);
  return says === "show" ? text(one!) || saysText("not_yet") : saysText(says);
}

function accountText(side: Side, person: RiderContext | DriverContext, zoneId: string | undefined): string {
  if (side === "driver") { const { status, note } = (person as DriverContext).account ?? {}; return [status ? statusLabel(status, "driverAccountStatus") : "", note].filter(Boolean).join(" · "); }
  const { level, reason, until } = (person as RiderContext).account ?? {};
  const words = level === "active" ? tr("Active") : level === "warning" ? tr("Warning") : level === "paused" ? tr("Paused") : level === "banned" ? tr("Banned") : level === "blocked" ? tr("Blocked") : "";
  return [words, until ? tr("until {0}", [dayClock(until, zoneId)]) : "", reason].filter(Boolean).join(" · ");
}

/** The safety reports are kept from this admin: said beside the others, so that the list is not read as whole. */
const noSafety = () => tr("{0}: {1}", [tr("Safety"), saysText("no_right")]);

/** The one fact of the person's line on the ride's page. */
export function personSum(side: Side, name: string, from: Read<TicketContext>, more = ""): string {
  const person = from.data?.[side];
  if (person?.erased) return tr("Account erased");
  const level = side === "rider" ? from.data?.rider?.account?.level : from.data?.driver?.account?.status;
  const state = level && level !== "active" ? accountText(side, person!, undefined).split(" · ")[0] : "";
  return [name, more, state].filter(Boolean).join(" · ");
}

export function PersonLines({ side, from, reports, zoneId, here, open }: { side: Side; from: Read<TicketContext>; reports: Read<TicketReports>; zoneId: string | undefined; here: string; open: (page: string) => void }) {
  const person = from.data?.[side];
  const rider = from.data?.rider;
  const driver = from.data?.driver;
  const line = <T extends PartState>(id: string, name: string, part: T | undefined, text: (part: T) => string) => <RowLine testId={`person-line-${id}`} name={name} sum={fact(from, person, part, text)} />;
  const page = (id: string, name: string, sum: string) => <RowLine testId={`person-line-${id}`} name={name} sum={sum} on={here === id} open={() => open(id)} />;
  const plain = (id: string, name: string, value: string | undefined) => line(id, name, person?.state === "present" ? (value === undefined ? undefined : { state: "present" as const }) : person, () => value ?? "");
  const second = reports.data?.[side];
  const reported = second || reports.error ? [fact(reports, second, second?.reports, (part) => formatNumber(part.count ?? part.items?.length ?? 0)), second?.reports?.safetyHidden ? noSafety() : ""].filter(Boolean).join(" · ") : tr("Open to read");
  const amounts = (part: { amounts?: LiveMoney[] }) => (part.amounts ?? []).map(money).join(" · ");
  const profile = side === "rider" ? rider?.riderId && `/riders/${encodeURIComponent(rider.riderId)}` : driver?.driverId && `/drivers/${encodeURIComponent(driver.driverId)}`;
  return (
    <div className="rr-list">
      {page("rating", tr("Rating"), fact(from, person, person?.rating, average))}
      {page("reports", tr("Reports about them"), reported)}
      {page("warnings", tr("Warnings"), fact(from, person, person?.account as PartState | undefined, () => tr("Account: {0}", [accountText(side, person!, zoneId)])))}
      {plain("rides", tr("Rides"), person?.rides === undefined ? undefined : formatNumber(person.rides))}
      {line("cancellations", tr("Cancellations"), person?.cancellations, (part) => [
        part.cancelled === undefined ? "" : tr("{0} cancelled", [formatNumber(part.cancelled)]),
        part.noShows === undefined ? "" : tr("{0} not there", [formatNumber(part.noShows)]),
        part.cancelPct === undefined ? "" : `${part.cancelPct}%`,
        side === "driver" && driver?.acceptancePct !== undefined ? tr("accepts {0}%", [String(Math.round(driver.acceptancePct))]) : "",
      ].filter(Boolean).join(" · "))}
      {side === "rider" ? <>
        {line("paying", tr("Way of paying"), rider?.payment, (part) => [part.lastUsed ? payText(part.lastUsed) : "", part.savedCard ? tr("Saved card") : ""].filter(Boolean).join(" · "))}
        {line("credit", tr("Credit"), rider?.credit, amounts)}
        {line("unpaid", tr("Unpaid"), rider?.unpaid, amounts)}
      </> : <>
        {line("car", tr("Car"), driver?.car, (part) => [`${part.make ?? ""} ${part.model ?? ""}`.trim(), part.plate, part.color, part.year].filter(Boolean).join(" · "))}
        {page("papers", tr("Documents"), fact(from, driver, driver?.papers, (part) => [part.summary ? PAPERS[part.summary] : "", part.endsOn ? shortDate(part.endsOn, uiLocale()) : ""].filter(Boolean).join(" · ")))}
      </>}
      {line("tickets", tr("Other tickets"), person?.earlierTickets, (part) => [part.count === undefined ? "" : formatNumber(part.count), part.lastAt ? dayClock(part.lastAt, zoneId) : ""].filter(Boolean).join(" · "))}
      {plain("joined", tr("Joined"), person?.memberSince ? shortDate(person.memberSince, uiLocale()) : undefined)}
      {profile ? <p><Link to={profile}>{side === "rider" ? tr("Open the rider's page") : tr("Open the driver's page")}</Link></p> : null}
    </div>
  );
}

/** Reports, Warnings, Rating or Documents of one person. */
export function PersonOne({ page, side, from, reports, zoneId }: { page: string; side: Side; from: Read<TicketContext>; reports: Read<TicketReports>; zoneId: string | undefined }) {
  const { can } = useLiveSession();
  const second = reports.data?.[side];
  const when = (iso: string) => dayClock(iso, zoneId);
  if (page === "papers") return (
    <Beside id="person-papers" part={inside(from.data?.driver, from.data?.driver?.papers)} from={from}>
      {(part) => <ul>{(part.items ?? []).map((row, at) => <li key={`${row.type}-${at}`}>{documentTypeName(row.type)}<small>{[statusLabel(row.status), row.expiresOn ? tr("until {0}", [shortDate(row.expiresOn, uiLocale())]) : ""].filter(Boolean).join(" · ")}</small></li>)}</ul>}
    </Beside>
  );
  if (page === "warnings") return (
    <Beside id="person-warnings" part={inside(second, second?.warnings)} from={reports}>
      {(part) => <ul>{(part.items ?? []).map((row, at) => <li key={`${row.at}-${at}`}>{WARNING_KIND[row.kind]}<small>{[when(row.at), row.until ? tr("until {0}", [when(row.until)]) : "", row.reason].filter(Boolean).join(" · ")}</small></li>)}</ul>}
    </Beside>
  );
  if (page === "rating") return (
    <Beside id="person-rating" part={inside(second, second?.rating)} from={reports}>
      {(part) => <>
        <p><strong>{average(part)}</strong></p>
        {part.spread ? <dl>{(["5", "4", "3", "2", "1"] as const).map((stars) => <div key={stars}><dt>{starsText(Number(stars))}</dt><dd>{formatNumber(part.spread![stars])}</dd></div>)}</dl> : null}
        <ul>{(part.reviews ?? []).map((row, at) => <li key={`${row.tripId}-${at}`}>{row.words}<small>{[starsText(row.stars), row.erased ? tr("Account erased") : row.firstName, when(row.at)].filter(Boolean).join(" · ")}</small></li>)}</ul>
      </>}
    </Beside>
  );
  const link = (row: { type: string; id: string }, words: string) => row.type === "ticket" ? <button type="button" className="ride-link" data-command="admin.ticket.view" onClick={() => openChat(row.id)}>{words}</button>
    : row.type === "trip" ? <Link to={`/trips/${encodeURIComponent(row.id)}`}>{words}</Link>
      : row.type === "incident" && can("incidents.read") ? <Link to={`/incidents?case=${encodeURIComponent(row.id)}`}>{words}</Link> : words;
  const outside = second?.reports?.outsideZones ? <p className="ride-muted">{tr("Some reports are outside your zones.")}</p> : null;
  return (
    <>
      <Beside id="person-reports" part={inside(second, second?.reports)} from={reports}>
        {(part) => <><ul>{(part.items ?? []).map((row, at) => (
          <li key={`${row.kind}-${row.ref.id}-${at}`}>{link(row.ref, REPORT_KIND[row.kind])}{row.words ? <p>{row.words}</p> : null}
            <small>{[row.stars ? starsText(row.stars) : "", row.fromErased ? tr("Account erased") : row.fromFirstName, when(row.at), reportState(row), row.hidden ? tr("Hidden by staff") : ""].filter(Boolean).join(" · ")}</small></li>
        ))}</ul>{outside}</>}
      </Beside>
      {second?.reports?.state === "none" ? outside : null}
      {second?.reports?.safetyHidden ? <p className="ride-muted" data-testid="person-reports-safety">{noSafety()}</p> : null}
    </>
  );
}
