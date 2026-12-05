import assert from "node:assert/strict";
import test from "node:test";
import { can } from "../auth/permissions.ts";
import { PERMISSIONS, permissionsOf } from "./team.ts";

// Owner 2026-12-05 (contract v0.18.202 adminPermissions + driverNoticeGroups.moveraSend.bulkPermission): sending a
// Movera message to several or all drivers is its own permission, drivers.broadcast; the role screen can grant it.
test("drivers.broadcast is on the role screen; Super has it; Support (support.reply) does not", () => {
  assert.ok(PERMISSIONS.some((item) => item.id === "drivers.broadcast"));
  assert.ok(permissionsOf("super").includes("drivers.broadcast"));
  assert.equal(can("support", "drivers.broadcast"), false);
  assert.equal(can("support", "support.reply"), true);
});
