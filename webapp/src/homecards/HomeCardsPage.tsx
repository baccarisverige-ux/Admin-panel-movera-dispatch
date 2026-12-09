import { useCallback, useEffect, useMemo, useState } from "react";
import { canEdit, isLockedOn, moveRow, rows, storyInfo, type CardDraft, type HomeCard, type HomeCardsView, type Lang } from "./model.ts";
import type { HomeCardsApi } from "./api.ts";
import { LABELS } from "./labels.ts";
import { HomeCardEditor } from "./HomeCardEditor.tsx";
import { HomeCardPhonePreview } from "./HomeCardPhonePreview.tsx";

/**
 * Riders › Promotions › Home cards (contract 0.18.211; Rules plan/HOMECARDS-JOB1-STEPS-S3.md A-3, J, K-A).
 * Everything is per country (the top country selector passes `country`). NOT mounted yet: the nav / App lines wait
 * for #435; until the server PR merges it runs on the fixture api.
 */
export function HomeCardsPage({ api, country, countryName, lang = "en", permissions }: { api: HomeCardsApi; country: string; countryName: string; lang?: Lang; permissions: readonly string[] }) {
  const t = LABELS[lang];
  const [view, setView] = useState<HomeCardsView | null>(null);
  const [editing, setEditing] = useState<HomeCard | "new" | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editable = canEdit(permissions);

  const load = useCallback(async () => setView(await api.list(country)), [api, country]);
  useEffect(() => { void load(); }, [load]);
  const list = useMemo(() => (view ? rows(view) : []), [view]);
  if (!view) return null;

  const run = async (p: Promise<unknown>) => {
    try { setError(null); await p; } catch (e) { setError((e as { reason?: string }).reason ?? "error"); }
    await load();
  };
  const toggle = (key: string, on: boolean) => {
    const [type, id] = key.split(/:(.*)/) as [string, string];
    const card = view.cards.find((c) => c.id === id);
    if (type === "card" && card) void run(api.update(id, { ...card, on } as CardDraft));
    else void run(api.update(id, { on } as CardDraft));
  };
  const drop = (to: number) => {
    if (dragFrom === null) return;
    const ids = moveRow(list.map((r) => r.id), dragFrom, to);
    setDragFrom(null);
    void run(api.order(country, ids));
  };
  const save = async (d: CardDraft, picture: Blob | null) => {
    const res = (editing === "new" ? await api.create(country, d) : await api.update((editing as HomeCard).id, d)) as { id?: string };
    const id = editing === "new" ? res?.id : (editing as HomeCard).id;
    if (picture && id) await api.upload(id, picture);
    setEditing(null);
    await load();
  };
  const info = storyInfo(view);
  const onCards = list.filter((r) => r.on).map((r) => view.cards.find((c) => c.id === r.id) ?? { kind: "default" as const, colour: "#30506E", title: { sv: "", en: "", fr: "" }, button: { sv: "", en: "", fr: "" } });
  const bannerTitle = (id: string) => view.banners?.find((b) => b.id === id)?.title ?? id;

  const rowView = (r: (typeof list)[number], index: number) => {
    const card = view.cards.find((c) => c.id === r.id);
    const locked = isLockedOn(view, r.key);
    const name = r.type === "banner" ? bannerTitle(r.id) : card?.kind === "plan_ahead" ? t.planAhead : card?.title?.[lang] ?? r.id;
    return (
      <li key={r.key} draggable={editable} onDragStart={() => setDragFrom(index)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(index)}
        data-testid={`row-${r.key}`} style={{ display: "flex", alignItems: "center", gap: 16, padding: 12, border: "1px solid #E3E6EB", borderRadius: 12, background: "#F8F9FB", marginBottom: 10 }}>
        <span aria-hidden style={{ cursor: editable ? "grab" : "default", color: "#9AA1AB" }}>⋮⋮</span>
        <span style={{ width: 64, height: 42, borderRadius: 8, background: card?.imageUrl ? `center / cover url(${card.imageUrl})` : card?.colour ?? "#D8E0EE" }} />
        <span style={{ flex: 1 }}>
          <strong style={{ display: "block" }}>{name}</strong>
          <small style={{ color: "#5B6470" }}>{r.type === "banner" ? t.fromContent : t.defaultCard}</small>
        </span>
        {locked && <small style={{ color: "#2563EB" }}>{t.lastCard}</small>}
        {editable && r.type === "card" && <button data-command="admin.ui.configEdit" type="button" onClick={() => setEditing(card ?? null)}>{t.edit}</button>}
        <label><span style={{ position: "absolute", left: -9999 }}>{t.on} {name}</span>
          <input type="checkbox" role="switch" checked={r.on} disabled={!editable || locked} title={locked ? t.lastCard : undefined} onChange={(e) => toggle(r.key, e.target.checked)} />
        </label>
      </li>
    );
  };

  return (
    <div style={{ maxWidth: 760, padding: 24, background: "#fff", borderRadius: 16 }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div><h1 style={{ margin: 0 }}>{t.title}</h1><div style={{ color: "#5B6470" }}>{t.crumb} · {countryName}</div></div>
        {editable && <button data-command="admin.ui.configEdit" type="button" onClick={() => setEditing("new")} style={{ background: "#111", color: "#fff", borderRadius: 10, padding: "8px 16px" }}>{t.newCard}</button>}
      </header>
      {!editable && <p role="status">{t.readOnly}</p>}
      <label style={{ display: "block", margin: "12px 0" }}>
        <input type="checkbox" role="switch" checked={view.serve} disabled={!editable} onChange={(e) => void run(api.setServe(country, e.target.checked))} /> {t.serve}
      </label>
      {error && <p role="alert" style={{ color: "#B42318" }}>{(t as Record<string, string>)[error] ?? error}</p>}
      {editing && <HomeCardEditor key={editing === "new" ? "new" : editing.id} card={editing === "new" ? undefined : editing} t={t} lang={lang} onCancel={() => setEditing(null)} onSave={save} />}
      <h2 style={{ fontSize: 16 }}>{t.defaults}{view.banners?.length ? ` + ${t.banners}` : ""}</h2>
      <ol style={{ listStyle: "none", padding: 0 }}>{list.map(rowView)}</ol>
      <p data-testid="story-info" style={{ padding: 12, borderRadius: 10, background: "#EEF4FF", color: "#1D4ED8", border: "1px solid #BFD3FE" }}>
        {info.story ? t.story.replaceAll("{n}", String(info.n)).replace("{s}", String(info.seconds)) : t.likeToday}
      </p>
      <HomeCardPhonePreview cards={onCards} lang={lang} bars={info.story} label={t.riderSees} />
    </div>
  );
}
