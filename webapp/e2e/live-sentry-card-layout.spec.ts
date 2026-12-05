import { expect, test } from "@playwright/test";
import { fakeTripServer, signIn } from "./live-fake";

/**
 * Owner photo 2026-12-05 (tablet ~1024 px, French): on /errors the Sentry card's switches ran over the description,
 * "Send test event" covered "Keep the view log (days)" and the net-errors help ran out to the right. Every control in
 * the card must wrap: no two boxes overlap and nothing is wider than the card, at every width and language.
 */
const SHOTS = process.env.SENTRY_LAYOUT_SHOTS;
const LANDING = { en: "Dashboard", sv: "Kontrollpanel", fr: "Tableau de bord" } as const;
const ERRORS = { en: "Crashes & errors", sv: "Krascher och fel", fr: "Plantages et erreurs" } as const;

for (const lang of ["fr", "sv", "en"] as const) {
  for (const width of [375, 768, 1024, 1280, 1440]) {
    test(`Sentry card (live): nothing overlaps or overflows at ${width} px in ${lang}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await fakeTripServer(page, { admin: { role: "super", language: lang === "en" ? undefined : lang } });
      await page.route(/\/api\/v1\/admin\/sentry\/.*/, (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/sentry/settings")) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: true, apps: { rider: true, driver: true, admin: true }, keepDays: 90, netErrors: { rider: false, driver: false, admin: false } }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], nextCursor: null }) });
      });
      await signIn(page, LANDING[lang]);
      await page.goto("/errors");
      await expect(page.getByRole("heading", { level: 2, name: ERRORS[lang] })).toBeVisible();
      const card = page.getByTestId("sentry-issues");
      await expect(card.getByTestId("sentry-test")).toBeVisible();
      await card.scrollIntoViewIfNeeded();
      if (SHOTS && width === 1024 && lang === "fr") await card.screenshot({ path: `${SHOTS}/sentry-card-1024-fr.png` });
      const problems = await card.evaluate((root) => {
        const out: string[] = [];
        const cardBox = root.getBoundingClientRect();
        const kids = Array.from(root.children).filter((el) => (el as HTMLElement).offsetParent !== null);
        const boxes = kids.map((el) => ({ el, r: el.getBoundingClientRect() }));
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i].r, b = boxes[j].r;
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`overlap: ${boxes[i].el.textContent?.slice(0, 30)} / ${boxes[j].el.textContent?.slice(0, 30)}`);
          }
        }
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
          if (el.closest("table, .table-wrap")) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0) continue;
          if (r.right > cardBox.right + 1 || r.left < cardBox.left - 1) out.push(`outside card: ${el.tagName} ${el.textContent?.slice(0, 30)}`);
        }
        if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`page scrolls sideways: ${document.documentElement.scrollWidth}`);
        return out;
      });
      expect(problems).toEqual([]);
    });
  }
}
