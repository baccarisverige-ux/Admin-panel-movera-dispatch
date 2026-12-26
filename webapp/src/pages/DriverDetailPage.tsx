import { ONBOARDING_SETTINGS_KEY, contractTypeOf, emptySettingsBook, normalizeSettingsBook } from "../drivers/onboardingSettings";
import { TracePersonSwitch } from "../errors/TracePersonSwitch";
import { NO_PREFERRED_AREAS, preferredAreasText } from "../zones/areas";
import { isLiveData, liveDriverOf } from "../live/realData";
import { DRIVER_BY_ID_LIST } from "../live/listNames";
import { INCIDENTS_OF_DRIVER_LIST } from "../live/incidents";
import { LiveDriverPreferences } from "../live/LiveProfileData";
import { LivePayoutHold } from "../live/LivePayoutHold";
import { LiveBankHold } from "../live/LiveBankHold";
import { LiveDriverBankDetails } from "../live/LiveDriverBankDetails";
import { LiveDriverPayouts } from "../live/LiveDriverPayouts";
import { adjustmentCurrency, adjustmentDriverName } from "../live/payoutAdjustments";
import { LiveSessions } from "../live/LiveSessions";
import { LiveBiometricDevices } from "../live/LiveBiometricDevices";
import { LiveDriverCountry } from "../live/LiveDriverCountry";
import { LiveUnlockSignIn } from "../live/LiveUnlockSignIn";
import { LiveBlockedPairs } from "../live/LiveBlockedPairs";
import { useDriverPerformance } from "../live/useDriverPerformance";
import { DASH, liveDriverMonth, liveJoinedAt, liveLastOnline, orDash } from "../live/driverFacts";
import { logExport } from "../reports/activityLog";
import { LiveDriverDocuments } from "../live/LiveDriverDocuments";
import { LiveDocBox } from "../live/LiveDocBox";
import { LiveMessagePerson } from "../live/LiveMessagePerson";
import { activateEmphasised, driverCategoryFits, driverHistoryShown } from "../live/realOnly";
import { ActivationRefused, VehicleBlocked, refusedDetails } from "../live/ActivationRefused";
import { CarNoCountryError } from "../vehicles/CarNoCountryError";
import { callHref } from "../live/masking";
import { EmailVerifiedBadge } from "../live/EmailVerifiedBadge";
import { NotFoundRecord } from "../ui/NotFoundRecord";
import { belongsToDriver } from "../riders/match";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { AlertTriangle, ArrowLeft, Building2, Car, CheckCircle2, Hash, Mail, MapPin, MessageSquare, Phone, Star, StickyNote } from "lucide-react";
import { useAdminApi } from "../api/AdminApiContext";
import { useAudit, useRecords, useSlice } from "../api/hooks";
import { can } from "../auth/permissions";
import { useSession } from "../auth/SessionContext";
import { EarningsChart } from "../dashboard/EarningsChart";
import { change } from "../dashboard/earnings";
import { PeriodPicker } from "../dashboard/PeriodPicker";
import { parsePeriodOr, periodParams, periodWindow } from "../dashboard/period";
import { localDay } from "../dashboard/time";
import { DRIVER_DOCUMENTS, type DocId, type Vehicle } from "../drivers/gate";
import {
  driverActivationIssue,
  driverOps,
  emptyDriverOpsBook,
  reviewDriverDocument,
  sendDriverMessage,
  setAccountReason,
  setBankReview,
  setDocumentExpiry,
  setDriverCategory,
  setDriverNote,
  vehicleOps,
  type DriverOpsBook,
} from "../drivers/ops";
import { CATEGORIES as CATEGORY_INFO } from "../domain/contract";
import { NOTE_MAX, statusLabel } from "../domain/labels";
import { countHealth, docHealth } from "../fleet/documents";
import { useDocWarnDays } from "../drivers/useDocWarnDays";
import { driverPerformance, performanceWarning } from "../fleet/performance";
import { GOING_OFFLINE_CHIP_CLASS, liveDrivers, tripChipLabel } from "../dashboard/live";
import { liveTrip } from "../dashboard/liveTrip";
import { demoShift } from "../dashboard/scheduled";
import { TripCard, WaybillDialog } from "../dashboard/TripCard";
import { driverCode } from "../fleet/codes";
import { AccountChip, Avatar, DocSummary, DocumentsTable, Field, HealthPill, MessagesPanel, OnlinePill, Stat, type DocRow, type Presence } from "../fleet/ui";
import { formatMoney, market as marketById, marketOfZone, zoneById } from "../markets/markets";
import { CommandButton } from "../ui/CommandButton";
import { SensitiveValue } from "../ui/SensitiveValue";
import { MaskedText, RevealSensitive } from "../live/LiveReveal";
import { LiveDriverSignUp } from "../live/LiveDriverSignUp";
import { dateOfBirthText, type Revealed } from "../live/masking";
import { TabPanel, Tabs } from "../ui/Tabs";
import { tr, trn, uiLocale, trx, trSentences } from "../i18n";
import { auditActionText, auditActorText, mainDocuments, renewalFor } from "../live/format";
import { auditDetailText, offlineReasonText } from "../live/offlineReason";

const TABS = ["Overview", "Documents", "Performance", "Earnings", "Trips", "Vehicles", "Messages", "Notes", "Activity"];
const CATEGORIES: Vehicle["category"][] = ["economy", "comfort", "premium", "priority", "xl", "electric", "pet"];
const TEMPLATES = [
  "Your vehicle insurance expires soon. Please upload the new one.",
  "Please upload your document again, the photo is not readable.",
  "Your account is active again. Welcome back!",
];
const REVIEW_TEXT = ["Very friendly and on time.", "Clean car, smooth ride.", "Took a longer route than needed.", "Great music and conversation.", "Helped with my luggage, thank you!", "Arrived a bit late but drove safely."];

export function DriverDetailPage() {
  const { driverId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const { agent } = useSession();
  const drivers = useRecords("drivers", null);
  // Step 39 (plan 0.28a, audit A15 N7): live, the driver is read by id (GET /admin/drivers/{driverId}), so a driver
  // beyond the loaded list pages opens too; the demo reads the list.
  const driverById = useRecords(isLiveData() ? `${DRIVER_BY_ID_LIST}${driverId}` : "drivers", null);
  const vehicles = useRecords("vehicles", null);
  const trips = useRecords("trips", null);
  const payouts = useRecords("payouts", null);
  const fleets = useRecords("fleets", null);
  const tickets = useRecords("tickets", null);
  // L78-A (v0.18.78): this page lists the driver's cases of every status, read with the server's driverId filter (an
  // older server: every case, once per session); belongsToDriver below still narrows them.
  const incidents = useRecords(isLiveData() ? `${INCIDENTS_OF_DRIVER_LIST}${driverId}` : "incidents", null);
  const reservations = useRecords("reservations", null, { enabled: !isLiveData() }); // live: the driver's trip comes from the server
  const riders = useRecords("riders", null);
  const api = useAdminApi();
  const [waybillOpen, setWaybillOpen] = useState(false);
  const audit = useAudit();
  const store = useSlice<DriverOpsBook>("driverOps", emptyDriverOpsBook());
  const warnDaysFor = useDocWarnDays();
  const [tab, setTab] = useState(() => params.get("tab") ?? "overview");
  useEffect(() => {
    const restore = () => setTab(new URLSearchParams(window.location.search).get("tab") ?? "overview");
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  const [accountNote, setAccountNote] = useState("");
  // v0.18.54 §76 (step 36): the full values after Reveal, for this page view only (never cached or stored).
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  // §76: a revealed value belongs to ONE record; the route element is reused when only the id changes, so reset it.
  useEffect(() => setRevealed(null), [driverId]);
  const [bankNote, setBankNote] = useState("");
  const [privateNote, setPrivateNote] = useState("");
  const [notice, setNotice] = useState("");
  const [refused, setRefused] = useState<string[] | null>(null);
  const [now] = useState(() => Date.now());
  const period = parsePeriodOr(params, { kind: "month" });

  const driver = driverById.data?.find((item) => item.id === driverId) ?? drivers.data?.find((item) => item.id === driverId);
  // Step 34b's joins by driver id keep working when the driver is not in the loaded list.
  const driverRows = useMemo(() => (driver && !drivers.data?.some((item) => item.id === driver.id) ? [driver, ...(drivers.data ?? [])] : drivers.data ?? []), [driver, drivers.data]);
  const country = driver ? marketOfZone(driver.zoneId)?.id ?? "SE" : "SE";
  const market = marketById(country);
  const onboardingSettings = useSlice(ONBOARDING_SETTINGS_KEY, emptySettingsBook());
  // Demo ids → contract types; a type in the country's expiringTypes needs its expiry date to be approved (item 1).
  const expiringDemo = new Set(DRIVER_DOCUMENTS.filter((id) => normalizeSettingsBook(onboardingSettings.value).countries[country].document.expiringTypes.includes(contractTypeOf(id))) as string[]);
  const periodSearch = params.toString();
  const span = useMemo(() => periodWindow(parsePeriodOr(new URLSearchParams(periodSearch), { kind: "month" }), now, market.timeZone, uiLocale()), [periodSearch, now, market]);

  if (drivers.isLoading || driverById.isLoading || vehicles.isLoading || store.loading) return <p className="state-line">{tr("Loading driver.")}</p>;
  if (!driver) {
    return <NotFoundRecord kind="Driver" id={driverId} list="/drivers" back={tr("Back to drivers")} />;
  }
  if (agent?.scope.fleetPartnerId && driver.fleetId !== agent.scope.fleetPartnerId) {
    return (
      <div className="page-heading">
        <div>
          <h2>{tr("No access")}</h2>
          <p>{tr("This driver belongs to another fleet partner.")}</p>
          <Link to="/drivers">{tr("Back to drivers")}</Link>
        </div>
      </div>
    );
  }

  const role = agent?.role ?? "viewer";
  const driverSeed = { id: driver.id, name: driver.name, fleetId: driver.fleetId, status: driver.status, kind: driver.kind };
  const ops = driverOps(store.value, driverSeed);
  const cars = (vehicles.data ?? []).filter((item) => item.driverId === driverId);
  const carRecord = cars[0] ?? null;
  const car = carRecord ? vehicleOps(store.value, carRecord) : null;
  const fleet = (fleets.data ?? []).find((item) => item.id === driver.fleetId);
  const jobs = (trips.data ?? []).filter((item) => item.driverId === driverId);
  const pay = (payouts.data ?? []).filter((item) => item.driverId === driverId);
  // Live (owner rule, part 3): the server decides activation and holds the documents; nothing from local demo stores.
  const liveData = isLiveData();
  // Live (v0.18.0): the bank details are the bank_statement document; its status is the bank review.
  // v0.18.5 (owner G2-D1): new bank details uploaded over approved ones wait as a renewal; Approved / Rejected decide
  // the new ones (POST …/bank/review) while the current ones stay valid. G2-D5.7: a rejection needs the admin's words.
  const liveDocs = driver?.liveAccount?.documents ?? [];
  const bankDoc = mainDocuments(liveDocs).find((doc) => doc.type === "bank_statement");
  const bankRenewal = renewalFor(liveDocs, bankDoc?.documentId);
  const bankRenewalWaiting = bankRenewal?.status === "in_review";
  const liveBank = bankDoc?.status ?? "missing";
  const bankBox = !driver ? null : (
  <section className="fd-box">
    <h3>{tr("Bank account")}</h3>
    {liveData ? <p data-testid="live-bank-status"><strong>{statusLabel(liveBank, "documentStatus")}</strong></p> : <p>{ops.bank.holder} · •••• {ops.bank.last4} · <strong>{statusLabel(ops.bank.status, "documentStatus")}</strong></p>}
    {liveData && bankRenewal ? (
      <p className="fd-banner amber" data-testid="bank-renewal">
        {bankRenewalWaiting ? tr("New bank details are waiting for review. The current ones stay valid until a decision; Approved or Rejected below decides the new ones.") : tr("The new bank details were rejected. The current ones stay valid.")}{" "}
        <button data-command="admin.server.documentOpen" type="button" className="link-action" onClick={() => selectTab("documents")}>{tr("Compare in Documents")}</button>
      </p>
    ) : null}
    {!liveData && ops.bank.note ? <p className="state-line">{trn("Review note: {0}", ops.bank.note)}</p> : null}
    {liveData ? (
      <label className="fd-reason">
        <span>{tr("Why rejected (required to reject; the driver sees it)")}</span>
        <textarea value={bankNote} maxLength={1000} rows={2} onChange={(event) => setBankNote(event.target.value)} data-testid="bank-note" />
      </label>
    ) : null}
    <div className="fd-action-row">
      {(liveData ? (["approved", "rejected"] as const) : (["approved", "rejected", "in_review"] as const)).map((status) => (
        <CommandButton
          command="admin.driver.bankReview"
          key={status}
          className="dash-btn small ghost"
          type="button"
          targetId={driver.id}
          confirmTarget={false}
          scope={driver.zoneId}
          before={ops.bank.status}
          after={status}
          expectedSliceRev={store.value.draftRev}
          sliceKey="driverOps"
          value={liveData ? { note: bankNote.trim() } : setBankReview(store.value, driverSeed, status, agent?.id ?? "", accountNote)}
          disabled={liveData ? (status === "rejected" && !bankNote.trim()) || (!bankRenewalWaiting && liveBank === status) : ops.bank.status === status}
          title={liveData && status === "rejected" && !bankNote.trim() ? tr("Write why: the driver sees the reason.") : undefined}
          onDone={() => { if (status === "rejected") setBankNote(""); setNotice(tr("Bank details marked {0}.", [statusLabel(status, "documentStatus").toLowerCase()])); }}
        >
          {statusLabel(status, "documentStatus")}
        </CommandButton>
      ))}
    </div>
  </section>
  );
  const liveFacts = liveDriverOf(driver);
  const masked = Boolean(liveData && driver.liveSensitiveMasked);
  // REMINDERS 14c: Call is hidden when the phone is masked or this admin lacks drivers.viewSensitive (never dials '•').
  const driverCallHref = masked ? null : callHref(driver.phone, can(role, "drivers.viewSensitive"));
  const dob = driver.liveAccount?.dateOfBirth;
  const activationIssue = liveData ? null : driverActivationIssue(store.value, driverSeed, car);
  const driverAudits = (audit.data ?? []).filter((item) => item.targetId === driver.id).slice(0, 20);
  const money = (minor: number) => formatMoney(minor, country);
  const compact = (minor: number) => formatMoney(minor, country, { compact: true });
  const dateFormat = new Intl.DateTimeFormat(uiLocale(), { dateStyle: "medium", timeZone: market.timeZone });

  const docIds = DRIVER_DOCUMENTS as readonly DocId[];
  const docRows: DocRow[] = docIds.map((id) => ({ ...ops.documents[id], exempt: Boolean(driver.fleetId && id === "company_registration") }));
  const required = docRows.filter((row) => !row.exempt);
  const warnDays = warnDaysFor(driver.zoneId);
  const health = countHealth(required, now, warnDays);
  const allGreen = health.invalid === 0 && health.review === 0;
  const canReview = can(role, "documents.approve");

  const profile = { id: driver.id, zoneId: driver.zoneId, status: driver.status, stars: ops.ratings.stars, acceptancePct: ops.ratings.acceptancePct, cancellationPct: ops.ratings.cancellationPct };
  const report = driverPerformance(profile, span);
  const perf = report.current;
  const prev = report.previous;
  const sinceMonth = driverPerformance(profile, periodWindow({ kind: "month" }, now, market.timeZone, uiLocale()), false).current;
  const email = liveData ? driver.email ?? DASH : `${driver.name.toLowerCase().normalize("NFD").replace(/[^a-z\s]/g, "").trim().replace(/\s+/g, ".")}@${country === "SE" ? "mail.se" : country === "FR" ? "mail.fr" : "mail.tn"}`;
  const seed = Number(driver.id.replace(/\D/g, "")) || 1;
  const joined = driver.joinedAt ?? new Date(Date.parse("2026-10-05T00:00:00Z") - (60 + (seed * 37) % 800) * 86_400_000).toISOString();
  const live = liveDrivers(driverRows, vehicles.data ?? [], trips.data ?? [], incidents.data ?? [], 0).find((row) => row.id === driver.id);
  const presence: Presence = live?.state ?? "offline";
  const code = driverCode(driver);
  const mapTo = live ? `/?country=${country}&focus=${driver.id}` : null;
  const current = live ? liveTrip(live, { trips: trips.data ?? [], reservations: reservations.data ?? [], vehicles: vehicles.data ?? [], fleets: fleets.data ?? [], riders: riders.data ?? [] }, now, demoShift(now, api.demo)) : null;
  // Live (owner G2c): joined and last online only from the server (sign-up / terms date, last position), else "—".
  const liveJoined = liveData ? liveJoinedAt(driver.liveAccount) : null;
  const liveSeen = liveData ? liveLastOnline(liveFacts, Boolean(live)) : null;
  const lastOnline = liveData ? (liveSeen === "now" ? tr("Online now") : liveSeen ? dateFormat.format(Date.parse(liveSeen)) : DASH) : live ? tr("Online now") : driver.status === "active" ? (seed % 3 === 0 ? tr("Online now") : tr("{0} min ago", [5 + (seed % 50)])) : driver.status === "pending" ? tr("Never") : tr("{0} days ago", [7 + (seed % 9)]);

  function selectTab(id: string) {
    setTab(id);
    const next = new URLSearchParams(params);
    next.set("tab", id);
    setParams(next);
  }

  const accountAction = (
    command: "admin.driver.activate" | "admin.driver.onHold" | "admin.driver.suspend" | "admin.driver.reactivate",
    status: "active" | "on_hold" | "suspended",
    label: string,
    disabled = false,
    tone = "ghost",
  ) => (
    <CommandButton
      command={command}
      className={`dash-btn ${tone}`}
      type="button"
      targetId={driver.id}
      entityState={driver.status}
      scope={driver.zoneId}
      before={driver.status}
      after={status}
      collection="drivers"
      patch={{ status }}
      expectedSliceRev={store.value.draftRev}
      sliceKey="driverOps"
      value={setAccountReason(store.value, driverSeed, status, accountNote || label, agent?.id ?? "")}
      disabled={disabled}
      title={disabled && status === "active" ? activationIssue ?? undefined : undefined}
      onError={(error) => setRefused(status === "active" ? refusedDetails(error) : null)}
      onDone={() => {
        setRefused(null);
        setNotice(tr("Driver account is now {0}.", [statusLabel(status).toLowerCase()]));
        setAccountNote("");
      }}
    >
      {trx(label)}
    </CommandButton>
  );

  const buildDoc = (row: DocRow, draft: { status: DocRow["status"]; expiresAt: string; note: string }) => {
    const id = row.id as DocId;
    let value = store.value;
    const reviewed = draft.status !== row.status || draft.note.trim() !== row.note;
    if (reviewed) value = reviewDriverDocument(value, driverSeed, id, draft.status, agent?.id ?? "", draft.note);
    if (draft.expiresAt !== row.expiresAt) value = setDocumentExpiry(value, driverSeed, id, draft.expiresAt, agent?.id ?? "");
    return {
      command: reviewed ? "admin.driver.review" : "admin.driver.docExpiry",
      before: `${row.status} ${row.expiresAt || "no date"}`,
      after: `${draft.status} ${draft.expiresAt || "no date"}`,
      value,
      needsReason: reviewed,
    };
  };

  const reviews = (perf.trips && !liveData ? jobs : []).slice(0, 5).map((trip, index) => ({
    id: trip.id,
    rider: trip.name,
    stars: Math.max(3, Math.min(5, Math.round(ops.ratings.stars + ((seed + index) % 3 === 0 ? -1 : 0.2)))),
    text: REVIEW_TEXT[(seed + index) % REVIEW_TEXT.length],
  }));
  const statement = [["Item", "Amount"], ["Gross fares", money(perf.grossMinor)], ["Movera commission", money(-perf.commissionMinor)], ["Tips", money(perf.tipsMinor)], ["Bonuses", money(perf.bonusMinor)], ["Adjustments", money(perf.adjustmentsMinor)], ["Net earnings", money(perf.netMinor)]]
    .map((line) => line.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\n");

  return (
    <div className="fd-page fd-profile">
      <Link className="fd-back" to={{ pathname: "/drivers", search: params.get("country") ? `?country=${params.get("country")}` : "" }}>{trn("{0} Back to drivers", <ArrowLeft size={15} aria-hidden="true" />)}</Link>

      <section className="fd-hero" aria-label={tr("Driver")}>
        <div className="fd-hero-main">
          <Avatar name={driver.name} size={76} />
          <div className="fd-hero-title">
            <h2>{driver.name}</h2>
            <div className="fd-chips">
              <AccountChip status={driver.status} family="driverAccountStatus" />
              <OnlinePill presence={presence} />
              {live && tripChipLabel(live) ? <span className={GOING_OFFLINE_CHIP_CLASS} data-going-offline={live.goingOffline ? "true" : undefined} data-next-trips-off={live.nextTripsOff && !live.goingOffline ? "true" : undefined}>{tripChipLabel(live)}</span> : null}
              <span className="fd-chip code"><Hash size={13} aria-hidden="true" />{code}</span>
              {fleet ? (
                <Link className="fd-chip fleet" to={`/fleets/${fleet.ownerId ?? ""}`}><Building2 size={13} aria-hidden="true" />{fleet.name}</Link>
              ) : <span className="fd-chip">{tr("Independent driver")}</span>}
              <span className="fd-chip"><Star size={13} aria-hidden="true" />{liveData ? <LiveRating driverId={driver.id} facts={liveFacts} /> : ops.ratings.stars.toFixed(2)}</span>
              {liveData ? null : <DocSummary counts={health} total={required.length} />}
            </div>
            <p className="fd-sub">{driver.id} · {statusLabel(driver.status)} · {zoneById(driver.zoneId)?.name ?? driver.zoneId}, {trx(market.name)}</p>
          </div>
          <div className="fd-hero-actions">
            <label className="fd-reason">
              <span>{tr("Reason shown to the driver")}</span>
              <input value={accountNote} onChange={(event) => setAccountNote(event.target.value)} placeholder={tr("For example: insurance expired")} />
            </label>
            <div className="fd-action-row">
              {accountAction("admin.driver.activate", "active", "Activate", Boolean(activationIssue) || driver.status === "active", activateEmphasised(driver, allGreen) && driver.status !== "active" ? "" : "ghost")}
              {accountAction("admin.driver.onHold", "on_hold", "Put on hold", driver.status === "on_hold" || driver.status === "suspended")}
              {accountAction("admin.driver.suspend", "suspended", "Suspend", driver.status !== "active" && driver.status !== "on_hold")}
              {accountAction("admin.driver.reactivate", "active", "Reactivate", Boolean(activationIssue) || (driver.status !== "suspended" && driver.status !== "on_hold"))}
            </div>
            <div className="fd-action-row">
              {driverCallHref ? <CommandButton
                command="admin.driver.call"
                className="dash-btn ghost"
                type="button"
                targetId={driver.id}
                confirmTarget={false}
                scope={driver.zoneId}
                before="idle"
                after="call started"
                onDone={() => { window.location.href = driverCallHref; }}
              >{trn("{0}Call", <Phone size={15} aria-hidden="true" />)}</CommandButton> : null}
              <button type="button" data-command="admin.ui.dashboardTab" className="dash-btn ghost" onClick={() => selectTab("messages")}>{trn("{0}Message", <MessageSquare size={15} aria-hidden="true" />)}</button>
              {mapTo ? <Link className="dash-btn ghost" to={mapTo}>{trn("{0}See on map", <MapPin size={15} aria-hidden="true" />)}</Link> : <span className="dash-btn ghost off" title={tr("The driver is offline")}>{trn("{0}Offline", <MapPin size={15} aria-hidden="true" />)}</span>}
              <button type="button" data-command="admin.ui.dashboardTab" className="dash-btn ghost" onClick={() => selectTab("notes")}>{trn("{0}Note", <StickyNote size={15} aria-hidden="true" />)}</button>
            </div>
          </div>
        </div>
        <dl className="fd-facts">
          <Field label={tr("Driver code")}><Hash size={13} aria-hidden="true" /> {code}</Field>
          {masked ? (
            // v0.18.54 §76: the server masked this driver's phone / e-mail / date of birth for this admin; Reveal asks why and shows them once.
            <>
              <Field label={tr("Phone")}><Phone size={13} aria-hidden="true" /> <MaskedText value={driver.phone} revealed={revealed?.phone} field="phone" dash={DASH} /> {revealed ? null : <RevealSensitive kind="driver" id={driver.id} onRevealed={setRevealed} />}</Field>
              <Field label={tr("Email")}><Mail size={13} aria-hidden="true" /> <MaskedText value={driver.email} revealed={revealed?.email} field="email" dash={DASH} /><EmailVerifiedBadge email={driver.email} verifiedAt={driver.emailVerifiedAt} /></Field>
            </>
          ) : (
            <>
              <Field label={tr("Phone")}><Phone size={13} aria-hidden="true" /> <SensitiveValue value={driver.phone} permission="drivers.viewSensitive" command="admin.driver.revealSensitive" targetId={driver.id} label={tr("Phone")} /></Field>
              <Field label={tr("Email")}><Mail size={13} aria-hidden="true" /> {email}{liveData ? <EmailVerifiedBadge email={driver.email} verifiedAt={driver.emailVerifiedAt} /> : null}</Field>
            </>
          )}
          {liveData && (dob || revealed?.dateOfBirth) ? <Field label={tr("Date of birth")}><MaskedText value={dateOfBirthText(dob, uiLocale(), DASH)} revealed={revealed?.dateOfBirth ? dateOfBirthText(revealed.dateOfBirth, uiLocale(), DASH) : null} field="dob" dash={DASH} /></Field> : null}
          <Field label={tr("Zone")}>{zoneById(driver.zoneId)?.name ?? driver.zoneId}</Field>
          <Field label={tr("Vehicle")}><Car size={13} aria-hidden="true" /> {carRecord ? `${carRecord.make ?? ""} ${carRecord.model ?? ""} · ${carRecord.plate ?? carRecord.id}` : tr("No vehicle linked")}</Field>
          <Field label={tr("Payouts go to")}>{fleet ? tr("{0} (fleet)", [fleet.name]) : liveData ? DASH : tr("The driver · bank •••• {0}", [ops.bank.last4])}</Field>
          <Field label={tr("Joined")}>{liveData ? (liveJoined ? dateFormat.format(Date.parse(liveJoined)) : DASH) : dateFormat.format(Date.parse(joined))}</Field>
          <Field label={tr("Last online")}>{lastOnline}</Field>
          {liveData && liveFacts?.offlineReason ? <Field label={tr("Offline reason")}><span data-offline-reason={liveFacts.offlineReason}>{offlineReasonText(liveFacts.offlineReason, { note: liveFacts.offlineNote })}{liveFacts.offlineAt ? ` · ${tr("Set offline {0}", [dateFormat.format(Date.parse(liveFacts.offlineAt))])}` : ""}</span></Field> : null}
          {liveData ? <Field label={tr("Favourite areas")}>{trx(preferredAreasText(liveFacts?.preferredAreas) ?? NO_PREFERRED_AREAS)}</Field> : null}
          {liveData ? <Field label={tr("Home area")}>{liveFacts?.homeArea ? `${liveFacts.homeArea.label ? `${liveFacts.homeArea.label} · ` : ""}${liveFacts.homeArea.lat.toFixed(4)}, ${liveFacts.homeArea.lng.toFixed(4)}` : tr("Not set by the driver")}</Field> : null}

        </dl>
      </section>

      {/* v0.18.162 (owner 2026-11-25 "Yes"): the Country field, the only place to change it; red error with none. */}
      {liveData ? <LiveDriverCountry driverId={driver.id} country={driver.liveAccount?.country} /> : null}
      {liveData ? <LiveDriverSignUp driverId={driver.id} address={driver.liveAccount?.address} personalNumber={driver.liveAccount?.personalNumber} taxiLicenseNumber={driver.liveAccount?.taxiLicenseNumber} /> : null}
      {refused ? <ActivationRefused details={refused} country={driver?.liveAccount?.country} /> : null}
      {notice || store.message ? <p className="fd-notice" role="status">{trSentences(notice)} {trSentences(store.message)}</p> : null}
      {liveData ? null : driver.status === "active" && health.invalid ? (
        <p className="fd-banner red">{trn("{0} {1} document{2} missing, wrong or expired. Consider putting the account on hold.", <AlertTriangle size={16} aria-hidden="true" />, health.invalid, health.invalid > 1 ? tr("s are") : tr(" is"))}</p>
      ) : driver.status !== "active" && allGreen && !activationIssue ? (
        <p className="fd-banner green">{trn("{0} All documents are valid. The account can be activated.", <CheckCircle2 size={16} aria-hidden="true" />)}</p>
      ) : activationIssue && driver.status !== "active" ? (
        <p className="fd-banner amber">{trn("{0} Activation check: {1}", <AlertTriangle size={16} aria-hidden="true" />, activationIssue)}</p>
      ) : null}
      {ops.accountReason ? <p className="fd-sub">{trn("Latest account reason: {0}", ops.accountReason)}</p> : null}

      <Tabs tabs={TABS} activeId={tab} onChange={selectTab} />
      <div className="fd-panel">
        <TabPanel id="overview" activeId={tab}>
          <section className="fd-box fd-cats" aria-labelledby="cats-title">
            <div className="fd-section-head">
              <div>
                <h3 id="cats-title">{tr("Categories this driver can drive")}</h3>
                <p>{trn("Switch each category on or off. Ride offers only come in for categories that are on{0}.", car ? "" : tr(", and a vehicle must be linked"))}</p>
                <p className="fd-sub">{tr("The driver sees only these in the app and can switch some of them off, for example drive Comfort but not Movera. Offers follow the driver's choice. The driver can never switch on a category that is off here.")}</p>
              </div>
            </div>
            <div className="cat-grid">
              {CATEGORIES.map((category) => {
                // Live: the server's categories of the driver (PUT /admin/drivers/{id}/categories, v0.18.0).
                const enabled = liveData ? (driver.liveAccount?.categoryIds ?? []).includes(category) : ops.categories[category];
                const info = CATEGORY_INFO.find((item) => item.id === category);
                // L-a (A15 item 7): live, the server's Vehicle.fitCategories only (null: unknown, no "does not fit").
                const fits = driverCategoryFits(carRecord, category, !car ? false : category === "xl" ? car.seats >= 6 : category === "electric" ? car.fuel === "electric" : category === "premium" ? car.year >= 2020 : true);
                return (
                  <CommandButton
                    command="admin.driver.category"
                    key={category}
                    className={enabled ? "cat-toggle on" : "cat-toggle"}
                    type="button"
                    targetId={driver.id}
                    confirmTarget={false}
                    scope={driver.zoneId}
                    before={enabled ? "enabled" : "disabled"}
                    after={enabled ? "disabled" : "enabled"}
                    expectedSliceRev={store.value.draftRev}
                    sliceKey="driverOps"
                    value={liveData ? { categoryId: category, on: !enabled } : setDriverCategory(store.value, driverSeed, category, !enabled, agent?.id ?? "")}
                    aria-label={tr("{0}: {1}", [info?.label ?? category, enabled ? `${tr("on")}, ${tr("Turn off")}` : `${tr("off")}, ${tr("Turn on")}`])}
                    onDone={() => setNotice(tr("{0} {1} for {2}.", [info?.label ?? category, enabled ? tr("turned off") : tr("turned on"), driver.name]))}
                    // The toggle is small: a refusal (e.g. the last category, no car) is said in the page's notice line.
                    onError={(error) => setNotice(error instanceof Error ? error.message : "")}
                  >
                    <span className="cat-name">{trx(info?.label) ?? category}</span>
                    <span className="cat-switch" aria-hidden="true"><i /></span>
                    <small>{trn("{0} seats{1}", info?.seats ?? 4, fits === false ? tr(" · vehicle does not fit") : "")}</small>
                  </CommandButton>
                );
              })}
            </div>
          </section>
          {current ? (
            <div className="fd-current">
              <h3>{tr("Current trip")}</h3>
              <TripCard
                trip={current}
                locale={market.locale}
                timeZone={market.timeZone}
                routeLink={mapTo ?? undefined}
                onWaybill={() => setWaybillOpen(true)}
                tripLink={current.tripId.startsWith("T-") ? `/drivers/${driver.id}?tab=trips` : `/trips/${current.tripId}`}
              />
            </div>
          ) : null}
          {waybillOpen && current ? <WaybillDialog waybill={current.waybill} onClose={() => setWaybillOpen(false)} /> : null}
          <div className="fd-grid-2">
            <section className="fd-box">
              <h3>{tr("Documents")}</h3>
              {liveData ? <LiveDocBox driverId={driver.id} /> : (<>
              <div className="fd-health-big">
                <span className="h-valid">{trn("{0}Valid", <strong>{health.valid}</strong>)}</span>
                <span className="h-expiring">{trn("{0}Expiring", <strong>{health.expiring}</strong>)}</span>
                <span className="h-invalid">{trn("{0}Missing or wrong", <strong>{health.invalid}</strong>)}</span>
                <span className="h-review">{trn("{0}Waiting review", <strong>{health.review}</strong>)}</span>
              </div>
              <ul className="fd-mini-docs">
                {required.filter((row) => docHealth(row, now, warnDays).health !== "valid").map((row) => {
                  const state = docHealth(row, now, warnDays);
                  return <li key={row.id} className={`h-${state.health}`}><i aria-hidden="true" />{row.id.replaceAll("_", " ")} · {trx(state.label)}</li>;
                })}
              </ul>
              </>)}
              <button type="button" data-command="admin.ui.dashboardTab" className="link-action" onClick={() => selectTab("documents")}>{tr("Open documents →")}</button>
            </section>
            {liveData ? <LivePayoutHold driverId={driver.id} hold={liveFacts?.payoutHold ?? null} /> : null}
            {/* v0.18.226 (contract.json#payoutHold.bankChange): the bank change pause, apart from the manual hold. */}
            {liveData ? <LiveBankHold driverId={driver.id} /> : null}
            {/* v0.18.281 (contract.json#driverBankDetails): the bank the driver typed, masked, with the one reveal. */}
            {liveData ? <LiveDriverBankDetails driverId={driver.id} /> : null}
            {/* DRIVER-WALLET-PAYOUT-DETAILS (owner 2026-12-14): his weekly payouts and "Add or take money". */}
            {liveData ? <LiveDriverPayouts driverId={driver.id} currency={adjustmentCurrency(driver.liveAccount?.country, country)} driverName={adjustmentDriverName(driver)} /> : null}
            {liveData ? <LiveUnlockSignIn kind="driver" id={driver.id} phone={revealed?.phone ?? null} /> : null}
            {/* v0.18.149 (owner G12 Q6): the driver's signed-in phones, signed out one or all with a reason. */}
            {liveData ? <LiveSessions kind="driver" id={driver.id} /> : null}
            {/* v0.18.189 (contract.json#biometricSignIn.admin): the driver's Face ID phones, revoked one or all with a reason. */}
            {liveData ? <LiveBiometricDevices kind="driver" id={driver.id} /> : null}
            {liveData ? <LiveBlockedPairs person={{ driverId: driver.id }} /> : null}
            <section className="fd-box">
              <h3>{tr("This month")}</h3>
              {liveData ? <LiveMonth driverId={driver.id} facts={liveFacts} /> : (
              <div className="fd-stats compact">
                <Stat label={tr("Rating")} value={sinceMonth.rating ? sinceMonth.rating.toFixed(2) : "—"} warn={performanceWarning("rating", sinceMonth.rating)} />
                <Stat label={tr("Trips")} value={String(sinceMonth.trips)} />
                <Stat label={tr("Acceptance")} value={`${ops.ratings.acceptancePct}%`} warn={performanceWarning("acceptancePct", ops.ratings.acceptancePct)} />
                <Stat label={tr("Cancel rate")} value={`${ops.ratings.cancellationPct}%`} warn={performanceWarning("cancellationPct", ops.ratings.cancellationPct)} />
                <Stat label={tr("Online")} value={`${sinceMonth.onlineHours} h`} />
                <Stat label={tr("Net earnings")} value={compact(sinceMonth.netMinor)} />
              </div>)}
              <button type="button" data-command="admin.ui.dashboardTab" className="link-action" onClick={() => selectTab("performance")}>{tr("Open performance →")}</button>
            </section>
          </div>
        </TabPanel>

        <TabPanel id="documents" activeId={tab}>
          <LiveDriverDocuments driverId={driver.id} />
          {/* Live (owner G2 R10): only the server's documents above; the demo table and its expiring list are demo only. */}
          {liveData ? null : <>
          <div className="fd-section-head">
            <div>
              <h3>{tr("Documents")}</h3>
              <p>{tr("Set each document on its own and write its expiry date. Documents expiring within 30 days turn orange automatically.")}</p>
              <div className="fd-legend"><HealthPill health="valid">{tr("Valid")}</HealthPill><HealthPill health="expiring">{tr("Expires soon")}</HealthPill><HealthPill health="invalid">{tr("Missing, wrong or expired")}</HealthPill><HealthPill health="review">{tr("Waiting review")}</HealthPill></div>
            </div>
            {/* Owner decision 18 (2026-10-29): "Remove the button" — documents are approved one by one. */}
          </div>
          <DocumentsTable
            label={tr("Driver documents")}
            rows={docRows}
            nowMs={now}
            warnDays={warnDays}
            timeZone={market.timeZone}
            canEdit={canReview}
            targetId={driver.id}
            scope={driver.zoneId}
            sliceKey="driverOps"
            expectedSliceRev={store.value.draftRev}
            build={buildDoc}
            onSaved={setNotice}
            expiring={expiringDemo}
          />
          </>}
        </TabPanel>

        <TabPanel id="performance" activeId={tab}>
          {liveData ? <LiveMonth driverId={driver.id} facts={liveFacts} /> : <>
          <div className="fd-section-head">
            <div><h3>{tr("Performance")}</h3><p>{trx(span.label)} · {span.compareLabel}</p></div>
            <PeriodPicker period={period} today={localDay(now, market.timeZone)} onChange={(next) => setParams(periodParams(next, params))} />
          </div>
          <div className="fd-stats">
            <Stat label={tr("Rating")} value={perf.rating ? perf.rating.toFixed(2) : "—"} delta={change(perf.rating, prev.rating)} warn={performanceWarning("rating", perf.rating)} hint={tr("{0} ratings", [perf.ratings])} />
            <Stat label={tr("Completed trips")} value={String(perf.trips)} delta={change(perf.trips, prev.trips)} />
            <Stat label={tr("Acceptance rate")} value={`${perf.acceptancePct}%`} warn={performanceWarning("acceptancePct", perf.acceptancePct)} />
            <Stat label={tr("Cancellation rate")} value={`${perf.cancellationPct}%`} inverse warn={performanceWarning("cancellationPct", perf.cancellationPct)} />
            <Stat label={tr("Rider no-shows")} value={String(perf.noShows)} delta={change(perf.noShows, prev.noShows)} inverse />
            <Stat label={tr("Online hours")} value={`${perf.onlineHours} h`} delta={change(perf.onlineHours, prev.onlineHours)} />
            <Stat label={tr("Time on trips")} value={`${perf.utilisationPct}%`} />
            <Stat label={tr("Average pickup")} value={`${perf.avgPickupMin} min`} delta={change(perf.avgPickupMin, prev.avgPickupMin)} inverse />
            <Stat label={tr("Distance")} value={`${new Intl.NumberFormat(uiLocale()).format(perf.distanceKm)} km`} delta={change(perf.distanceKm, prev.distanceKm)} />
            <Stat label={tr("Complaints")} value={String(perf.complaints)} delta={change(perf.complaints, prev.complaints)} inverse />
          </div>
          <section className="fd-box">
            <h3>{tr("Latest reviews")}</h3>
            {reviews.length === 0 ? <p className="state-line">{tr("No reviews yet.")}</p> : (
              <ul className="fd-reviews">
                {reviews.map((review) => (
                  <li key={review.id}>
                    <span className="fd-stars" role="img" aria-label={tr("{0} stars", [review.stars])}>{[1, 2, 3, 4, 5].map((index) => <Star key={index} size={14} aria-hidden="true" className={index <= review.stars ? "on" : undefined} />)}</span>
                    <p>{review.text}</p>
                    <small>{review.rider} · <Link to={`/trips/${review.id}`}>{review.id}</Link></small>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>}
        </TabPanel>

        <TabPanel id="earnings" activeId={tab}>
          {liveData ? <><LiveMonth driverId={driver.id} facts={liveFacts} earnings />{bankBox}</> : <>
          <div className="fd-section-head">
            <div><h3>{tr("Earnings")}</h3><p>{trx(span.label)} · {fleet ? tr("paid to {0}", [fleet.name]) : tr("paid to the driver")}</p></div>
            <div className="fd-head-tools">
              <PeriodPicker period={period} today={localDay(now, market.timeZone)} onChange={(next) => setParams(periodParams(next, params))} />
              <a className="dash-btn ghost" onClick={() => logExport(agent?.id, `Statement of ${driver.name}`)} download={`movera-${driver.id}-statement.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(statement)}`}>{tr("Download statement")}</a>
            </div>
          </div>
          <div className="fd-earn">
            <dl className="fd-ledger">
              <div><dt>{tr("Gross fares")}</dt><dd>{money(perf.grossMinor)}</dd></div>
              <div><dt>{trn("Movera commission {0}", <small>{tr("20% placeholder")}</small>)}</dt><dd>−{money(perf.commissionMinor)}</dd></div>
              <div><dt>{tr("Tips")}</dt><dd>+{money(perf.tipsMinor)}</dd></div>
              <div><dt>{tr("Bonuses")}</dt><dd>+{money(perf.bonusMinor)}</dd></div>
              <div><dt>{tr("Adjustments and refunds")}</dt><dd>{money(perf.adjustmentsMinor)}</dd></div>
              <div className="total"><dt>{tr("Net earnings")}</dt><dd>{money(perf.netMinor)}</dd></div>
              <div><dt>{tr("Per trip · per online hour")}</dt><dd>{perf.trips ? money(perf.netMinor / perf.trips) : "—"} · {perf.onlineHours ? money(perf.netMinor / perf.onlineHours) : "—"}</dd></div>
            </dl>
            <div className="fd-box">
              <h3>{tr("Net earnings")}</h3>
              <EarningsChart points={report.series} format={money} formatAxis={compact} compareLabel={span.compareLabel} />
            </div>
          </div>
          <div className="fd-grid-2">
            <section className="fd-box">
              <h3>{tr("Payouts")}</h3>
              {pay.length === 0 ? <p className="state-line">{fleet ? tr("Payouts are made to {0}.", [fleet.name]) : tr("No payout yet.")}</p> : (
                <ul className="fd-list">{pay.map((item) => <li key={item.id}><Link to={`/payouts/${item.id}`}>{item.name}</Link><span>{money(item.fareOre ?? 0)}</span><span className={`fd-chip s-${item.status}`}>{statusLabel(item.status, "payoutStatus")}</span></li>)}</ul>
              )}
            </section>
            {bankBox}
          </div>
        </>}
        </TabPanel>

        <TabPanel id="trips" activeId={tab}>
          <h3>{tr("Trips")}</h3>
          <p className="fd-sub">{trn("{0} trips in the demo records.", jobs.length)}</p>
          <ul className="fd-list">
            {jobs.slice(0, 20).map((trip) => (
              <li key={trip.id}>
                <Link to={`/trips/${trip.id}`}>{trip.id}</Link>
                <span>{trip.name}</span>
                <span>{zoneById(trip.zoneId)?.name ?? trip.zoneId}</span>
                <span className={`fd-chip s-${trip.status}`}>{statusLabel(trip.status)}</span>
                <span className="num">{money(trip.fareOre ?? 0)}</span>
              </li>
            ))}
          </ul>
        </TabPanel>

        <TabPanel id="vehicles" activeId={tab}>
          <h3>{tr("Vehicles")}</h3>
          {cars.length === 0 ? <p>{liveData ? tr("No vehicle linked. A car is not needed to activate the account.") : tr("No vehicle linked. Activation remains blocked.")}</p> : cars.map((record) => {
            const vehicle = vehicleOps(store.value, record);
            return (
              <div key={record.id} className="fd-vehicle">
                <Car size={22} aria-hidden="true" />
                <div>
                  <Link to={`/vehicles/${record.id}`}><strong>{record.plate ?? record.id}</strong></Link>
                  <p>{trn("{0} {1} · {2} · {3} seats · {4} · {5}", record.make ?? tr("Vehicle"), record.model ?? "", vehicle.year, vehicle.seats, vehicle.fuel, vehicle.category)}</p>
                  {liveData ? <small>{statusLabel(record.status)}</small> : <small>{trn("Inspection until {0} · insurance until {1} · {2}", vehicle.inspectionExpiresAt || "—", vehicle.insuranceExpiresAt || "—", statusLabel(record.status))}</small>}
                  <VehicleBlocked missing={record.liveVehicleMissing} country={record.liveVehicleDocs?.country} />
                  {/* v0.18.161 (owner "Show as errors and must check what happen"). */}
                  <CarNoCountryError record={record} compact />
                </div>
              </div>
            );
          })}
          <p className="fd-sub">{tr("Which categories this driver may drive is set on the Overview tab.")}</p>
        </TabPanel>

        <TabPanel id="messages" activeId={tab}>
          {/* v0.18.56 §78 (G9-2.12): live, Message opens a ticket in the driver's Support inbox. */}
          {liveData ? <LiveMessagePerson kind="driver" id={driver.id} name={driver.name} /> : <MessagesPanel
            messages={ops.messages ?? []}
            contactName={driver.name}
            command="admin.driver.message"
            targetId={driver.id}
            scope={driver.zoneId}
            sliceKey="driverOps"
            expectedSliceRev={store.value.draftRev}
            build={(text) => sendDriverMessage(store.value, driverSeed, text, agent?.id ?? "", new Date().toISOString())}
            templates={TEMPLATES}
            onSent={() => setNotice(tr("Message sent to {0}.", [driver.name]))}
            locale={market.locale}
            timeZone={market.timeZone}
          />}
        </TabPanel>

        <TabPanel id="notes" activeId={tab}>
          <h3>{tr("Private notes")}</h3>
          <p className="fd-note">{ops.note || tr("No private note stored yet.")}</p>
          <label className="fd-textarea">{trn("Private internal note{0}", <textarea value={privateNote} maxLength={NOTE_MAX} onChange={(event) => setPrivateNote(event.target.value)} />)}</label>
          <CommandButton
            command="admin.driver.note"
            className="dash-btn"
            type="button"
            targetId={driver.id}
            confirmTarget={false}
            scope={driver.zoneId}
            before={ops.note || "empty"}
            after={privateNote || "empty"}
            expectedSliceRev={store.value.draftRev}
            sliceKey="driverOps"
            value={setDriverNote(store.value, driverSeed, privateNote, agent?.id ?? "")}
            disabled={!privateNote.trim()}
            onDone={() => {
              setNotice(tr("Private driver note saved."));
              setPrivateNote("");
            }}
          >{tr("Save private note")}</CommandButton>
        </TabPanel>

        <TabPanel id="activity" activeId={tab}>
          <div className="fd-grid-2">
            <section className="fd-box">
              <h3>{tr("History")}</h3>
              {/* L-a (A15 item 6): the seeded demo history is never shown live; "—" (owner G2c: no "Not connected yet" here). */}
              {(() => { const history = driverHistoryShown(ops); return history ? <ul className="fd-timeline">{history.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul> : <p className="state-line" data-testid="driver-history-none">{DASH}</p>; })()}
            </section>
            <section className="fd-box">
              <h3>{tr("Audited actions")}</h3>
              {driverAudits.length === 0 ? <p className="state-line">{tr("No audited action on this driver yet.")}</p> : (
                <ul className="fd-timeline">{driverAudits.map((item) => <li key={item.id}>{item.at.slice(0, 16).replace("T", " ")} · {auditActionText(item.action)}{auditDetailText(item) ? ` · ${auditDetailText(item)}` : ""} · {item.result} · {auditActorText(item.actorId)}</li>)}</ul>
              )}
              <h3>{tr("Support and safety")}</h3>
              <ul className="fd-timeline">
                {(tickets.data ?? []).filter((item) => belongsToDriver(item, driver, driverRows)).map((ticket) => <li key={ticket.id}><Link to={`/tickets/${ticket.id}`}>{ticket.id}</Link> · {statusLabel(ticket.status, "ticketStatus")}</li>)}
                {(incidents.data ?? []).filter((item) => belongsToDriver(item, driver, driverRows)).map((incident) => <li key={incident.id}><Link to={`/incidents/${incident.id}`}>{incident.id}</Link> · {statusLabel(incident.status, "incidentStatus")}</li>)}
                <li><Link to="/support">{tr("Open support queue")}</Link> · <Link to="/incidents">{tr("Open incident center")}</Link></li>
              </ul>
            </section>
          </div>
        </TabPanel>
        {liveData ? <LiveDriverPreferences driverId={driver.id} /> : null}
        <TracePersonSwitch actor="driver" subjectId={driver.id} />
      </div>
    </div>
  );
}

/** Live (owner G3-D2): the server's Driver.performance (rating, acceptance %, cancel %, last 30 days); "—" when null. */
function LiveRating({ driverId, facts }: { driverId: string; facts: ReturnType<typeof liveDriverOf> }) {
  const month = liveDriverMonth(facts, useDriverPerformance(driverId));
  return <>{orDash(month.rating, (value) => value.toFixed(2))}</>;
}

/** Live (owner G2c, G3-D2): rating, acceptance and cancel rate from Driver.performance; trips, hours and earnings per driver are not sent yet, so "—". */
function LiveMonth({ driverId, facts, earnings = false }: { driverId: string; facts: ReturnType<typeof liveDriverOf>; earnings?: boolean }) {
  const month = liveDriverMonth(facts, useDriverPerformance(driverId));
  return (
    <div className="fd-stats compact" data-testid="live-driver-month">
      {earnings ? null : <>
        <Stat label={tr("Rating")} value={orDash(month.rating, (value) => value.toFixed(2))} warn={month.rating === null ? null : performanceWarning("rating", month.rating)} />
        <Stat label={tr("Trips")} value={orDash(month.trips)} />
        <Stat label={tr("Acceptance")} value={orDash(month.acceptancePct, (value) => `${value}%`)} warn={month.acceptancePct === null ? null : performanceWarning("acceptancePct", month.acceptancePct)} />
        <Stat label={tr("Cancel rate")} value={orDash(month.cancellationPct, (value) => `${value}%`)} warn={month.cancellationPct === null ? null : performanceWarning("cancellationPct", month.cancellationPct)} />
        <Stat label={tr("Online")} value={orDash(month.onlineHours, (value) => `${value} h`)} />
      </>}
      <Stat label={tr("Net earnings")} value={orDash(month.netMinor)} />
    </div>
  );
}
