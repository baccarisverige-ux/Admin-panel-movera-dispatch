/**
 * Small find 2026-12-24 04:16 (#529, L) = L-PERIOD-FORM-MIDNIGHT: the From/To boxes at a new day. A box that still
 * shows the old today follows to the new today; a date the admin typed (not yet applied) stays as typed.
 */
export type PeriodForm = { from: string; to: string };

export function formAfterNewDay(form: PeriodForm, oldToday: string, newToday: string): PeriodForm {
  return { from: form.from === oldToday ? newToday : form.from, to: form.to === oldToday ? newToday : form.to };
}
