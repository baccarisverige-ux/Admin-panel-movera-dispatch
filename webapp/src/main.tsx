import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdminProviders } from "./api/AdminApiContext";
import { App } from "./App";
import { restoreDeepLink } from "./ui/deepLink";
import { AdminErrorBoundary } from "./errors/AdminErrorBoundary";
import { adminTrace, installAdminTrace } from "./errors/adminTrace";
import { parseSwitchAnswer, recheckAdminSentry, reportAdminNetError, startAdminSentry, SENTRY_SWITCH_PATH } from "./errors/sentry";
import { liveBaseUrl } from "./live/format";
// C12 (audit A16 S4): Inter and Poppins from the app itself, no Google Fonts call (same files, weights, ranges).
import "./styles/fonts/fonts.css";
import "./styles/tokens.css";
import "./styles/dashboard.css";
import "./styles/fleet.css";
import "./styles/pricing.css";
import "./styles/zones.css";
import "./styles/bonus.css";
import "./styles/riders.css";
import "./styles/dispatch.css";
import "./styles/handle.css";
import "./styles/alerts.css";
import "./styles/reports.css";
import "./styles/ops.css";
import "./styles/fleetops.css";
import "./styles/finance.css";
import "./styles/support.css";
import "./styles/growth.css";
import "./styles/platform.css";
import "./styles/live.css";
import "./styles/settingInfo.css";

// G5: a deep link that came through GitHub Pages' 404 page (?p=/trips/T123) opens that page, not the Dashboard.
restoreDeepLink(window.location, import.meta.env.BASE_URL, (url) => window.history.replaceState(null, "", url));

// v0.18.193 (contract.json#diagnosticTrace.admin_panel): the panel's own bug log (window errors, rejections, buttons).
installAdminTrace();

// v0.18.196 (contract.json#sentry): the panel's own Sentry, next to the bug log, only with VITE_SENTRY_DSN set (CI secret
// SENTRY_DSN) and the server switch for the admin panel on; @sentry/react loads on demand (own chunk). Never blocks the start.
const sentryDeps = {
  dsn: import.meta.env.VITE_SENTRY_DSN,
  release: `movera-admin@${import.meta.env.VITE_BUILD_SHA ?? "dev"}`,
  // production only for the production build (pages.yml VITE_SENTRY_ENV); every other build is test.
  environment: import.meta.env.VITE_SENTRY_ENV === "production" ? "production" : "test",
  readSwitch: async () => {
    const res = await fetch(`${liveBaseUrl(import.meta.env.VITE_ADMIN_API).replace(/\/$/, "")}/api/v1${SENTRY_SWITCH_PATH}`);
    if (!res.ok) return null;
    // v0.18.201 (contract.json#sentryTest.switch): { on, netErrors?, testId? }.
    return parseSwitchAnswer(await res.json());
  },
  load: () => import("@sentry/react"),
};
// v0.18.201 (contract.json#sentryTest.netErrors): failed admin API calls, only while the switch says netErrors.
adminTrace.netErrorHook = reportAdminNetError;
void startAdminSentry(sentryDeps);
// Off must be quick: the switch is read again whenever the tab becomes visible.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void recheckAdminSentry(sentryDeps);
});
// And every minute while the tab is visible.
window.setInterval(() => {
  if (document.visibilityState === "visible") void recheckAdminSentry(sentryDeps);
}, 60_000);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AdminProviders>
      <AdminErrorBoundary>
        <App />
      </AdminErrorBoundary>
    </AdminProviders>
  </StrictMode>,
);
