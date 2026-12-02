/**
 * Contract v0.18.196 (contract.json#sentry.neverSent, fixtures/sentry_scrub.json; owner 2026-12-02): Sentry never receives a
 * name, phone, e-mail, address or coordinates. Same rules as the apps' Dart scrubber: e-mails -> [email], coordinates ->
 * [geo], the value after a name key -> [name], 8-15 digit phone numbers -> [phone]; user becomes { id } only; request
 * cookies, headers, body and query are dropped.
 */
export const NAME_KEYS: readonly string[] = ["name", "firstName", "first_name", "lastName", "last_name", "fullName", "full_name", "displayName"];
const NAME_KEY_SET = new Set(NAME_KEYS.map((k) => k.toLowerCase()));
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const GEO = /-?\d{1,3}\.\d{4,}\s?,\s?-?\d{1,3}\.\d{4,}/g;
const NAMED = /\b(name|firstName|first_name|lastName|last_name|fullName|full_name|displayName)(\s*[:=]\s*)("?)([^,;&\n"]+)\3/gi;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;

export function scrubText(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(GEO, "[geo]")
    .replace(NAMED, (_m, key: string, sep: string, q: string) => `${key}${sep}${q}[name]${q}`)
    .replace(PHONE, (m) => {
      const digits = m.replace(/\D/g, "").length;
      return digits >= 8 && digits <= 15 ? "[phone]" : m;
    });
}

function deep(value: unknown, key: string | null, depth: number): unknown {
  if (typeof value === "string") return key !== null && NAME_KEY_SET.has(key.toLowerCase()) ? "[name]" : scrubText(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => deep(v, null, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = deep(v, k, depth + 1);
  return out;
}

type Crumb = { message?: string; data?: Record<string, unknown>; [k: string]: unknown };
export type ScrubbableEvent = {
  message?: string;
  user?: { id?: string | number; [k: string]: unknown } | null;
  exception?: { values?: { type?: string; value?: string; [k: string]: unknown }[] };
  breadcrumbs?: Crumb[];
  extra?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  request?: { url?: string; cookies?: unknown; headers?: unknown; data?: unknown; query_string?: unknown; [k: string]: unknown };
  [k: string]: unknown;
};

/** The beforeSend hook: returns a scrubbed copy (never null: the event itself is kept, only personal data goes). */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  const out: ScrubbableEvent = { ...event };
  if (typeof out.message === "string") out.message = scrubText(out.message);
  if (out.user) out.user = out.user.id !== undefined ? { id: out.user.id } : {};
  if (out.exception?.values) out.exception = { ...out.exception, values: out.exception.values.map((v) => ({ ...v, ...(typeof v.value === "string" ? { value: scrubText(v.value) } : {}) })) };
  if (out.breadcrumbs) out.breadcrumbs = out.breadcrumbs.map((c) => ({ ...c, ...(typeof c.message === "string" ? { message: scrubText(c.message) } : {}), ...(c.data ? { data: deep(c.data, null, 0) as Record<string, unknown> } : {}) }));
  if (out.extra) out.extra = deep(out.extra, null, 0) as Record<string, unknown>;
  if (out.tags) out.tags = deep(out.tags, null, 0) as Record<string, unknown>;
  if (out.request) {
    const rest = { ...out.request };
    for (const k of ["cookies", "headers", "data", "query_string"]) delete rest[k];
    out.request = { ...rest, ...(typeof rest.url === "string" ? { url: scrubText(rest.url) } : {}) };
  }
  return out as T;
}
