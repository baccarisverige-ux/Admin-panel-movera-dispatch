import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { tr } from "../../i18n";
import { ApiError } from "../../api/httpClient";
import { partSays, type PartSays, type PartState } from "./rideContext";

/** The words of one line: a name and one short fact (owner's picture, 2026-12-25). */
export function RowWords({ name, sum }: { name: string; sum?: string | undefined }) {
  return <span><b>{name}</b>{sum === undefined ? null : <small>{sum}</small>}</span>;
}
/** One line of a list; with `open` a touch opens its own page, and only then it has a chevron. A line that acts at once is a button of its own. */
export function RowLine({ testId, name, sum, open, on, disabled, danger }: { testId: string; name: string; sum?: string; /** This line's own page stands beside the list. */ on?: boolean; open?: () => void; disabled?: boolean; danger?: boolean }) {
  if (!open) return <div className="rr" data-testid={testId}><RowWords name={name} sum={sum} /></div>;
  return <button type="button" className={danger ? "rr danger" : "rr"} data-testid={testId} data-command="admin.ticket.view" aria-current={on || undefined} disabled={disabled} onClick={open}><RowWords name={name} sum={sum} /><ChevronRight size={18} aria-hidden="true" /></button>;
}

export function BackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" data-command="admin.ticket.view" aria-label={tr("Back")} title={tr("Back")} onClick={onClick}><ArrowLeft size={20} aria-hidden="true" /></button>;
}

/** What a part says when there is nothing to show. */
export function saysText(says: PartSays): string {
  if (says === "none") return tr("None");
  if (says === "loading") return tr("Loading.");
  if (says === "failed") return tr("Could not be read.");
  if (says === "no_right") return tr("You cannot see this.");
  if (says === "role") return tr("Your role cannot see this.");
  return says === "not_kept" ? tr("No longer available") : tr("Not available yet");
}

/** One read as the page uses it (react-query's own fields). */
export type Read<T> = { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown };
/** The state of a read of its own; `open` false = this role has no read for it yet. */
export function readSays<T>(read: Read<T>, open: boolean, empty: (data: T) => boolean): PartSays {
  if (!open) return "not_yet";
  if (read.data !== undefined) return empty(read.data) ? "none" : "show";
  if (read.error) return read.error instanceof ApiError && read.error.status === 403 ? "no_right" : "failed";
  return "loading";
}

/** One part of an opened page: its name and what it holds, or the words why not. */
export function Fact({ id, label, says, none, retry, children }: { id: string; label?: string; says: PartSays; none?: string | undefined; retry?: () => unknown; children: () => ReactNode }) {
  return (
    <div className="ride-fact" data-testid={id}>
      {label ? <b>{label}</b> : null}
      {says === "show" ? children() : <span className="ride-muted">{says === "none" && none ? none : saysText(says)}</span>}
      {says === "failed" && retry ? <button type="button" data-command="admin.ticket.view" onClick={() => void retry()}>{tr("Try again")}</button> : null}
    </div>
  );
}

/** A Fact out of the server's read beside the ticket. */
export function Beside<T extends PartState>({ id, label, part, from, children }: { id: string; label?: string; part: T | undefined; from: Read<unknown>; children: (part: T) => ReactNode }) {
  return <Fact id={id} {...(label ? { label } : {})} says={partSays(part, from.error, from.isPending)} retry={() => from.refetch()}>{() => children(part!)}</Fact>;
}
