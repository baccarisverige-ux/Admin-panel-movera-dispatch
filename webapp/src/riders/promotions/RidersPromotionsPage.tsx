import { useMemo } from "react";
import { tr } from "../../i18n";
import { useSession } from "../../auth/SessionContext";
import { useLiveSessionMaybe } from "../../live/LiveSessionContext";
import type { BadgeHttp } from "../../api/categoryBadge";
import { badgeTabAccess } from "./badgeLook";
import { BadgesLookTab } from "./BadgesLookTab";
import fixture from "./categoryBadge.fixture.json";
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

/**
 * Riders › Promotions (job 1 A-3, owner decision: tabs Groups / Promotions / Badges & look / Results). Job 1 shows ONLY
 * "Badges & look"; the other tab names come with their own jobs. Hidden without settings.read; edits need settings.publish.
 */
export function RidersPromotionsPage() {
  const { agent } = useSession();
  const live = useLiveSessionMaybe();
  const http = useMemo<BadgeHttp>(() => (live ? live.client : demoHttp()), [live]);
  const access = agent ? badgeTabAccess(agent.role) : { visible: false, canEdit: false };
  const canEdit = live ? live.can("settings.publish") : access.canEdit;
  const visible = live ? live.can("settings.read") || canEdit : access.visible;
  return (
    <div className="dx-page bl-page">
      <header className="dx-head"><h2>{tr("Riders")}</h2></header>
      <div className="dash-tabs dx-views" role="tablist" aria-label={tr("Rider promotions")}>
        <button data-command="admin.promo.badgeView" type="button" role="tab" aria-selected className="active">{tr("Badges & look")}</button>
      </div>
      {visible ? <BadgesLookTab http={http} canEdit={canEdit} /> : <p role="alert">{tr("You do not have access to this page.")}</p>}
    </div>
  );
}
