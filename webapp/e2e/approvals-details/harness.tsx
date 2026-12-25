/**
 * PICTURE ONLY: the details of a request on the proposed Approvals page (rows as in e8f4cc1). Nothing here is linked into
 * the app; people, rides and amounts are made up. A word that is not in the French dictionary yet is written with
 * <New>, a line the server cannot fill today with <Missing>.
 * ?open=refund|bonus|run|bank  &way=row|window  &bank=request|driver
 */
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { Landmark } from "lucide-react";
import { loadLanguage, setLanguage, tr } from "../../src/i18n/core";
import { liveMoney } from "../../src/live/format";
import { Modal } from "../../src/ui/Modal";
import "../../src/styles/fonts/fonts.css";
import "../../src/styles/tokens.css";
import "../../src/styles/dashboard.css";
import "../../src/styles/dispatch.css";
import "../../src/styles/ops.css";
import "../../src/styles/fleet.css";
import "../../src/styles/live.css";
import "./harness.css";
import topbar from "./topbar.png";

await loadLanguage("fr");
setLanguage("fr");

const query = new URLSearchParams(window.location.search);
const open = query.get("open");
const way = query.get("way") ?? "row";
const bank = query.get("bank");
const kr = (major: number) => liveMoney({ amountMinor: major * 100, currency: "SEK" });

const New = ({ children }: { children: ReactNode }) => <span>{children}<em className="tag new">proposition</em></span>;
const Missing = () => <span><em className="tag miss">le serveur ne l’envoie pas</em></span>;
const Line = ({ name, children }: { name: ReactNode; children: ReactNode }) => <div className="line"><dt>{name}</dt><dd>{children}</dd></div>;

type Item = { id: string; title: string; amount?: string; asked: string; about: string; details: () => ReactNode };

const Ride = ({ id, back }: { id: string; back: string }) => (
  <>
    <Line name={tr("Trip")}>{id}</Line>
    <Line name={tr("Route")}>Sergels torg 1, Stockholm → Drottninggatan 5, Uppsala</Line>
    <Line name={tr("Trip price")}>{kr(2900)}</Line>
    <Line name={tr("Payment method")}>{tr("Pay in car")}</Line>
    <Line name={tr("Refunded")}>{back}</Line>
  </>
);
const Earlier = () => <Line name={<New>Demandes précédentes, même personne</New>}><Missing /></Line>;

const PAYOUTS: [string, number, number][] = [["Karim B.", 41, 12400], ["Lina S.", 38, 11050], ["Omar H.", 33, 9800], ["Eva N.", 29, 8300], ["Jonas P.", 24, 6650]];

const ITEMS: Item[] = [
  {
    id: "refund", title: tr("Trip refund"), amount: kr(2500), asked: "Sara · 25 déc. · 09:00", about: "Course T2001 · Prix trop élevé",
    details: () => (
      <>
        <Line name={tr("Reason")}>Prix trop élevé. Le passager a payé le prix d’un van, mais une voiture standard est venue.</Line>
        <Line name={tr("Rider")}>Anna</Line>
        <Ride id="T2001" back={`${kr(300)} · 24 déc.`} />
        <Line name={<New>Qui paie</New>}>{tr("Goodwill: Movera pays")}</Line>
        <Line name={<New>Si vous approuvez</New>}><New>Le passager reçoit {kr(2500)} et choisit où va la somme.</New></Line>
        <Earlier />
      </>
    ),
  },
  {
    id: "bonus", title: tr("Driver bonus on a trip"), amount: kr(2200), asked: "Erik · 25 déc. · 08:20", about: "Course T2002 · Longue attente",
    details: () => (
      <>
        <Line name={tr("Reason")}>Longue attente. Le chauffeur a attendu deux heures sur place.</Line>
        <Line name={tr("Driver")}>Karim</Line>
        <Ride id="T2002" back={tr("None")} />
        <Line name={<New>Qui paie</New>}><New>Movera paie</New></Line>
        <Line name={<New>Si vous approuvez</New>}><New>{kr(2200)} s’ajoutent au gain du chauffeur pour cette course.</New></Line>
        <Earlier />
      </>
    ),
  },
  {
    id: "run", title: tr("Weekly payout run"), amount: kr(48200), asked: "Sara · 24 déc. · 16:05", about: "5 versements · Suède",
    details: () => (
      <>
        <Line name={tr("Reason")}>Semaine contrôlée, les montants sont justes.</Line>
        <Line name={tr("Period")}>14 déc. – 21 déc. · Suède</Line>
        <div className="line wide">
          <dt>{tr("Payouts")} <em className="tag miss">le serveur ne relie pas cette liste à la demande</em></dt>
          <dd><ul className="payouts">{PAYOUTS.map(([name, trips, amount]) => <li key={name}><span>{name}<small>{tr("{0} trips", [trips])}</small></span><b>{kr(amount)}</b></li>)}<li className="sum"><span>{tr("Total")}</span><b>{kr(48200)}</b></li></ul></dd>
        </div>
        <Line name={<New>Qui paie</New>}><New>Movera paie</New></Line>
        <Line name={<New>Si vous approuvez</New>}><New>Les 5 versements peuvent être payés aux chauffeurs.</New></Line>
      </>
    ),
  },
];
if (bank === "request") ITEMS.push({
  id: "bank", title: tr("Release a bank change pause early"), asked: "Erik · 25 déc. · 10:10", about: "Karim · Il a confirmé le nouveau compte",
  details: () => (
    <>
      <Line name={tr("Reason")}>Il a confirmé le nouveau compte au téléphone.</Line>
      <Line name={tr("Driver")}>Karim</Line>
      <Line name={tr("Bank account changed")}>•••• 4821 → •••• 7730 · 24 déc. · 11:30</Line>
      <Line name={tr("Paused until")}>27 déc. · 11:30</Line>
      <Line name={<New>Si vous approuvez</New>}><New>La suspension s’arrête maintenant. Les versements du chauffeur reprennent.</New></Line>
      <Earlier />
    </>
  ),
});

const Buttons = () => <div className="ap-buttons"><button type="button" className="ap-yes">{tr("Approve")}</button><button type="button" className="ap-no">{tr("Reject")}</button></div>;
/** Under the row, the row itself already says who asked, when and how much. */
const Details = ({ item, full = false }: { item: Item; full?: boolean }) => (
  <dl className="details">
    {full && item.amount ? <Line name={tr("Amount")}><b>{item.amount}</b></Line> : null}
    {full ? <Line name={<New>Demandé par</New>}>{item.asked}</Line> : null}
    {item.details()}
  </dl>
);

function Row({ item }: { item: Item }) {
  const here = way === "row" && open === item.id;
  return (
    <li>
      <div className="ap-head"><strong>{item.title}</strong>{item.amount ? <b>{item.amount}</b> : null}</div>
      <p>Demandé par {item.asked}<br />{item.about}</p>
      {here ? <Details item={item} /> : null}
      <Buttons />
    </li>
  );
}

function DriverPage() {
  return (
    <section className="fd-box plain">
      <h3><Landmark size={15} aria-hidden="true" /> {tr("Bank account changed")}</h3>
      <p className="fd-banner red">{tr("Payouts paused until {0}: bank account changed from •••• {1} to •••• {2}.", ["27 déc. 2026, 11:30", "4821", "7730"])}</p>
      <label className="field"><span>{tr("Reason")}</span><input defaultValue="Il a confirmé le nouveau compte" /></label>
      <label className="field"><span>{tr("Your 6-digit code or a recovery code")}</span><input /></label>
      <button type="button" className="dash-btn small ghost">{tr("Release early")}</button>
    </section>
  );
}

function Page() {
  const shown = way === "window" ? ITEMS.find((i) => i.id === open) : undefined;
  const driver = bank === "driver";
  return (
    <>
      {driver ? null : <img className="topbar" src={topbar} alt="" />}
      <main className="ap-page">
        {driver ? <><h1>Karim</h1><DriverPage /></> : (
          <>
            <h1>{tr("Approvals")}</h1>
            <p className="ap-sub">{ITEMS.length} en attente d’un second administrateur</p>
            <ul className="ap-list">{ITEMS.map((item) => <Row key={item.id} item={item} />)}</ul>
          </>
        )}
      </main>
      {shown ? <Modal open title={shown.title} onClose={() => undefined}><Details item={shown} full /><Buttons /></Modal> : null}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<MemoryRouter><Page /></MemoryRouter>);
