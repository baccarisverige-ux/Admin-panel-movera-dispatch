import type { CardDraft, HomeCardsView } from "./model.ts";

/**
 * Home cards admin calls (contract 0.18.211; server PR #378 src/homecards/routes.ts). `send` is the admin's
 * request function (base URL, auth, idempotency key); every call names its country or the card's id.
 */
export type Send = (path: string, init?: RequestInit) => Promise<unknown>;
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const q = (country: string) => `?country=${encodeURIComponent(country)}`;
const body = (d: CardDraft) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== "hasImage"));

export function buildApi(send: Send) {
  const view = async (p: Promise<unknown>) => (await p) as HomeCardsView;
  return {
    list: (country: string) => view(send(`/admin/home-cards${q(country)}`)),
    create: (country: string, d: CardDraft) => send(`/admin/home-cards${q(country)}`, json("POST", body(d))),
    update: (id: string, d: CardDraft) => send(`/admin/home-cards/${encodeURIComponent(id)}`, json("PUT", body(d))),
    remove: (id: string) => send(`/admin/home-cards/${encodeURIComponent(id)}`, { method: "DELETE" }),
    order: (country: string, cards: string[]) => view(send(`/admin/home-cards/order${q(country)}`, json("PUT", { cards }))),
    setServe: (country: string, serve: boolean) => view(send(`/admin/home-cards/settings${q(country)}`, json("PUT", { serve }))),
    upload: (id: string, picture: Blob) => {
      const form = new FormData();
      form.append("image", picture, "card.webp");
      return send(`/admin/home-cards/${encodeURIComponent(id)}/image`, { method: "POST", body: form });
    },
  };
}
export type HomeCardsApi = ReturnType<typeof buildApi>;

/** In-memory api over the fixture (page not mounted yet; used by previews and screenshots). */
export function fixtureApi(start: HomeCardsView): HomeCardsApi {
  let v: HomeCardsView = structuredClone(start);
  const send: Send = async (path, init) => {
    const method = init?.method ?? "GET";
    const b = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    if (path.startsWith("/admin/home-cards/order") && b) {
      const ids: string[] = b.cards;
      v.cards.forEach((c) => { c.order = ids.indexOf(c.id); });
      (v.banners ?? []).forEach((x) => { const i = ids.indexOf(x.id); if (i >= 0) x.order = i; });
    } else if (path.startsWith("/admin/home-cards/settings") && b) v.serve = b.serve;
    else if (method === "POST" && b) v.cards.push({ ...b, id: `hc_new${v.cards.length}`, country: v.country, kind: "default", order: v.cards.length + (v.banners?.length ?? 0), ink: "#FFFFFF", imageVersion: 0, updatedAt: new Date().toISOString() });
    else if (method === "PUT" && b) { const id = decodeURIComponent(path.split("/")[3] ?? ""); v.cards = v.cards.map((c) => (c.id === id ? { ...c, ...b } : c)); const bn = v.banners?.find((x) => x.id === id); if (bn) bn.on = b.on; }
    v = structuredClone(v);
    return v;
  };
  return buildApi(send);
}
