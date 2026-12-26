import { tr } from "../i18n";
import { isDeletionTicket, openSinceText } from "./deletedAccounts";

/** The topics of a support ticket (contract.json#supportDesk.topics), in the panel's words. */
const CATEGORY_LABEL: Record<string, string> = {
  ride_dispute: "Ride dispute",
  help: "Help",
  lost_item: "Lost item",
  payment: "Payment",
  account: "Account",
  safety: "Safety",
  other: "Other",
};
export const TOPIC_CODES = Object.keys(CATEGORY_LABEL);

export function categoryLabel(code: string): string {
  // v0.18.188 (contract.json#deletionFollowUp.adminTicket): the server-only follow-up topic, never in TOPIC_CODES.
  if (isDeletionTicket(code)) return tr("Account deleted");
  // A topic this page does not know yet (a newer server): a neutral word, never the code nor another topic.
  const label = CATEGORY_LABEL[code] ?? "Unknown topic";
  return tr(label as Parameters<typeof tr>[0]);
}

/** v0.18.188: the red "Account deleted" mark with the open-since age (deletion follow-up tickets). */
export function DeletionMark({ createdAt }: { createdAt: string }) {
  return <b className="danger-text" data-testid="ticket-deletion-mark">{tr("Account deleted")} · {openSinceText(createdAt, new Date())}</b>;
}
