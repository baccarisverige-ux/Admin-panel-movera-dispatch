/**
 * v0.18.226 (contract.json#documentNumbers.todo; owner 2026-12-16 "Ok do it so"): companies whose approved licence
 * document has no licence number are shown inside the Onboarding list — a red tag on their row and a filter
 * "Licence number missing" (GET /admin/document-numbers/todo?kind=licence_number_missing&country=). The default queue is
 * unchanged. An older server (404) or a failed read: no tag, no filter, the page as today. No number is in the answer.
 */
export type LicenceTodoItem = { kind: "licence_number_missing"; documentId: string; documentType: string; driverId: string; fleetId?: string; fleetName?: string; vehicleId?: string; country?: string };
export type LicenceTodo = { kind: "off" } | { kind: "ready"; items: LicenceTodoItem[]; total: number };

/** The query's answer as the page uses it: anything but a good answer is "off". */
export function licenceTodoState(data: { items: LicenceTodoItem[]; total: number } | undefined, error: unknown): LicenceTodo {
  if (error || !data) return { kind: "off" };
  return { kind: "ready", items: data.items, total: data.total };
}

export function licenceTagged(todo: LicenceTodo, driverId: string): boolean {
  return todo.kind === "ready" && todo.items.some((item) => item.driverId === driverId);
}

/** One row per to-do item (server order), with its account when the page has it loaded; a not-loaded one is kept. */
export function licenceFilterRows<A extends { id: string }>(todo: LicenceTodo, accounts: readonly A[]): { rows: { item: LicenceTodoItem; account: A | undefined }[]; shown: number; total: number; more: boolean } {
  if (todo.kind !== "ready") return { rows: [], shown: 0, total: 0, more: false };
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const rows = todo.items.map((item) => ({ item, account: byId.get(item.driverId) }));
  return { rows, shown: rows.length, total: todo.total, more: todo.total > rows.length };
}
