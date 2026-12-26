import { Fragment, lazy, Suspense, useEffect, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { AssignPanelProvider } from "./dispatch/AssignPanelHost";
import { IncidentAlarm } from "./live/IncidentAlarm";
import { AdminLiveEvents } from "./live/AdminLiveEvents";
import { adminTrace } from "./errors/adminTrace";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { can, canUseZone } from "./auth/permissions";
import { SessionProvider, useSession } from "./auth/SessionContext";
import { AppShell } from "./layout/AppShell";
import { LIVE_HIDDEN_PAGES, MENU, menuItem, opensPage, pageForPath, redirectTarget, type MenuItem } from "./nav";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundRecord } from "./ui/NotFoundRecord";
import { ChunkBoundary } from "./ui/ChunkBoundary";
import { loadPage } from "./ui/chunkError";
import { I18nProvider } from "./i18n/I18nProvider";
import { tr, trx } from "./i18n";
import { useAdminApi } from "./api/AdminApiContext";
import { LiveSessionProvider, useLiveSessionMaybe } from "./live/LiveSessionContext";
// The live client and its settings code load only in a live build, so the demo's first load stays small.
const LiveAdminApiProvider = lazy(() => import("./live/LiveAdminApiProvider").then((module) => ({ default: module.LiveAdminApiProvider })));
import { TestServerBanner } from "./layout/TestServerBanner";
import { connectionOf } from "./live/connection";
import { pageNeedsZones, useLiveZonesFailure } from "./live/zonesFailure";
import { ErrorLine } from "./live/ui";
import { HeldMoneyBox } from "./live/HeldMoneyBox";

// Pages load on first visit, so the sign-in screen and the shell do not wait for every page and map library.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same constraint as React.lazy itself
function lazyPage<M extends Record<K, ComponentType<any>>, K extends keyof M & string>(load: () => Promise<M>, name: K): LazyExoticComponent<M[K]> {
  // Launch fix 2026-11-20: a file that fails once is fetched once more (ui/chunkError.ts loadPage); then ChunkBoundary shows Reload.
  return lazy(() => loadPage(load).then((module) => ({ default: module[name] })));
}
// Job 19: in its own file, so the first load stays inside its budget (scripts/check-bundle.mjs).
const ChatDock = lazyPage(() => import("./support/chatDock/ChatDock"), "ChatDock");
const AuditPage = lazyPage(() => import("./pages/AuditPage"), "AuditPage");
const ComingPage = lazyPage(() => import("./pages/ComingPage"), "ComingPage");
const ChatPage = lazyPage(() => import("./pages/ChatPage"), "ChatPage");
const ConfigPage = lazyPage(() => import("./pages/ConfigPage"), "ConfigPage");
const ConfirmPage = lazyPage(() => import("./pages/ConfirmPage"), "ConfirmPage");
const ContentPage = lazyPage(() => import("./pages/ContentPage"), "ContentPage");
const DashboardPage = lazyPage(() => import("./pages/DashboardPage"), "DashboardPage");
const DispatchSectionPage = lazyPage(() => import("./pages/DispatchSectionPage"), "DispatchSectionPage");
const AlertsPage = lazyPage(() => import("./pages/AlertsPage"), "AlertsPage");
const DesignPage = lazyPage(() => import("./pages/DesignPage"), "DesignPage");
const DriverDetailPage = lazyPage(() => import("./pages/DriverDetailPage"), "DriverDetailPage");
const DriversPage = lazyPage(() => import("./pages/DriversPage"), "DriversPage");
const FleetPage = lazyPage(() => import("./pages/FleetPage"), "FleetPage");
const FleetOwnerDetailPage = lazyPage(() => import("./pages/FleetOwnerDetailPage"), "FleetOwnerDetailPage");
const FleetOwnersPage = lazyPage(() => import("./pages/FleetOwnersPage"), "FleetOwnersPage");
const GatesPage = lazyPage(() => import("./pages/GatesPage"), "GatesPage");
const RidersPromotionsPage = lazyPage(() => import("./riders/promotions/RidersPromotionsPage"), "RidersPromotionsPage");
const PromotionsPage = lazyPage(() => import("./pages/PromotionsPage"), "PromotionsPage");
const ReviewsPage = lazyPage(() => import("./pages/ReviewsPage"), "ReviewsPage");
const HandoverPage = lazyPage(() => import("./pages/HandoverPage"), "HandoverPage");
const MessagesPage = lazyPage(() => import("./pages/MessagesPage"), "MessagesPage");
const OnboardingPage = lazyPage(() => import("./pages/OnboardingPage"), "OnboardingPage");
const PaymentsPage = lazyPage(() => import("./pages/PaymentsPage"), "PaymentsPage");
const PaymentPage = lazyPage(() => import("./pages/PaymentPage"), "PaymentPage");
const PayoutsPage = lazyPage(() => import("./pages/PayoutsPage"), "PayoutsPage");
const DriverIncomePage = lazyPage(() => import("./pages/DriverIncomePage"), "DriverIncomePage");
const ApprovalsPage = lazyPage(() => import("./pages/ApprovalsPage"), "ApprovalsPage");
const CleaningClaimsPage = lazyPage(() => import("./pages/CleaningClaimsPage"), "CleaningClaimsPage");
const CreditPairsPage = lazyPage(() => import("./pages/CreditPairsPage"), "CreditPairsPage");
const IdentityReviewsPage = lazyPage(() => import("./pages/IdentityReviewsPage"), "IdentityReviewsPage");
const DeletedAccountsPage = lazyPage(() => import("./pages/DeletedAccountsPage"), "DeletedAccountsPage");
const PricingPage = lazyPage(() => import("./pages/PricingPage"), "PricingPage");
const RecordPage = lazyPage(() => import("./pages/RecordPage"), "RecordPage");
const ReportsPage = lazyPage(() => import("./pages/ReportsPage"), "ReportsPage");
const ReservationDetailPage = lazyPage(() => import("./pages/ReservationDetailPage"), "ReservationDetailPage");
const ReservationsPage = lazyPage(() => import("./pages/ReservationsPage"), "ReservationsPage");
const RiderDetailPage = lazyPage(() => import("./pages/RiderDetailPage"), "RiderDetailPage");
const RidersPage = lazyPage(() => import("./pages/RidersPage"), "RidersPage");
const RiskPage = lazyPage(() => import("./pages/RiskPage"), "RiskPage");
const ErrorsPage = lazyPage(() => import("./pages/ErrorsPage"), "ErrorsPage");
const WaitlistPage = lazyPage(() => import("./pages/WaitlistPage"), "WaitlistPage");
const SafetyPage = lazyPage(() => import("./pages/SafetyPage"), "SafetyPage");
const SupportPage = lazyPage(() => import("./pages/SupportPage"), "SupportPage");
const SystemPage = lazyPage(() => import("./pages/SystemPage"), "SystemPage");
const TeamPage = lazyPage(() => import("./pages/TeamPage"), "TeamPage");
const TripsPage = lazyPage(() => import("./pages/TripsPage"), "TripsPage");
const TripPage = lazyPage(() => import("./pages/TripPage"), "TripPage");
/**
 * Leading session 2026-12-24 10:16 (N2's race, read in the admin): trips/:tripId is one route, and React keeps the page
 * when only the id changes (the alert bell, the support dock or Back move from trip A to trip B). Keyed by the trip id,
 * every trip gets a fresh page: A's typed refund, open dialogs and an answer of A that comes late never touch B.
 */
/**
 * Release session 2026-12-24 10:45 (row L-ADMIN-DETAIL-PAGE-KEPT; the same shape as the trip page above): a page with
 * an id in its path is one route, and React keeps the page when only the id changes (a link, the support dock or Back
 * move from A to B). ById keys the page by that id, so every record gets a fresh page: A's typed wallet credit, note,
 * payout or refund and an answer of A that comes late never touch B.
 */
function ById({ param, children }: { param: string; children: ReactNode }) {
  const params = useParams();
  return <Fragment key={params[param] ?? ""}>{children}</Fragment>;
}

function TripRoute() {
  const { tripId = "" } = useParams();
  return <TripPage key={tripId} />;
}
/** On live a booked ride is a server trip: its page is the trip page, as "Open" on Reservations. */
function ReservationRoute() {
  const { id = "" } = useParams();
  const { search } = useLocation();
  if (useLiveSessionMaybe()) return <Navigate to={`/trips/${encodeURIComponent(id)}${search}`} replace />;
  return <ReservationDetailPage key={id} />;
}
const AdminPage = lazyPage(() => import("./pages/AdminPage"), "AdminPage");
const VehicleDetailPage = lazyPage(() => import("./pages/VehicleDetailPage"), "VehicleDetailPage");
const ZoneDetailPage = lazyPage(() => import("./pages/ZoneDetailPage"), "ZoneDetailPage");
const ZonesPage = lazyPage(() => import("./pages/ZonesPage"), "ZonesPage");
// Live mode (VITE_ADMIN_API=http or an http(s) URL): the demo pages read the Movera server; only sign-in differs.
const LiveLoginPage = lazyPage(() => import("./live/LiveLoginPage"), "LiveLoginPage");
const LiveSetupPasswordPage = lazyPage(() => import("./live/LiveSetupPasswordPage"), "LiveSetupPasswordPage");
function Screen({ id }: { id: string }) {
  const item = menuItem(id);
  const live = useLiveSessionMaybe();
  if (!item || (live && LIVE_HIDDEN_PAGES.has(id))) return <NotFound />;
  if (item.coming) return <ComingPage title={trx(item.label)} order={item.coming} />;
  if (id === "audit") return <AuditPage />;
  if (id === "settings") return <ConfigPage />;
  if (id === "confirm") return <ConfirmPage />;
  if (id === "drivers") return <DriversPage />;
  if (id === "onboarding") return <OnboardingPage />;
  if (id === "dashboard") return <DashboardPage />;
  if (id === "zones") return <ZonesPage />;
  if (id === "payments") return <PaymentsPage />;
  if (id === "payouts") return <PayoutsPage />;
  if (id === "driver-income") return <DriverIncomePage />;
  if (id === "approvals") return <ApprovalsPage />;
  if (id === "cleaning-claims") return <CleaningClaimsPage />;
  if (id === "credit-pairs") return <CreditPairsPage />;
  if (id === "identity-checks") return <IdentityReviewsPage />;
  if (id === "deleted-accounts") return <DeletedAccountsPage />;
  if (id === "pricing") return <PricingPage />;
  if (id === "reservations") return <ReservationsPage />;
  if (id === "reports") return <ReportsPage />;
  if (id === "promotions") return <PromotionsPage />;
  if (id === "rider-promotions") return <RidersPromotionsPage />;
  if (id === "reviews") return <ReviewsPage />;
  if (id === "content") return <ContentPage />;
  if (id === "messages") return <MessagesPage />;
  if (id === "handover") return <HandoverPage />;
  if (id === "gates") return <GatesPage />;
  if (id === "design") return <DesignPage />;
  if (id === "vehicles") return <FleetPage />;
  if (id === "fleets") return <FleetOwnersPage />;
  if (id === "support") return <SupportPage />;
  if (id === "chat") return <ChatPage />;
  if (id === "incidents") return <SafetyPage />;
  if (id === "risk") return <RiskPage />;
  if (id === "waitlist") return <WaitlistPage />;
  if (id === "errors") return <ErrorsPage />;
  if (id === "riders") return <RidersPage />;
  if (id === "trips") return <TripsPage />;
  if (id === "dispatch") return <DispatchSectionPage />;
  if (id === "alerts") return <AlertsPage />;
  if (id === "team") return <TeamPage />;
  if (id === "system") return <SystemPage />;
  return <ComingPage title={trx(item.label)} order="a later work order" />;
}

export function routerBasename(): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return base === "" ? "/" : base;
}

function NotFound() {
  return <NotFoundRecord kind="Page" list="/" back={tr("Back to the dashboard")} />;
}

function NoAccess() {
  return (
    <div className="page-heading">
      <div>
        <h2>{tr("No access")}</h2>
        <p>{tr("Your role cannot open this page. The attempt is refused here, not hidden as an empty screen.")}</p>
      </div>
    </div>
  );
}

function Shell({ page, children, forceNoAccess = false }: { page: MenuItem | undefined; children: ReactNode; forceNoAccess?: boolean }) {
  const { agent } = useSession();
  const live = useLiveSessionMaybe();
  // Default deny: a route with no page entry (and so no permission) never renders its screen.
  // Live mode asks the server's expanded permission list, not the panel's role tables.
  const allowed = (permission: string) => (live ? live.can(permission) : agent ? can(agent.role, permission) : false);
  const denied = forceNoAccess || (page && agent && !opensPage(page, allowed));
  // The zones could not be read: a page that filters by them would read as empty, so it shows the failure instead.
  const zonesFailure = useLiveZonesFailure();
  const withoutZones = live && page && zonesFailure?.empty && pageNeedsZones(page.id) ? zonesFailure : null;
  const shown: MenuItem = page ?? {
    id: "not-found",
    path: "/404",
    label: tr("Page not found"),
    group: "Overview",
    permission: "overview.read",
    icon: "LayoutDashboard",
  };
  return (
    <AppShell page={shown}>
      <AssignPanelProvider>
        <section className="page active" data-page={shown.id}>
          {live && page && !denied && !LIVE_HIDDEN_PAGES.has(page.id) && connectionOf(page.id).state === "not" ? (
            <p className="live-not-connected" role="note" data-testid="not-connected" title={connectionOf(page.id).what ? tr(connectionOf(page.id).what as Parameters<typeof tr>[0]) : undefined}>
              {tr("Not connected yet")}
            </p>
          ) : null}
          {live ? <IncidentAlarm /> : null}
          {live ? <AdminLiveEvents /> : null}
          {live ? <ChunkBoundary><Suspense fallback={null}><ChatDock /></Suspense></ChunkBoundary> : null}
          {denied ? <NoAccess /> : withoutZones ? <><div className="page-heading"><div><h2>{trx(shown.label)}</h2></div></div><p className="live-not-connected" role="note">{tr("Not connected yet")}</p><ErrorLine error={withoutZones.error} onRetry={withoutZones.retry} /></> : page ? <ChunkBoundary key={shown.id}><Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>{children}</Suspense></ChunkBoundary> : <NotFound />}
        </section>
      </AssignPanelProvider>
    </AppShell>
  );
}

function Authed() {
  const { agent } = useSession();
  const live = useLiveSessionMaybe();
  const location = useLocation();
  // v0.18.193 (contract.json#diagnosticTrace.admin_panel): every screen of the panel, as a route template.
  useEffect(() => adminTrace.screen(location.pathname), [location.pathname]);
  if (!agent && live) {
    return (
      <ChunkBoundary>
        <Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}>
          {/^\/setup-password\/?$/.test(location.pathname) ? <LiveSetupPasswordPage /> : <LiveLoginPage />}
        </Suspense>
      </ChunkBoundary>
    );
  }
  if (!agent) return <LoginPage />;
  // Live: an admin without overview.read (the dashboard) opens the first menu page they may read, not "No access".
  if (live && location.pathname === "/" && !live.can("overview.read")) {
    const first = MENU.find((item) => live.can(item.permission));
    if (first && first.path !== "/") return <Navigate to={first.path} replace />;
  }
  // Old addresses go to their page at once, before the shell draws a title (never "Page not found" in between).
  const redirectTo = redirectTarget(location.pathname, location.search, location.hash);
  if (redirectTo) return <Navigate to={redirectTo} replace />;
  const page = pageForPath(location.pathname);
  const scope = new URLSearchParams(location.search).get("scope");
  const scopeDenied = Boolean(agent && scope && !canUseZone(agent, scope));
  return (
    <Shell page={page} forceNoAccess={scopeDenied}>
      {/* v0.18.226 (adminTwoFactor.recovery): after a sign-in with a recovery code, how many are left (once). */}
      {live?.recoveryCodesLeft != null ? (
        <p className="state-line" role="status" data-testid="recovery-codes-left">
          {tr("You signed in with a recovery code. Recovery codes left: {0}.", [String(live.recoveryCodesLeft)])}{" "}
          <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" onClick={live.clearRecoveryCodesLeft}>{tr("OK")}</button>
        </p>
      ) : null}
      <Routes>
        <Route index element={<Screen id="dashboard" />} />
        <Route path="reports" element={<Screen id="reports" />} />
        <Route path="handover" element={<Screen id="handover" />} />
        <Route path="trips" element={<Screen id="trips" />} />
        <Route path="trips/:tripId" element={<TripRoute />} />
        <Route path="reservations" element={<Screen id="reservations" />} />
        <Route path="reservations/:id" element={<ReservationRoute />} />
        {/* Dispatch: one section with four tabs; the old Live map and Radar · Exclusive · Reservations pages open their tab. */}
        <Route path="dispatch/map" element={<Screen id="dispatch" />} />
        <Route path="dispatch/radar" element={<Screen id="dispatch" />} />
        <Route path="dispatch/bookings" element={<Screen id="dispatch" />} />
        <Route path="dispatch/rules" element={<Screen id="dispatch" />} />
        <Route path="alerts" element={<Screen id="alerts" />} />
        <Route path="drivers" element={<Screen id="drivers" />} />
        <Route path="drivers/:driverId" element={<ById param="driverId"><DriverDetailPage /></ById>} />
        <Route path="onboarding" element={<Screen id="onboarding" />} />
        <Route path="riders" element={<Screen id="riders" />} />
        <Route path="riders/promotions" element={<Screen id="rider-promotions" />} />
        <Route path="riders/:riderId" element={<ById param="riderId"><RiderDetailPage /></ById>} />
        <Route path="fleets" element={<Screen id="fleets" />} />
        <Route path="fleets/:ownerId" element={<ById param="ownerId"><FleetOwnerDetailPage /></ById>} />
        <Route path="vehicles" element={<Screen id="vehicles" />} />
        <Route path="vehicles/:id" element={<ById param="id"><VehicleDetailPage /></ById>} />
        <Route path="payments" element={<Screen id="payments" />} />
        <Route path="payments/:id" element={<ById param="id"><PaymentPage /></ById>} />
        <Route path="payouts" element={<Screen id="payouts" />} />
        <Route path="driver-income" element={<Screen id="driver-income" />} />
        <Route path="approvals" element={<Screen id="approvals" />} />
        <Route path="cleaning-claims" element={<Screen id="cleaning-claims" />} />
        <Route path="credit-pairs" element={<Screen id="credit-pairs" />} />
        <Route path="identity-checks" element={<Screen id="identity-checks" />} />
        <Route path="deleted-accounts" element={<Screen id="deleted-accounts" />} />
        <Route path="payouts/:id" element={<ById param="id"><RecordPage kind="payouts" label={tr("Payout")} list="/payouts" back={tr("Back to payouts")} /></ById>} />
        <Route path="zones" element={<Screen id="zones" />} />
        <Route path="zones/:zoneId" element={<ById param="zoneId"><ZoneDetailPage /></ById>} />
        <Route path="pricing" element={<Screen id="pricing" />} />
        <Route path="support" element={<Screen id="support" />} />
        <Route path="tickets/:id" element={<ById param="id"><SupportPage /></ById>} />
        <Route path="chat" element={<Screen id="chat" />} />
        <Route path="incidents" element={<Screen id="incidents" />} />
        <Route path="incidents/:id" element={<ById param="id"><RecordPage kind="incidents" label={tr("Incident")} list="/incidents" back={tr("Back to incidents")} /></ById>} />
        <Route path="risk" element={<Screen id="risk" />} />
        <Route path="waitlist" element={<Screen id="waitlist" />} />
        <Route path="errors" element={<Screen id="errors" />} />
        <Route path="messages" element={<Screen id="messages" />} />
        <Route path="content" element={<Screen id="content" />} />
        <Route path="promotions" element={<Screen id="promotions" />} />
        <Route path="reviews" element={<Screen id="reviews" />} />
        <Route path="team" element={<Screen id="team" />} />
        <Route path="team/:adminId" element={<ById param="adminId"><AdminPage /></ById>} />
        <Route path="audit" element={<Screen id="audit" />} />
        <Route path="settings" element={<Screen id="settings" />} />
        <Route path="confirm" element={<Screen id="confirm" />} />
        <Route path="system" element={<Screen id="system" />} />
        <Route path="gates" element={<Screen id="gates" />} />
        <Route path="design" element={<Screen id="design" />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}

export function App() {
  const api = useAdminApi();
  const body = (
    <I18nProvider>
      <Authed />
    </I18nProvider>
  );
  return (
    <BrowserRouter basename={routerBasename()}>
      <TestServerBanner />
      {api.kind === "http" ? <LiveSessionProvider><ChunkBoundary><Suspense fallback={<p className="state-line">{tr("Loading.")}</p>}><LiveAdminApiProvider><HeldMoneyBox />{body}</LiveAdminApiProvider></Suspense></ChunkBoundary></LiveSessionProvider> : <SessionProvider>{body}</SessionProvider>}
    </BrowserRouter>
  );
}
