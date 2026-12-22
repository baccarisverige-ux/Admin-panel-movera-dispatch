# The offer comes back to a driver: Stop A (plan, nothing built)

Contract 0.18.241, `contract.json#dispatchReoffer`, `DispatchDocument.reoffer`, per zone and Standard. Pictures: a trial card in the real page, demo data. They are drawings, not the finished page.

## Fields

| Row | Field | Values | Untouched |
|---|---|---|---|
| After an Exclusive | `afterExclusive` | Yes / No | Yes |
| After a Radar offer | `afterRadar` | Yes / No | Yes |
| How it comes back | `as` | As today (`either`) / As Exclusive / As Radar | As today |
| Other drivers first | `othersFirst.on`, `.drivers` | On / Off, 1 to 10 | Off (2) |
| Wait before it comes back | `waitSeconds` | On / Off, 1 to 600 s (Off = 0) | Off; switching On starts at 30 |

Limits and defaults are read from the contract copy, never typed again.

## Where

Dispatch > Radar · Exclusive > tab Exclusive, a card of its own under the card "Exclusive". The contract names this place and the owner's drawing of 2026-11-29 has it there.

## Rules

- OFF: the contract has no main switch. An untouched zone sends no `reoffer` at all, so its rounds stay as they are.
- Changed back to the start values on a zone that has a saved `reoffer`: the start values are sent. Leaving the field out would keep the old value on the server (kept key).
- Older server: a changed `reoffer` is refused with a plain text before anything is written, on Publish and on Save draft, when the server's contract is below 0.18.241.
- "Copy to other zones": goes with the part Exclusive. Go back to Standard: the whole dispatch document, as the search limit.
- Three warnings: As Exclusive while Exclusive is off; As Radar while Radar is off; a wait as long as the whole search. In each the ride can never come back.
- "Ask one driver at most" stays where it is (Best driver). The card only shows its number.

## After the review

Built with three changes: a fourth warning ("Ask one driver at most" is 1), the contract's own words ("As before", not "As today"), and a link to Best driver beside that number. The pictures in this folder are the old drawings; the real page is in `webapp/e2e/reoffer/screenshots/`.
"Overview" and "What will happen" are a job of their own.
