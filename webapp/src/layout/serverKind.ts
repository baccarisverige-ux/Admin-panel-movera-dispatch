import { tr } from "../i18n/core.ts";

/**
 * Owner 2026-12-12 (supervisor order): which Movera server this build talks to, shown on every page. The Pages workflow
 * builds /live/ with VITE_SERVER_KIND=test (the TEST server) and /prod/ with VITE_SERVER_KIND=production (the real one).
 * A build without it (local, demo, e2e) is "none": no banner, the footer as before.
 */
export type ServerKind = "test" | "production" | "none";

export function serverKindOf(raw: string | undefined): ServerKind {
  return raw === "test" || raw === "production" ? raw : "none";
}

/** The API host shown in the footer: the hostname of VITE_ADMIN_API; "" for the same-origin form ("http") or none. */
export function apiHostOf(api: string | undefined): string {
  if (!api || !/^https?:\/\//.test(api)) return "";
  try {
    return new URL(api).host;
  } catch {
    return "";
  }
}

/** The footer of a live build: "Test data" on the test server, "Live data" otherwise, then the API host and the commit. */
export function liveFooterText(kind: ServerKind, host: string, build: string): string {
  const where = host ? `${host} · ${build}` : build;
  return kind === "test" ? tr("Test data · {0}", [where]) : tr("Live data · {0}", [where]);
}
