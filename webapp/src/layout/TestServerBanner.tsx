import { tr } from "../i18n/core.ts";
import { apiHostOf, serverKindOf } from "./serverKind.ts";

/**
 * Owner 2026-12-12: the /live/ build (VITE_SERVER_KIND=test) talks to the TEST server; a fixed red "TEST SERVER" mark on
 * every page (sign-in included) so nobody takes it for the real admin at /prod/. Inline styles: nothing is added to the
 * first-load CSS. pointer-events none: it never covers a button.
 */
export function TestServerBanner({ kind = serverKindOf(import.meta.env.VITE_SERVER_KIND), api = import.meta.env.VITE_ADMIN_API }: { kind?: string; api?: string | undefined }) {
  if (serverKindOf(kind) !== "test") return null;
  const host = apiHostOf(api);
  return (
    <div role="status" data-testid="test-server-banner" style={{ position: "fixed", top: 6, left: "50%", transform: "translateX(-50%)", zIndex: 1000, pointerEvents: "none", background: "#c62828", color: "#fff", fontWeight: 700, fontSize: 13, letterSpacing: ".06em", padding: "4px 14px", borderRadius: 999, boxShadow: "0 2px 8px rgba(0,0,0,.25)", whiteSpace: "nowrap" }}>
      {tr("TEST SERVER")}{host ? <span style={{ fontWeight: 400, letterSpacing: 0 }}> · {host}</span> : null}
    </div>
  );
}
