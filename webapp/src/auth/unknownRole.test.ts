import assert from "node:assert/strict";
import test from "node:test";
import { can, roleLabel, ROLE_LABELS, type Role } from "./permissions.ts";
import { permissionsOf } from "../platform/team.ts";

/**
 * Page job find 3 (owner 2026-12-23 19:28): a role the panel does not know (a newer server adds one to AdminRole)
 * crashed the whole panel at sign-in. The safe side: an unknown role has no role-based permission; nothing throws.
 */
test("an unknown role: can() is false and does not throw; permissionsOf() is empty", () => {
  const unknown = "night_desk" as Role;
  assert.doesNotThrow(() => can(unknown, "trips.read"));
  assert.equal(can(unknown, "trips.read"), false);
  assert.deepEqual(permissionsOf(unknown), []);
  assert.equal(can("super", "trips.read"), true);
});

test("an unknown role's word is its own name, never empty; a known role keeps its word", () => {
  assert.equal(roleLabel("night_desk"), "night_desk");
  assert.equal(roleLabel("support"), ROLE_LABELS.support);
});
