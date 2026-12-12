import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { tr } from "../../i18n";
import { useSession } from "../../auth/SessionContext";
import { useLiveSessionMaybe } from "../../live/LiveSessionContext";
import { can as roleCan } from "../../auth/permissions";
import { useMarketScope } from "../../markets/useMarketScope";
import type { BadgeHttp } from "../../api/categoryBadge";
import { badgeTabAccess } from "./badgeLook";
import { BadgesLookTab } from "./BadgesLookTab";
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

type TabId = "groups" | "badges";
/** The tab order (owner): Promotions, Cards, Groups, Badges & look. Promotions and Cards come with PR #445. */
const TABS: readonly TabId[] = ["groups", "badges"];

/**
 * Riders › Promotions (job 1 A-3, owner decision: tabs Groups / Promotions / Badges & look / Results). Tabs here: Groups
 * (v0.18.210 rider groups: riders.read to see, riders.promotions to edit) and Badges & look (job 1: hidden without
 * settings.read, edits need settings.publish). The page opens on Badges & look as before; ?tab=groups opens Groups.
 */
export function RidersPromotionsPage() {
  const { agent } = useSession();
  const live = useLiveSessionMaybe();
  const { market } = useMarketScope();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab");
  const tab: TabId = TABS.includes(asked as TabId) ? (asked as TabId) : "badges";
  const http = useMemo<BadgeHttp>(() => (live ? live.client : demoHttp()), [live]);
  const access = agent ? badgeTabAccess(agent.role) : { visible: false, canEdit: false };
  const canEdit = live ? live.can("settings.publish") : access.canEdit;
  const visible = live ? live.can("settings.read") || canEdit : access.visible;

  const groupsHttp = useMemo<GroupsHttp>(() => (live ? live.client : riderGroupsDemo()), [live]);
  const groupsCan = useMemo(() => (live ? live.can : (permission: string) => Boolean(agent && roleCan(agent.role, permission))), [live, agent]);
  const groupsVisible = groupsCan("riders.read") || groupsCan("riders.promotions");

  const open = (id: TabId) => setParams((now) => { const next = new URLSearchParams(now); next.set("tab", id); return next; });
  const noAccess = <p role="alert">{tr("You do not have access to this page.")}</p>;
  return (
    <div className="dx-page bl-page">
      <header className="dx-head"><h2>{tr("Riders")}</h2></header>
      <div className="dash-tabs dx-views" role="tablist" aria-label={tr("Rider promotions")}>
        <button data-command="admin.promo.groupsView" type="button" role="tab" aria-selected={tab === "groups"} className={tab === "groups" ? "active" : undefined} onClick={() => open("groups")}>{tr("Groups")}</button>
        <button data-command="admin.promo.badgeView" type="button" role="tab" aria-selected={tab === "badges"} className={tab === "badges" ? "active" : undefined} onClick={() => open("badges")}>{tr("Badges & look")}</button>
      </div>
      {tab === "badges" ? (visible ? <BadgesLookTab http={http} canEdit={canEdit} /> : noAccess) : null}
      {tab === "groups" ? (groupsVisible ? <GroupsTab country={market.id} http={groupsHttp} can={groupsCan} {...(live ? {} : { demoZones: DEMO_ZONES[market.id] ?? [] })} /> : noAccess) : null}
    </div>
  );
}
