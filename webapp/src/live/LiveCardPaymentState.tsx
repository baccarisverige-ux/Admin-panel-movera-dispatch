import { CreditCard } from "lucide-react";
import { tr, trn, trx, uiLocale } from "../i18n";
import { liveMoney, shortDate } from "./format";
import { cardStateLines, type CardPaymentState } from "./cardMoney";

/**
 * v0.18.223 Fable 2 M8 (Rule 0, contract.json#cardPayments.adminViews): a ride's card state as the server sends it on
 * the admin trip read and on the admin receipt (cardPayment: CardPaymentState). Nothing is worked out here.
 */
export function LiveCardPaymentState({ state, title, testId }: { state: CardPaymentState; title: string; testId: string }) {
  return (
    <div className="op-action blue" data-testid={testId}>
      <h4><CreditCard size={15} aria-hidden="true" /> {title}</h4>
      <ul className="cx-lines">
        {cardStateLines(state).map((line) => (
          <li key={line.label} className={line.warn ? "dx-warn" : undefined} data-testid="card-state-line">
            {/* L-FR-CARD-STATE-COLON: label and colon through the dictionary (fr writes a space before ":"). */}
            {trn("{0}: {1}", trx(line.label), <b>{line.money ? liveMoney(line.money) : null}{line.money && line.text ? " · " : null}{line.text ? (line.rawText ? line.text : trx(line.text)) : null}{line.date ? shortDate(line.date, uiLocale()) : null}{line.count !== undefined ? line.count : null}</b>)}
          </li>
        ))}
      </ul>
      {state.refundQueued.amountMinor > 0 ? <p className="op-help">{tr("The server sends the card refund itself; it shows as sent only when Stripe has it.")}</p> : null}
    </div>
  );
}
