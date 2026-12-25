/**
 * PICTURE ONLY: the details of a request on the proposed Approvals page (rows as in e8f4cc1). Nothing here is linked into
 * the app; people, rides and amounts are made up. P = a word that is not in the French dictionary yet, M = the server
 * cannot give it to every approver today; the legend under the page says so.
 * ?open=refund|bonus|run|adjust  &way=row|window  &money=add  &page=sentences
 * ?page=history  &open=done (a finished row opened)  &clean=1 (no P / M marks, no legend)
 */
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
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
const adding = query.get("money") === "add";
const kr = (major: number) => liveMoney({ amountMinor: major * 100, currency: "SEK" });

const clean = query.get("clean") === "1";
const P = () => (clean ? null : <em className="tag new">P</em>);
const M = () => (clean ? null : <em className="tag miss">M</em>);
const New = ({ children }: { children: ReactNode }) => <span>{children} <P /></span>;
const Mis = ({ children }: { children: ReactNode }) => <span>{children} <M /></span>;
const Line = ({ name, children }: { name: ReactNode; children: ReactNode }) => <div className="line"><dt>{name}</dt><dd>{children}</dd></div>;

type Item = { id: string; title: string; amount?: string; asked: string; about: string; details: () => ReactNode };

const Ride = ({ id, back }: { id: string; back: string }) => (
  <>
    <Line name={tr("Trip")}>{id}</Line>
    <Line name={tr("Route")}><Mis>Sergels torg 1, Stockholm → Drottninggatan 5, Uppsala</Mis></Line>
    <Line name={tr("Trip price")}><Mis>{kr(2900)}</Mis></Line>
    <Line name={tr("Payment method")}><Mis>{tr("Pay in car")}</Mis></Line>
    <Line name={tr("Refunded")}><Mis>{back}</Mis></Line>
  </>
);
const Earlier = () => <Line name={<New>Demandes précédentes, même personne</New>}><M /></Line>;

/** One proposed sentence per kind of request that can wait today (server main 2ae0a5f). */
const SENTENCES: [string, string][] = [
  [tr("Trip refund"), `Le passager est remboursé de ${kr(2500)}. Payé à bord : il choisit où va la somme. Payé par carte : elle retourne sur la carte.`],
  [tr("Refund paid by hand"), "Le remboursement est noté comme payé. L’argent a déjà été envoyé à la main."],
  [tr("Fee card refund"), "Les frais sont remboursés sur la carte du passager."],
  [tr("Rider wallet credit"), `${kr(3000)} s’ajoutent au portefeuille du passager. Il en est informé.`],
  [tr("Payout made by hand"), "Un versement est créé pour le chauffeur avec ce montant."],
  [tr("Weekly payout run"), "Les 5 versements peuvent être payés aux chauffeurs. Si la liste a changé depuis la demande, rien n’est payé et la demande est refusée."],
  [tr("Payout adjustment"), `${kr(2500)} sont ajoutés au prochain versement du chauffeur, ou en sont retirés.`],
  [tr("Driver pay change"), "Le gain du chauffeur pour cette course change. Le prix du passager ne change pas."],
  [tr("Trip change (driver pay)"), "Le gain du chauffeur pour cette course change. Le prix du passager ne change pas."],
  [tr("Driver bonus on a trip"), `${kr(2200)} s’ajoutent au gain du chauffeur pour cette course.`],
  [tr("No-show reversal"), "Les frais sont rendus au passager et la course passe à 0 kr."],
];

const PAYOUTS: [string, number, number][] = [["Karim B.", 41, 12400], ["Lina S.", 38, 11050], ["Omar H.", 33, 9800], ["Eva N.", 29, 8300], ["Jonas P.", 24, 6650]];

const ITEMS: Item[] = [
  {
    id: "refund", title: tr("Trip refund"), amount: kr(2500), asked: "Sara · 25 déc. · 09:00", about: "Course T2001 · Prix trop élevé",
    details: () => (
      <>
        <Line name={tr("Reason")}>Prix trop élevé. Le passager a payé le prix d’un van, mais une voiture standard est venue.</Line>
        <Line name={tr("Rider")}><Mis>Anna</Mis></Line>
        <Ride id="T2001" back={`${kr(300)} · 24 déc.`} />
        <Line name={<New>Qui paie</New>}>{tr("Goodwill: Movera pays")}</Line>
        <Line name={<New>Si vous approuvez</New>}><New>Le passager est remboursé de {kr(2500)}. Il choisit où va la somme.</New></Line>
        <Earlier />
      </>
    ),
  },
  {
    id: "bonus", title: tr("Driver bonus on a trip"), amount: kr(2200), asked: "Erik · 25 déc. · 08:20", about: "Course T2002",
    details: () => (
      <>
        <Line name={tr("Reason")}>{null}</Line>
        <Line name={tr("Driver")}><Mis>Karim</Mis></Line>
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
          <dt>{tr("Payouts")} <M /></dt>
          <dd><ul className="payouts">{PAYOUTS.map(([name, trips, amount]) => <li key={name}><span>{name}<small>{tr("{0} trips", [trips])}</small></span><b>{kr(amount)}</b></li>)}<li className="sum"><span>{tr("Total")}</span><b>{kr(48200)}</b></li></ul></dd>
        </div>
        <Line name={<New>Qui paie</New>}><New>Movera paie</New></Line>
        <Line name={<New>Si vous approuvez</New>}><New>Les 5 versements peuvent être payés aux chauffeurs. Si la liste a changé depuis la demande, rien n’est payé et la demande est refusée.</New></Line>
      </>
    ),
  },
  {
    id: "adjust", title: tr("Payout adjustment"), amount: adding ? `+${kr(2500)}` : `−${kr(2500)}`, asked: "Erik · 25 déc. · 10:10", about: adding ? "Karim · Erreur dans le versement" : "Karim · Montant versé deux fois",
    details: () => (
      <>
        <Line name={tr("Add or take")}>{adding ? tr("Add money (+)") : tr("Take money (−)")} · {tr("Correction")}</Line>
        <Line name={tr("Reason")}>{adding ? "Erreur dans le versement. Une course de la semaine dernière n’a pas été comptée." : "Montant versé deux fois la semaine dernière."}</Line>
        <Line name={tr("Driver")}><Mis>Karim</Mis></Line>
        <Line name={<New>Qui paie</New>}>{adding ? <New>Movera paie</New> : <New>Le chauffeur paie</New>}</Line>
        <Line name={<New>Si vous approuvez</New>}><New>{kr(2500)} sont {adding ? "ajoutés au" : "retirés du"} prochain versement du chauffeur.</New></Line>
        <Earlier />
      </>
    ),
  },
];

const Buttons = () => <div className="ap-buttons"><button type="button" className="ap-yes">{tr("Approve")}</button><button type="button" className="ap-no">{tr("Reject")}</button></div>;
/** Under the row, the row itself already says who asked, when and how much. */
const Details = ({ item, full = false }: { item: Item; full?: boolean }) => (
  <dl className="details">
    {full && item.amount ? <Line name={tr("Amount")}><b>{item.amount}</b></Line> : null}
    {full ? <Line name={<New>Demandé par</New>}><Mis>{item.asked}</Mis></Line> : null}
    {item.details()}
  </dl>
);

/** On the history page both lists carry the sign: + = the person gets the money, − = it is taken. */
const signed = (amount: string) => (query.get("page") === "history" && !/^[+−]/.test(amount) ? `+${amount}` : amount);

function Row({ item }: { item: Item }) {
  const here = way === "row" && open === item.id;
  return (
    <li>
      <div className="ap-head"><strong>{item.title}</strong>{item.amount ? <b>{signed(item.amount)}</b> : null}</div>
      <p>Demandé par {item.asked}<br />{item.about}</p>
      {here ? <Details item={item} /> : null}
      <Buttons />
    </li>
  );
}

const Legend = () => (clean ? null : (
  <aside className="legend">
    <p><P /> proposition : un mot nouveau.</p>
    <p><M /> manque aujourd’hui : le serveur ne peut pas donner cette ligne à chaque personne qui approuve.</p>
    <p>Cette légende et ces marques ne font pas partie de la page. Personnes et montants inventés.</p>
  </aside>
));

/** Finished requests, newest decision first. + = the person gets the money, − = it is taken, as on the waiting row "Ajustement". */
type Done = { id: string; title: string; amount: string; asked: [string, string]; end: "yes" | "no" | "expired"; by: [string, string]; why?: string };
const DONE: Done[] = [
  { id: "d1", title: tr("Payout adjustment"), amount: `−${kr(2300)}`, asked: ["Erik", "25 déc. · 07:55"], end: "yes", by: ["Sara", "25 déc. · 08:10"] },
  { id: "late", title: tr("Payout made by hand"), amount: `+${kr(2400)}`, asked: ["Erik", "23 déc. · 21:15"], end: "expired", by: ["", "24 déc. · 21:15"] },
  // Run at once by the admin with his own code: the same name twice.
  { id: "own", title: tr("Trip refund"), amount: `+${kr(2100)}`, asked: ["Sara", "24 déc. · 18:30"], end: "yes", by: ["Sara", "24 déc. · 18:30"] },
  { id: "d2", title: tr("Rider wallet credit"), amount: `+${kr(3000)}`, asked: ["Sara", "24 déc. · 16:05"], end: "yes", by: ["Erik", "24 déc. · 17:10"] },
  { id: "done", title: tr("Trip refund"), amount: `+${kr(2600)}`, asked: ["Sara", "24 déc. · 11:30"], end: "no", by: ["Erik", "24 déc. · 12:05"], why: "Le prix est juste : le passager a ajouté un arrêt pendant la course." },
  { id: "d4", title: tr("Driver bonus on a trip"), amount: `+${kr(2200)}`, asked: ["Erik", "23 déc. · 19:40"], end: "yes", by: ["Lena", "23 déc. · 20:02"] },
  { id: "d5", title: tr("Weekly payout run"), amount: `+${kr(45900)}`, asked: ["Sara", "21 déc. · 09:15"], end: "yes", by: ["Erik", "21 déc. · 09:40"] },
];
const decided = (done: Done) => `${done.end === "yes" ? tr("Approved by {0}", [done.by[0]]) : done.end === "no" ? `Refusé par ${done.by[0]}` : tr("Expired")} · ${done.by[1]}`;

const History = () => (
  <section className="ap-history">
    <h2>{tr("History")}</h2>
    <ul className="ap-list">
      {DONE.map((done) => (
        <li key={done.id}>
          <div className="ap-head"><strong>{done.title}</strong><b>{done.amount}</b></div>
          <p>{tr("Asked by {0} · {1}{2}", [done.asked[0], done.asked[1], ""])}<br />{decided(done)}</p>
          {done.why ? <p className="ink">{done.why}</p> : null}
        </li>
      ))}
    </ul>
    <button type="button" className="ap-more">{tr("Load more")}</button>
  </section>
);

/** The window of the refused refund: the lines of 2-refund-B-window, then the decision; no buttons. */
const DoneWindow = ({ done }: { done: Done }) => (
  <Modal open title={done.title} onClose={() => undefined}>
    <dl className="details">
      <Line name={tr("Amount")}><b>{done.amount}</b></Line>
      <Line name="Demandé par">{done.asked.join(" · ")}</Line>
      <Line name={tr("Reason")}>Prix trop élevé. Le passager dit que le prix a changé pendant la course.</Line>
      <Line name={tr("Rider")}>Anna</Line>
      <Ride id="T1987" back={tr("None")} />
      <Line name="Qui paie">{tr("Goodwill: Movera pays")}</Line>
      <Line name="Demandes précédentes, même personne">+{kr(2300)} · 12 déc. · {tr("Approved")}<br />+{kr(2200)} · 3 déc. · {tr("Rejected")}</Line>
      <Line name="Refusé par">{done.by.join(" · ")}</Line>
      <Line name="Motif du refus">{done.why}</Line>
    </dl>
  </Modal>
);

function Page() {
  if (query.get("page") === "sentences") return (
    <main className="ap-page">
      <h1><New>Si vous approuvez</New></h1>
      <p className="ap-sub">Une phrase proposée par demande</p>
      <ul className="ap-list">{SENTENCES.map(([title, text]) => <li key={title}><div className="ap-head"><strong>{title}</strong></div><p className="ink">{text} <P /></p></li>)}</ul>
      <Legend />
    </main>
  );
  const history = query.get("page") === "history";
  const shown = way === "window" ? ITEMS.find((i) => i.id === open) : undefined;
  return (
    <>
      <img className="topbar" src={topbar} alt="" />
      <main className="ap-page">
        <h1>{tr("Approvals")}</h1>
        <p className="ap-sub">{ITEMS.length} en attente d’un second administrateur</p>
        <ul className="ap-list">{ITEMS.map((item) => <Row key={item.id} item={item} />)}</ul>
        {history ? <History /> : null}
      </main>
      {shown ? <Modal open title={shown.title} onClose={() => undefined}><Details item={shown} full /><Buttons /></Modal> : null}
      {history && open === "done" ? <DoneWindow done={DONE.find((done) => done.id === "done")!} /> : null}
      {open ? <Legend /> : null}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<MemoryRouter><Page /></MemoryRouter>);
