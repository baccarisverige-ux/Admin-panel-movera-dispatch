import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { commandById } from "../commands/registry.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";
import { undoFor } from "../ui/confirmInfo.ts";

/**
 * Live 2026-11-16 (Rules audits/impact/country-undo.md): the owner saved Tips & limits for Sweden, then pressed the
 * "Undo last publish" tile on the same page. The tile undoes the newest PRICING publish of any zone (it restored
 * Z001's pricing version 2), never Tips & limits. It must say that it is the pricing, and which publish it undoes.
 */
const source = readFileSync(new URL("../pages/PricingPage.tsx", import.meta.url), "utf8");
const tile = source.slice(source.indexOf('command="admin.pricing.undo"'));
const label = tile.slice(0, tile.indexOf("</CommandButton>"));

test("the Undo tile of the Pricing page says it undoes the pricing", () => {
  assert.ok(label.includes('tr("Undo the newest pricing publish (one zone)")'), "the tile's label names the pricing, and that it is one zone");
  assert.equal(label.includes('tr("Undo last publish")'), false);
});

test("the Undo tile names the publish it undoes (zone and version)", () => {
  assert.ok(label.includes("store.history[0].changes[0]"), "the zone and version of the newest pricing publish");
});

test("the label is translated", () => {
  assert.equal(fr["Undo the newest pricing publish (one zone)"], "Annuler la dernière publication des prix (une zone)");
  assert.equal(sv["Undo the newest pricing publish (one zone)"], "Ångra den senaste prispubliceringen (en zon)");
});

test("the confirm box and the list of commands use the same name as the tile", () => {
  assert.equal(commandById("admin.pricing.undo")?.label, "Undo the newest pricing publish (one zone)");
  const said = undoFor("admin.pricing.publish");
  assert.match(said, /the tile Undo the newest pricing publish \(one zone\)/);
  assert.match(sv[said as keyof typeof sv], /rutan Ångra den senaste prispubliceringen \(en zon\)/);
  assert.match(fr[said as keyof typeof fr], /la tuile Annuler la dernière publication des prix \(une zone\)/);
});
