import { can, type Role } from "../auth/permissions.ts";
import { kindDef, type GroupId, type KindId } from "./engine.ts";

/** contract.json#alertDesk.permissions.act: what an admin needs to take, solve, snooze or pass an alert of a group. */
export const ACT_PERMISSION: Readonly<Record<GroupId | "rules", string>> = {
  safety: "safety.edit",
  dispatch: "trips.intervene",
  drivers: "drivers.activate",
  money: "finance.edit",
  riders: "riders.block",
  system: "alerts.manage",
  rules: "alerts.manage",
};

/**
 * Whether the server lets this role act on the alert: its kind's group permission, or alerts.manage. By the kind, never
 * by the group a row is shown under (a driver's support ticket is shown with the drivers).
 */
export function mayActOnAlert(role: Role, kind: KindId): boolean {
  return can(role, "alerts.manage") || can(role, ACT_PERMISSION[kindDef(kind)?.group ?? "rules"]);
}
