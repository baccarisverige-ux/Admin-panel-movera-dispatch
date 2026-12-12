import type { Role } from "../../auth/permissions.ts";

/**
 * P14 roles: marketing = groups + drafts; senior = Start / pause / budget / Everyone; category editor = colours. Every
 * save, start, pause and budget change is audited. The panel's roles map onto them (content -> marketing, ops and
 * super -> senior, config -> category editor).
 */
export type PromoRole = "marketing" | "senior" | "categoryEditor" | "none";
export type PromoAction = "saveDraft" | "editGroups" | "start" | "pause" | "changeBudget" | "chooseEveryone" | "editColours";

export function promoRoleOf(role: Role | null | undefined): PromoRole {
  if (role === "super" || role === "ops") return "senior";
  if (role === "content") return "marketing";
  if (role === "config") return "categoryEditor";
  return "none";
}

const ALLOWED: Record<PromoRole, readonly PromoAction[]> = {
  senior: ["saveDraft", "editGroups", "start", "pause", "changeBudget", "chooseEveryone", "editColours"],
  marketing: ["saveDraft", "editGroups"],
  categoryEditor: ["editColours"],
  none: [],
};

export const promoCan = (role: PromoRole, action: PromoAction) => ALLOWED[role].includes(action);

export type AuditAction = "save" | "start" | "pause" | "changeBudget";
export type AuditEntry = { action: `admin.promotion.${AuditAction}`; targetId: string; agentId: string; agentName: string; at: string; before: unknown; after: unknown };

export function auditEntry(agent: { agentId: string; agentName: string; at: string }, action: AuditAction, targetId: string, before: unknown, after: unknown): AuditEntry {
  return { action: `admin.promotion.${action}`, targetId, agentId: agent.agentId, agentName: agent.agentName, at: agent.at, before, after };
}
