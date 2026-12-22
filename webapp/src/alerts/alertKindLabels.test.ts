import assert from "node:assert/strict";
import test from "node:test";
import contract from "../../../contracts/contract.json" with { type: "json" };
import { kindDef, type KindId } from "./engine.ts";

// Order M20 (L's finding): the open alerts list shows a kind it does not know by its raw name (OpenView.tsx:78,
// `?? kind`). Every kind the server can send (contract.json#alertDesk.kindGroups: one group per kind) has a label here.
const serverKinds = Object.keys((contract as { alertDesk: { kindGroups: Record<string, string> } }).alertDesk.kindGroups);

test("every alert kind the server can send has a label on the admin page", () => {
  assert.ok(serverKinds.length > 0, "the contract names the alert kinds");
  const missing = serverKinds.filter((kind) => !kindDef(kind as KindId)?.label);
  assert.deepEqual(missing, [], `kinds without a label: ${missing.join(", ")}`);
});

test("each kind sits in the same group as the contract says", () => {
  const groups = (contract as { alertDesk: { kindGroups: Record<string, string> } }).alertDesk.kindGroups;
  const wrong = serverKinds.filter((kind) => kindDef(kind as KindId) && kindDef(kind as KindId)!.group !== groups[kind]).map((kind) => `${kind}: ${kindDef(kind as KindId)!.group} ≠ ${groups[kind]}`);
  assert.deepEqual(wrong, []);
});
