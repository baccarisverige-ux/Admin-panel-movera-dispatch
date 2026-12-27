import { isHidden } from "./dispatch/hiddenSettings.ts";
import { dispatchHref } from "./dispatch/section.ts";
export const MENU_GROUPS = [
  "Overview",
  "Operations",
  "Fleet & Drivers",
  "Finance",
  "Places & pricing",
  "Support",
  "Growth & content",
  "Platform",
] as const;

export type MenuGroup = (typeof MENU_GROUPS)[number];

export const NAV_ICONS = [
  "LayoutDashboard",
  "BarChart3",
  "ClipboardList",
  "Route",
  "CalendarClock",
  "Map",
  "Users",
  "UserPlus",
  "UserRound",
  "Car",
  "Building2",
  "Wallet",
  "Banknote",
  "FileSpreadsheet",
  "MapPinned",
  "Tags",
  "LifeBuoy",
  "MessagesSquare",
  "Siren",
  "ShieldAlert",
  "MessageSquare",
  "Images",
  "Ticket",
  "Star",
  "ScrollText",
  "Settings",
  "Server",
  "Shield",
  "Palette",
  "Radar",
  "Bell",
  "Bug",
] as const;

export type NavIcon = (typeof NAV_ICONS)[number];

export type MenuItem = {
  id: string;
  path: string;
  label: string;
  group: MenuGroup;
  permission: string;
  icon: NavIcon;
  coming?: string;
};

export const MENU: MenuItem[] = [
  { id: "dashboard", path: "/", label: "Dashboard", group: "Overview", permission: "overview.read", icon: "LayoutDashboard" },
  { id: "reports", path: "/reports", label: "Reports", group: "Overview", permission: "overview.read", icon: "BarChart3" },
  { id: "handover", path: "/handover", label: "Handover", group: "Overview", permission: "overview.read", icon: "ClipboardList" },
  { id: "alerts", path: "/alerts", label: "Alerts", group: "Operations", permission: "overview.read", icon: "Bell" },
  { id: "trips", path: "/trips", label: "Trips", group: "Operations", permission: "trips.read", icon: "Route" },
  { id: "reservations", path: "/reservations", label: "Reservations", group: "Operations", permission: "trips.read", icon: "CalendarClock" },
  { id: "dispatch", path: "/dispatch/map", label: "Dispatch", group: "Operations", permission: "trips.read", icon: "Radar" },
  { id: "incidents", path: "/incidents", label: "Incidents", group: "Operations", permission: "incidents.read", icon: "Siren" },
  { id: "risk", path: "/risk", label: "Risk", group: "Operations", permission: "safety.edit", icon: "ShieldAlert" },
  { id: "riders", path: "/riders", label: "Riders", group: "Operations", permission: "riders.read", icon: "UserRound" },
  // Job 1 (contract 0.18.208, owner: Riders › Promotions › "Badges & look"): only the Badges & look tab renders for now.
  { id: "rider-promotions", path: "/riders/promotions", label: "Rider promotions", group: "Operations", permission: "settings.read", icon: "Ticket" },
  // v0.18.188 (contract.json#deletionFollowUp.history, owner 2026-11-29): drivers' and riders' deleted account history.
  { id: "deleted-accounts", path: "/deleted-accounts", label: "Deleted accounts", group: "Operations", permission: "riders.read", icon: "UserRound" },
  { id: "waitlist", path: "/waitlist", label: "Waiting list", group: "Operations", permission: "overview.read", icon: "ClipboardList" },
  { id: "drivers", path: "/drivers", label: "Drivers", group: "Fleet & Drivers", permission: "drivers.read", icon: "Users" },
  { id: "fleets", path: "/fleets", label: "Fleet owners", group: "Fleet & Drivers", permission: "drivers.read", icon: "Building2" },
  { id: "vehicles", path: "/vehicles", label: "Vehicles", group: "Fleet & Drivers", permission: "drivers.read", icon: "Car" },
  { id: "onboarding", path: "/onboarding", label: "Onboarding", group: "Fleet & Drivers", permission: "drivers.read", icon: "UserPlus" },
  // Job 33: the drivers whose live face scan (virtual session) waits for a person.
  { id: "identity-checks", path: "/identity-checks", label: "Identity checks", group: "Fleet & Drivers", permission: "documents.approve", icon: "Shield" },
  { id: "payments", path: "/payments", label: "Payments", group: "Finance", permission: "finance.read", icon: "Wallet" },
  { id: "payouts", path: "/payouts", label: "Payouts", group: "Finance", permission: "finance.read", icon: "Banknote" },
  // v0.18.153 P29 (contract.json#driverIncomeYear, DAC7): the yearly income per driver or company for the accountant.
  { id: "driver-income", path: "/driver-income", label: "Driver income (year)", group: "Finance", permission: "finance.read", icon: "FileSpreadsheet" },
  // v0.18.259 (contract.json#cleaningClaims.admin): the drivers' cleaning fee claims, approve or refuse.
  { id: "cleaning-claims", path: "/cleaning-claims", label: "Cleaning fees", group: "Finance", permission: "finance.read", icon: "Wallet" },
  // v0.18.209 owner D6 (contract.json#moveraCredit.pairs): rider-driver pairs that ride together too often (shows only).
  { id: "credit-pairs", path: "/credit-pairs", label: "Rider–driver pairs", group: "Finance", permission: "finance.read", icon: "Users" },
  { id: "zones", path: "/zones", label: "Zones", group: "Places & pricing", permission: "zones.read", icon: "MapPinned" },
  { id: "pricing", path: "/pricing", label: "Pricing", group: "Places & pricing", permission: "settings.read", icon: "Tags" },
  { id: "support", path: "/support", label: "Support", group: "Support", permission: "support.reply", icon: "LifeBuoy" },
  { id: "chat", path: "/chat", label: "Chat", group: "Support", permission: "support.reply", icon: "MessagesSquare" },
  { id: "messages", path: "/messages", label: "Messages", group: "Growth & content", permission: "settings.read", icon: "MessageSquare" },
  { id: "content", path: "/content", label: "Content", group: "Growth & content", permission: "settings.read", icon: "Images" },
  { id: "promotions", path: "/promotions", label: "Promotions", group: "Growth & content", permission: "settings.read", icon: "Ticket" },
  { id: "reviews", path: "/reviews", label: "Reviews", group: "Growth & content", permission: "settings.read", icon: "Star" },
  { id: "team", path: "/team", label: "Team", group: "Platform", permission: "team.read", icon: "Users" },
  { id: "audit", path: "/audit", label: "Audit", group: "Platform", permission: "audit.read", icon: "ScrollText" },
  { id: "settings", path: "/settings", label: "Settings", group: "Platform", permission: "settings.read", icon: "Settings" },
  { id: "confirm", path: "/confirm", label: "To confirm", group: "Platform", permission: "settings.read", icon: "ClipboardList" },
  // Owner 2026-10-29 ("All admin roles (Recommended)"): every role sees Crashes & errors; the rest of System stays super only.
  { id: "errors", path: "/errors", label: "Crashes & errors", group: "Platform", permission: "overview.read", icon: "Bug" },
  { id: "system", path: "/system", label: "System", group: "Platform", permission: "system.read", icon: "Server" },
  { id: "gates", path: "/gates", label: "Release gates", group: "Platform", permission: "system.read", icon: "Shield" },
  { id: "design", path: "/design", label: "Design", group: "Platform", permission: "system.read", icon: "Palette" },
];

/**
 * Pages the live build does not offer at all (not in the menu, "Page not found" by address). Owner 2026-11-02:
 * Promotions stay hidden until later; Release gates and Design are demo tools (live clean-up 1).
 */
export const LIVE_HIDDEN_PAGES: ReadonlySet<string> = new Set(["promotions", "gates", "design"]);

/** Rights that open a tab of Riders › Promotions other than Badges & look (riders/promotions/RidersPromotionsPage.tsx). */
const RIDER_PROMOTION_RIGHTS = ["riders.read", "riders.promotions", "riders.promotions.start", "riders.promotions.look"] as const;

/**
 * Live: may this person open the page from the menu? Its own right, and for Rider promotions also a right that opens
 * one of its tabs while Badges & look (settings.read) is not shown.
 */
export function liveMenuAllows(item: MenuItem, can: (permission: string) => boolean): boolean {
  if (!can(item.permission)) return false;
  return item.id !== "rider-promotions" || !isHidden("badges-look") || RIDER_PROMOTION_RIGHTS.some((right) => can(right));
}

const DETAILS: { pattern: RegExp; id: string }[] = [
  { pattern: /^\/drivers\/[^/]+$/, id: "drivers" },
  { pattern: /^\/fleets\/[^/]+$/, id: "fleets" },
  { pattern: /^\/riders\/[^/]+$/, id: "riders" },
  { pattern: /^\/trips\/[^/]+$/, id: "trips" },
  { pattern: /^\/reservations\/[^/]+$/, id: "reservations" },
  { pattern: /^\/tickets\/[^/]+$/, id: "support" },
  { pattern: /^\/incidents\/[^/]+$/, id: "incidents" },
  { pattern: /^\/zones\/[^/]+$/, id: "zones" },
  { pattern: /^\/vehicles\/[^/]+$/, id: "vehicles" },
  { pattern: /^\/payouts\/[^/]+$/, id: "payouts" },
  { pattern: /^\/payments\/[^/]+$/, id: "payments" },
  { pattern: /^\/team\/[^/]+$/, id: "team" },
  // The Dispatch section's tabs (Live map, Radar · Exclusive, Bookings, Rules): one menu item.
  { pattern: /^\/dispatch\/(map|radar|bookings|rules)$/, id: "dispatch" },
];

/** Routes that only redirect somewhere else; every other route must resolve to a page (and its permission). */
export const REDIRECT_PATHS: readonly string[] = ["/users", "/live", "/offers", "/dispatch"];

export function isRedirectPath(pathname: string): boolean {
  return REDIRECT_PATHS.includes(pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname);
}

/**
 * Page audit 2026-11-01: where an old address goes, worked out at once. The redirect used to be a lazy page, so on a
 * slow phone (or a chunk the host failed to send) the shell showed "Page not found" until the chunk arrived, or for
 * good. /users is the old Drivers address; /live, /offers and /dispatch open their Dispatch tab.
 */
export function redirectTarget(pathname: string, search = "", hash = ""): string | null {
  if (!isRedirectPath(pathname)) return null;
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  if (path === "/users") return `/drivers${search}${hash}`;
  return dispatchHref(`${path}${search}${hash}`);
}

export function menuItem(id: string): MenuItem | undefined {
  return MENU.find((item) => item.id === id);
}

export function pageForPath(pathname: string): MenuItem | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  const exact = MENU.find((item) => item.path === path);
  if (exact) return exact;
  const detail = DETAILS.find((item) => item.pattern.test(path));
  return detail ? menuItem(detail.id) : undefined;
}
