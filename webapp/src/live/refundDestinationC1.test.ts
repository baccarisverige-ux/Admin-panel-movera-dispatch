import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerDictionary, setLanguage, tr } from "../i18n/core.ts";
import { fr } from "../i18n/fr.ts";
import { sv } from "../i18n/sv.ts";

/**
 * Fable security C1 (contract.json#cardPayments.refundDestinationCard, openapi Refund.destination /
 * RefundPayoutItem.destination / RiderRefundDestination): the server writes a refund's card part with destination "card".
 * Admin part = LABEL ONLY: wherever the admin shows a refund's destination, card says "Back to card" (sv "Tillbaka till
 * kortet", fr "Retour sur la carte"); a card row is never "waiting for the rider" and never offers "Mark as paid".
 * An unknown destination value never crashes.
 */
const here = fileURLToPath(new URL(".", import.meta.url));
const HELPER = new URL("./refundDestination.ts", import.meta.url);
const ROW = new URL("./RefundToSendItem.tsx", import.meta.url);
const PAYOUTS_UI = readFileSync(new URL("./LivePayouts.tsx", import.meta.url), "utf8");
const TRIP_MONEY_UI = readFileSync(new URL("./LiveTripMoney.tsx", import.meta.url), "utf8");
const REFUND_UI = readFileSync(new URL("./LiveRefund.tsx", import.meta.url), "utf8");

type Helper = {
  isCardRefund: (destination: unknown) => boolean;
  refundDestinationLabel: (destination: unknown) => string | null;
  refundCanBeMarkedPaid: (row: unknown) => boolean;
  refundMadeNote: (made: string, answer: unknown, cardLine: string | null) => string;
};
async function helper(): Promise<Helper> {
  assert.ok(existsSync(HELPER), "src/live/refundDestination.ts (the refund destination label) exists");
  return (await import(HELPER.href)) as Helper;
}

test("C1: destination card is labelled Back to card (en/sv/fr); other and unknown values give no card label", async () => {
  const { isCardRefund, refundDestinationLabel } = await helper();
  registerDictionary("sv", sv);
  registerDictionary("fr", fr);
  try {
    setLanguage("en");
    assert.equal(refundDestinationLabel("card"), "Back to card");
    setLanguage("sv");
    assert.equal(refundDestinationLabel("card"), "Tillbaka till kortet");
    setLanguage("fr");
    assert.equal(refundDestinationLabel("card"), "Retour sur la carte");
  } finally {
    setLanguage("en");
  }
  assert.equal(isCardRefund("card"), true);
  for (const other of [null, undefined, "wallet", "swish", "bank", "CARD", "crypto", 7, {}, []]) {
    assert.equal(isCardRefund(other), false, `not card: ${JSON.stringify(other)}`);
    assert.equal(refundDestinationLabel(other), null, `no card label: ${JSON.stringify(other)}`);
  }
});

test("C1: a card refund row never offers Mark as paid; Swish / bank / unknown rows keep it; odd rows do not crash", async () => {
  const { refundCanBeMarkedPaid } = await helper();
  assert.equal(refundCanBeMarkedPaid({ destination: "card" }), false);
  assert.equal(refundCanBeMarkedPaid({ destination: "card", payoutStatus: "pending" }), false, "even if a server says pending");
  assert.equal(refundCanBeMarkedPaid({ destination: "swish", payoutStatus: "pending" }), true);
  assert.equal(refundCanBeMarkedPaid({ destination: "bank" }), true);
  assert.equal(refundCanBeMarkedPaid({ destination: "something_new" }), true, "an unknown value keeps today's list");
  assert.equal(refundCanBeMarkedPaid({}), true, "an older server without destination");
  assert.equal(refundCanBeMarkedPaid(null), true);
  assert.equal(refundCanBeMarkedPaid(undefined), true);
});

test("C1: the admin refund answer with destination card says Back to card on the trip page and in the refund dialog", async () => {
  const { refundMadeNote } = await helper();
  const made = "Refund made: 50,00 kr.";
  const cardLine = tr("The card gets it back when the server sends it: see Card payment.");
  assert.equal(refundMadeNote(made, { refundId: "r1", destination: "card" }, cardLine), `${made} Back to card. ${cardLine}`, "trip page, card trip");
  assert.equal(refundMadeNote(made, { refundId: "r1", destination: "card" }, null), `${made} Back to card.`, "refund dialog");
  assert.equal(refundMadeNote(made, { refundId: "r1", destination: null }, null), made, "the rider chooses: unchanged");
  assert.equal(refundMadeNote(made, { refundId: "r1", destination: null }, cardLine), `${made} ${cardLine}`, "older text kept for a card trip");
  assert.equal(refundMadeNote(made, undefined, null), made, "no body (202 / older server)");
  assert.equal(refundMadeNote(made, "odd", null), made);
  assert.equal(refundMadeNote(made, { destination: "teleport" }, null), made, "unknown value: no crash, no label");
  assert.match(TRIP_MONEY_UI, /const answer = await client\.post<unknown>\(`\$\{path\}\/refund`/);
  assert.match(TRIP_MONEY_UI, /return refundMadeNote\(made, answer, card \? tr\("The card gets it back when the server sends it: see Card payment\."\) : null\)/);
  assert.match(REFUND_UI, /const answer = await client\.post<Partial<Refund>>\(/);
  assert.match(REFUND_UI, /setNotice\(refundMadeNote\(tr\("Refund made: \{0\}\.", \[liveMoney\(\{ amountMinor, currency: current\.fare\.currency \}\)\]\), answer, null\)\)/);
});

test("C1: Refunds to send by hand: a card row shows Back to card and no Mark as paid; a Swish row keeps both", async () => {
  assert.ok(existsSync(ROW), "src/live/RefundToSendItem.tsx (one row of Refunds to send by hand) exists");
  assert.match(PAYOUTS_UI, /<RefundToSendItem key=\{item\.refundId\} item=\{item\}/, "Payments › Payouts uses the row");
  assert.match(readFileSync(ROW, "utf8"), /destination\?: unknown/, "the list reads destination");
  assert.match(PAYOUTS_UI, /import \{ RefundToSendItem, type RefundToSend \} from "\.\/RefundToSendItem"/, "the list's row type carries destination");
  const dir = mkdtempSync(join(tmpdir(), "refund-row-"));
  try {
    const out = join(dir, "row.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: { contents: `import { createElement } from "react"; import { renderToStaticMarkup } from "react-dom/server"; import { RefundToSendItem } from "./RefundToSendItem.tsx";
export const draw = (p) => renderToStaticMarkup(createElement("ul", null, createElement(RefundToSendItem, p)));`, resolveDir: here, loader: "tsx" },
      bundle: true, format: "esm", platform: "node", outfile: out, jsx: "automatic", logLevel: "silent", define: { "import.meta.env": "{}" },
      banner: { js: `import { createRequire } from "node:module"; const require = createRequire(import.meta.url);` },
    });
    const { draw } = (await import(pathToFileURL(out).href)) as { draw: (p: Record<string, unknown>) => string };
    const base = { refundId: "rf1", tripId: "t1", amount: { amountMinor: 5000, currency: "SEK" }, reason: "Late", riderName: "Anna", riderPhone: "+46700000000" };
    const props = (item: Record<string, unknown>) => ({ item: { ...base, ...item }, to: "Swish +46701234567", busy: false, onMarkPaid: () => undefined });
    const card = draw(props({ destination: "card", payoutStatus: "pending" }));
    assert.match(card, /data-refund="rf1"/);
    assert.match(card, /data-testid="refund-back-to-card"/);
    assert.match(card, /Back to card/);
    assert.doesNotMatch(card, /Mark as paid/, "a card refund is never marked paid by hand");
    assert.doesNotMatch(card, /admin\.payment\.markPaid/);
    assert.doesNotMatch(card, /Swish \+46701234567|Not connected yet/, "no Swish / bank account for a card row");
    const swish = draw(props({ destination: "swish", payoutStatus: "pending" }));
    assert.match(swish, /Mark as paid/);
    assert.match(swish, /Swish \+46701234567/);
    assert.doesNotMatch(swish, /Back to card/);
    for (const odd of [{ destination: "teleport" }, { destination: null }, {}, { destination: 42 }]) {
      const html = draw(props(odd));
      assert.match(html, /Mark as paid/, `unknown destination keeps today's row: ${JSON.stringify(odd)}`);
      assert.doesNotMatch(html, /Back to card/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
