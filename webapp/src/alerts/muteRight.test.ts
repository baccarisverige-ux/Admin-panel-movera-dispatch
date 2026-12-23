/**
 * Row L-MUTE-BUTTON-REFUSED (supervisor 2026-12-23): "Mute 1 h" and "Unmute" showed to every role that sees alerts,
 * but the server lets only alerts.manage mute or unmute (PUT/DELETE /admin/alerts/mutes/{kind}, contract.json#alertDesk.commands.mute;
 * movera-server realdataRoutes.ts). Finance, for example, got a refusal.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMMANDS } from "../commands/registry.ts";

const contract = JSON.parse(readFileSync(new URL("../../../contracts/contract.json", import.meta.url), "utf8")) as { alertDesk: { commands: { mute: string } } };

test("muting and unmuting need the same right as on the server: alerts.manage", () => {
  assert.match(contract.alertDesk.commands.mute, /\(alerts\.manage\)/);
  assert.equal(COMMANDS.find((command) => command.id === "admin.alerts.mute")?.permission, "alerts.manage");
});

test("the Mute 1 h button and the Unmute link are drawn only with alerts.manage", () => {
  for (const file of ["./AlertActions.tsx", "./OpenView.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /canMute/, file);
    assert.match(source, /can\(agent\.role, "alerts\.manage"\)/, file);
  }
});
