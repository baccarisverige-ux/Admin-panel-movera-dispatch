import { scrubExceptionValue, scrubText, scrubValue } from "./sentryRules.ts";

/**
 * TEST-ONLY since round 5 (Fable design change): the panel sends through the allowlist (sentryAllow.ts); nothing in the
 * app imports this file any more. It is kept for the scrub tests (Rule 21: not deleted).
 *
 * Contract v0.18.196 (contract.json#sentry.neverSent, .scrub, fixtures/sentry_scrub.json; owner 2026-12-02): the admin
 * panel's beforeSend / beforeSendTransaction / beforeBreadcrumb. The rules (sentryRules.ts) are the same in the server and
 * both apps: risky keys -> [redacted], e-mails, URL queries (search text), coordinates, addresses and phones. The user
 * becomes { id } only; the request keeps only its URL without the query (headers, cookies, body, query string dropped).
 */
export { scrubText };

type Crumb = { category?: string; message?: string; data?: Record<string, unknown>; [k: string]: unknown };

/** ui.* crumbs: every [attr="..."] value goes (aria-label, title, alt, name can hold a rider or driver name). */
const ATTR = /\[([\w-]+)="[^"]*"\]/g;
export const stripAttrValues = (s: string) => s.replace(ATTR, (_m, k: string) => `[${k}]`);
export type ScrubbableEvent = {
  message?: string;
  transaction?: string;
  user?: { id?: string | number; [k: string]: unknown } | null;
  exception?: { values?: { type?: string; value?: string; [k: string]: unknown }[] };
  breadcrumbs?: Crumb[];
  extra?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  contexts?: Record<string, unknown>;
  spans?: { description?: string; data?: Record<string, unknown>; [k: string]: unknown }[];
  request?: { url?: string; [k: string]: unknown };
  [k: string]: unknown;
};

/** The browser / OS / device / app name and version stay (UA family, not a person); everything else is scrubbed. */
const KEEP_CONTEXT = new Set(["browser", "os", "device", "app", "runtime", "culture"]);
function scrubContexts(contexts: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(contexts)) {
    if (KEEP_CONTEXT.has(k) && v && typeof v === "object" && !Array.isArray(v)) {
      const { name, version, ...rest } = v as Record<string, unknown>;
      out[k] = { ...(scrubValue(rest, null, 1) as Record<string, unknown>), ...(typeof name === "string" ? { name } : {}), ...(typeof version === "string" ? { version } : {}) };
    } else out[k] = scrubValue(v, k, 1);
  }
  return out;
}

export function scrubCrumb<T extends Crumb>(c: T): T {
  const msg = typeof c.message === "string" ? (c.category?.startsWith("ui.") ? stripAttrValues(c.message) : c.message) : undefined;
  return { ...c, ...(msg !== undefined ? { message: scrubText(msg) } : {}), ...(c.data ? { data: scrubValue(c.data) as Record<string, unknown> } : {}) };
}

/** Returns a scrubbed copy (the event itself is kept, only personal data goes). */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const out: ScrubbableEvent = { ...event };
  if (typeof out.message === "string") out.message = scrubText(out.message);
  if (typeof out.transaction === "string") out.transaction = scrubText(out.transaction);
  if (out.user) out.user = out.user.id !== undefined ? { id: out.user.id } : {};
  if (out.exception?.values) out.exception = { ...out.exception, values: out.exception.values.map((v) => ({ ...v, ...(typeof v.value === "string" ? { value: scrubExceptionValue(v.type, v.value) } : {}) })) };
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map(scrubCrumb);
  if (out.extra) out.extra = scrubValue(out.extra) as Record<string, unknown>;
  if (out.tags) out.tags = scrubValue(out.tags) as Record<string, unknown>;
  if (out.contexts) out.contexts = scrubContexts(out.contexts);
  if (out.spans) out.spans = out.spans.map((s) => ({ ...s, ...(typeof s.description === "string" ? { description: scrubText(s.description) } : {}), ...(s.data ? { data: scrubValue(s.data) as Record<string, unknown> } : {}) }));
  if (out.request) out.request = typeof out.request.url === "string" ? { url: scrubText(out.request.url) } : {};
  return out as T;
}
