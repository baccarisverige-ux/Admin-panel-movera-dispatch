import type { Problem } from "./model.ts";

/** Step 7 Code (a3v): one shared code, one code per rider, or no code (automatic). */
export type VoucherCode =
  | { type: "none" }
  | { type: "shared"; code: string; perRider: number; total: number }
  | { type: "perRider"; perRider: number; total: number };

export const CODE_PATTERN = /^[A-Z0-9]{4,16}$/;

/** 4-16 capitals or digits, free: not used by another promotion. */
export function codeProblems(code: string, usedByOthers: readonly string[]): Problem[] {
  if (!CODE_PATTERN.test(code)) return [{ field: "code", message: "4-16 letters or digits, capitals." }];
  if (usedByOthers.includes(code)) return [{ field: "code", message: "This code is used by another promotion." }];
  return [];
}

export function voucherUsesProblems(code: VoucherCode): Problem[] {
  if (code.type === "none") return [];
  if (!Number.isInteger(code.perRider) || code.perRider < 1) return [{ field: "code.perRider", message: "Uses per rider must be 1 or more." }];
  if (!Number.isInteger(code.total) || code.total < code.perRider) return [{ field: "code.total", message: "Uses in total must be at least the uses per rider." }];
  return [];
}
