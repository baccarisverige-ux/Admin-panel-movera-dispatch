import { useEffect, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import { tr } from "../i18n/core.ts";
import { setReachReporter } from "../api/httpClient.ts";
import { createServerReach, probeHealth, type ServerReach } from "./serverReach.ts";

/** The admin API's origin: VITE_ADMIN_API, or this page's origin for the same-origin form ("http"). */
function apiBase(raw = import.meta.env.VITE_ADMIN_API): string {
  if (raw && raw !== "http") return raw.replace(/\/$/, "");
  return typeof location !== "undefined" ? location.origin : "";
}

/** One monitor for the whole page (the shell and the sign-in page share it); started by the first banner shown. */
let shared: ServerReach | null = null;
let users = 0;
function reach(): ServerReach {
  if (!shared) shared = createServerReach(() => probeHealth(apiBase()));
  return shared;
}

/**
 * Owner 2026-12-29 ("Only maybe the admin panel." then "Okay, do it."): a red banner while the server does not answer;
 * it goes away by itself when the server answers again (layout/serverReach.ts says when). Live admin only: the demo has
 * no server. It never covers a button: it sits in the page under the top bar and stays there while scrolling.
 */
export function ServerDownBanner({ live, sticky = true }: { live: boolean; sticky?: boolean }) {
  const monitor = reach();
  useEffect(() => {
    if (!live) return;
    users += 1;
    if (users === 1) {
      setReachReporter((outcome) => monitor.report(outcome));
      monitor.start();
    }
    return () => {
      users -= 1;
      if (users === 0) {
        monitor.stop();
        setReachReporter(null);
      }
    };
  }, [live, monitor]);
  const down = useSyncExternalStore(monitor.subscribe, monitor.down, () => false);
  if (!live || !down) return null;
  return (
    <div
      role="alert"
      data-testid="server-down-banner"
      style={{ ...(sticky ? { position: "sticky", top: "var(--topbar-h, 76px)", zIndex: 19 } : {}), display: "flex", alignItems: "center", gap: 10, margin: "14px 26px 0", padding: "10px 14px", borderRadius: 14, background: "#c62f2f", color: "#fff", fontSize: 14, fontWeight: 700, boxShadow: "0 8px 22px rgba(198, 47, 47, .28)" }}
    >
      <WifiOff size={18} aria-hidden="true" style={{ flex: "none" }} />
      <span>{tr("The server is not answering. Changes may not be saved until it answers again.")}</span>
    </div>
  );
}
