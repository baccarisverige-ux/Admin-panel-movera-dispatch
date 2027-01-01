import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { tr } from "../../i18n";
import { can } from "../../auth/permissions";
import { useSession } from "../../auth/SessionContext";
import { useLiveSessionMaybe } from "../../live/LiveSessionContext";
import { readPublished, standardKey } from "../../live/configDocs";
import { useMarketScope } from "../../markets/useMarketScope";
import { useRecords } from "../../api/hooks";
import type { BadgeHttp } from "../../api/categoryBadge";
import { cardSrc, type PromotionCard, type PromotionsHttp } from "../../api/promotions";
import { promotionsDemo } from "../../api/promotionsDemo";
import { promotionsEnabledIn } from "../promotionForm/countrySetting";
import { FIXTURE_RIDE_TYPES } from "../promotionForm/fixtures";
import { promoRoleOf, promoCan } from "../promotionForm/roles";
import { badgeTabAccess } from "./badgeLook";
import { isHidden } from "../../dispatch/hiddenSettings";
import { BadgesLookTab } from "./BadgesLookTab";
import { CardsLibraryTab } from "./CardsLibraryTab";
import { PromotionsTab, type NewPromotionState } from "./PromotionsTab";
import { promoRoleOfPermissions } from "./promotionWire";
import fixture from "./categoryBadge.fixture.json";
import { GroupsTab } from "../groups/GroupsTab";
import { DEMO_ZONES, riderGroupsDemo, type GroupsHttp } from "../groups/api/riderGroupsDemo.ts";
import "../../styles/badgesLook.css";

/** Demo build (no live server): the C-1 fixture in memory, so the tab can be seen and tried. */
function demoHttp(): BadgeHttp {
  const book = structuredClone(fixture.adminCategories) as { categories: Array<{ id: string; badge?: unknown }> };
  const settings: Record<string, unknown> = {};
  return {
    json: async <T,>(path: string) => (path === "/admin/categories" ? book : { value: settings[path] ?? false }) as T,
    put: async <T,>(path: string, body: unknown) => {
      const m = /^\/admin\/categories\/([^/]+)\/badge$/.exec(path);
      if (m) { const c = book.categories.find((x) => x.id === decodeURIComponent(m[1]!)); if (c) c.badge = body; return c as T; }
      settings[path] = (body as { value: unknown }).value;
      return body as T;
    },
  };
}

type TabId = "promotions" | "cards" | "groups" | "badges";
/** The tab order (owner): Promotions, Cards, Groups, Badges & look. */
const TABS: readonly TabId[] = ["promotions", "cards", "groups", "badges"];

/**
 * Riders › Promotions (job 1 A-3, owner decision: tabs Groups / Promotions / Badges & look / Results). Tabs here:
 * Promotions (b4: list, form, actions, results per promotion), Cards (owner addition: the Home card library), Groups
 * (v0.18.210 rider groups) and Badges & look (job 1). The page opens on Badges & look as before; ?tab=promotions,
 * ?tab=cards or ?tab=groups opens the others. Badges: hidden without settings.read, edits need settings.publish.
 * Promotions, Cards and Groups: riders.read to see, riders.promotions to edit, riders.promotions.start for Start /
 * Pause / End / budget.
 */
export function RidersPromotionsPage() {
  const { agent } = useSession();
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const [params, setParams] = useSearchParams();
  // "New promotion" and "Add promotion" on Riders open the form here with the ticked riders, once: the address is
  // cleaned at once, so a page read again shows the list.
  const location = useLocation();
  const navigate = useNavigate();
  const [newFor, setNewFor] = useState(() => (location.state as NewPromotionState | null)?.newPromotionFor ?? null);
  useEffect(() => {
    if ((location.state as NewPromotionState | null)?.newPromotionFor) navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [location, navigate]);
  const asked = params.get("tab");
  const wanted: TabId = TABS.includes(asked as TabId) ? (asked as TabId) : "badges";
  // Badges & look is not shown on live (dispatch/hiddenSettings.ts): the page opens on Promotions there.
  const noBadges = isHidden("badges-look");
  const tab: TabId = noBadges && wanted === "badges" ? "promotions" : wanted;
  const http = useMemo<BadgeHttp>(() => (live ? live.client : demoHttp()), [live]);
  const access = agent ? badgeTabAccess(agent.role) : { visible: false, canEdit: false };
  const canEdit = live ? live.can("settings.publish") : access.canEdit;
  const visible = live ? live.can("settings.read") || canEdit : access.visible;

  const groupsHttp = useMemo<GroupsHttp>(() => (live ? live.client : riderGroupsDemo()), [live]);
  const groupsCan = useMemo(() => (live ? live.can : (permission: string) => Boolean(agent && can(agent.role, permission))), [live, agent]);
  const groupsVisible = groupsCan("riders.read") || groupsCan("riders.promotions");

  const promoHttp = useMemo<PromotionsHttp>(() => {
    if (!live) return promotionsDemo().http;
    const client = live.client;
    return { json: (path) => client.json(path), put: (path, body) => client.put(path, body), post: (path, body) => client.post(path, body), upload: (path, form) => client.json(path, { method: "POST", body: form }) };
  }, [live]);
  const role = live ? promoRoleOfPermissions(live.can) : promoRoleOf(agent?.role);
  const promoVisible = live ? live.can("riders.read") || role !== "none" : Boolean(agent && (can(agent.role, "riders.read") || role !== "none"));
  const origin = live?.client.baseUrl ?? "";
  const srcOf = useMemo(() => (card: PromotionCard) => cardSrc(card, origin), [origin]);

  // The country switch promotions.enabled of the country chosen at the top (default OFF). null = not read (yet).
  const [countryOn, setCountryOn] = useState<boolean | null>(null);
  const country = market.id;
  useEffect(() => {
    let alive = true;
    setCountryOn(null);
    if (!live) setCountryOn(promotionsDemo().rulesOf(country).promotions.enabled);
    else readPublished(live.client, "country_rules", standardKey(country)).then((draft) => alive && setCountryOn(promotionsEnabledIn(draft?.document))).catch(() => undefined);
    return () => { alive = false; };
  }, [live, country, tab]);

  // The ride types of the form: the server's categories (live), the sample ones (demo).
  const [rideTypes, setRideTypes] = useState<readonly { id: string; name: string }[]>(live ? [] : FIXTURE_RIDE_TYPES);
  useEffect(() => {
    if (!live || tab !== "promotions") return;
    let alive = true;
    live.client.json<{ categories: Array<{ id: string; label: string; archivedAt?: string }> }>("/admin/categories")
      .then((book) => alive && setRideTypes(book.categories.filter((c) => !c.archivedAt).map((c) => ({ id: c.id, name: c.label }))))
      .catch(() => undefined);
    return () => { alive = false; };
  }, [live, tab]);
  const ridersQuery = useRecords("riders", null, { enabled: tab === "promotions" && promoVisible });
  const riders = useMemo(() => (ridersQuery.data ?? []).map((r) => ({ id: r.id, name: r.name || r.id })), [ridersQuery.data]);

  const open = (id: TabId) => { setNewFor(null); setParams((now) => { const next = new URLSearchParams(now); next.set("tab", id); return next; }); };
  const noAccess = <p role="alert">{tr("You do not have access to this page.")}</p>;
  return (
    <div className="dx-page bl-page">
      <header className="dx-head"><h2>{tr("Riders")}</h2></header>
      <div className="dash-tabs dx-views" role="tablist" aria-label={tr("Rider promotions")}>
        <button data-command="admin.promo.view" type="button" role="tab" aria-selected={tab === "promotions"} className={tab === "promotions" ? "active" : undefined} onClick={() => open("promotions")}>{tr("Promotions")}</button>
        <button data-command="admin.promo.view" type="button" role="tab" aria-selected={tab === "cards"} className={tab === "cards" ? "active" : undefined} onClick={() => open("cards")}>{tr("Cards")}</button>
        <button data-command="admin.promo.groupsView" type="button" role="tab" aria-selected={tab === "groups"} className={tab === "groups" ? "active" : undefined} onClick={() => open("groups")}>{tr("Groups")}</button>
        {noBadges ? null : <button data-command="admin.promo.badgeView" type="button" role="tab" aria-selected={tab === "badges"} className={tab === "badges" ? "active" : undefined} onClick={() => open("badges")}>{tr("Badges & look")}</button>}
      </div>
      {tab === "badges" ? (visible ? <BadgesLookTab http={http} canEdit={canEdit} /> : noAccess) : null}
      {tab === "promotions" ? (promoVisible ? <PromotionsTab http={promoHttp} live={Boolean(live)} role={role} market={market} countryOn={countryOn} rideTypes={rideTypes} riders={riders} cardSrc={srcOf} newFor={newFor} /> : noAccess) : null}
      {tab === "cards" ? (promoVisible ? <CardsLibraryTab http={promoHttp} canEdit={promoCan(role, "saveDraft")} src={srcOf} /> : noAccess) : null}
      {tab === "groups" ? (groupsVisible ? <GroupsTab country={market.id} http={groupsHttp} can={groupsCan} {...(live ? {} : { demoZones: DEMO_ZONES[market.id] ?? [] })} /> : noAccess) : null}
    </div>
  );
}
