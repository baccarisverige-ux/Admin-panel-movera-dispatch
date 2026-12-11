import { useCallback, useEffect, useMemo, useState } from "react";
import { tr } from "../../i18n";
import type { Market } from "../../markets/markets.ts";
import {
  changePromotionBudget, createPromotion, editPromotion, isStaleVersion, listAllPromotions, listCards, promotionRefusalText, promotionStep, uploadCard,
  type Promotion, type PromotionCard, type PromotionsHttp,
} from "../../api/promotions.ts";
import { PromotionForm } from "../promotionForm/PromotionForm.tsx";
import { newPromotionDraft, type PromotionDraft } from "../promotionForm/model.ts";
import { promoCan, type PromoRole } from "../promotionForm/roles.ts";
import { FIXTURE_GROUPS, FIXTURE_USED_CODES } from "../promotionForm/fixtures.ts";
import { PromotionsListView } from "./PromotionsListView.tsx";
import { PromotionActionDialog, type DialogAction } from "./PromotionActionDialog.tsx";
import { PromotionResultsView } from "./PromotionResultsView.tsx";
import { draftOfPromotion, hiddenSteps, inputOfDraft, type ListAction } from "./promotionWire.ts";
import { overlapsOf, overlapsOfRefusal, type PromotionOverlap } from "../../api/promotionOverlap.ts";
import { currentLanguage } from "../../i18n";
import "./promotions.css";

/**
 * Riders › Promotions › Promotions (b4): the list, the form (new and edit), the confirm dialogs and the results of one
 * promotion, for the country chosen at the top. Every write sends the version last read; when someone else changed the
 * promotion in between, the list is read again and the admin is told. `countryOn`: the country switch
 * promotions.enabled (null = could not be read; the server still decides).
 */
type Props = {
  http: PromotionsHttp;
  live: boolean;
  role: PromoRole;
  market: Market;
  countryOn: boolean | null;
  rideTypes: readonly { id: string; name: string }[];
  riders: readonly { id: string; name: string }[];
  cardSrc: (card: PromotionCard) => string;
};
type View = { kind: "list" } | { kind: "form"; promotion: Promotion | null } | { kind: "results"; promotion: Promotion };

export function PromotionsTab({ http, live, role, market, countryOn, rideTypes, riders, cardSrc }: Props) {
  const [promotions, setPromotions] = useState<Promotion[] | null>(null);
  const [cards, setCards] = useState<PromotionCard[]>([]);
  const [view, setView] = useState<View>({ kind: "list" });
  const [dialog, setDialog] = useState<{ action: DialogAction; promotion: Promotion } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  // Owner hard rule (one promotion per rider at a time): the server's last 409 promotion_overlap, read from its details.
  const [serverOverlaps, setServerOverlaps] = useState<PromotionOverlap[]>([]);
  const country = market.id;

  const reload = useCallback(async () => {
    const list = await listAllPromotions(http, country);
    setPromotions(list);
    return list;
  }, [http, country]);
  useEffect(() => {
    let alive = true;
    setPromotions(null);
    setView({ kind: "list" });
    setFailure("");
    listAllPromotions(http, country).then((list) => alive && setPromotions(list)).catch((error) => alive && setFailure(promotionRefusalText(error)));
    listCards(http, true).then((list) => alive && setCards(list)).catch(() => undefined);
    return () => { alive = false; };
  }, [http, country]);

  const rideTypeIds = useMemo(() => rideTypes.map((t) => t.id), [rideTypes]);
  const hidden = useMemo(() => hiddenSteps(live), [live]);
  // The groups API (#437) is not on this branch: on the live server "A group" cannot be chosen; the demo keeps the sample groups.
  const groups = live ? null : FIXTURE_GROUPS;

  /** Runs one write; a refusal is shown in plain words, and a stale version reads the list again. */
  async function run(work: () => Promise<string>, after: () => void) {
    if (busy) return;
    setBusy(true);
    setFailure("");
    setServerOverlaps([]);
    try {
      const done = await work();
      await reload();
      setNotice(done);
      after();
    } catch (error) {
      setFailure(promotionRefusalText(error));
      setServerOverlaps(overlapsOfRefusal(error, promotions ?? [], currentLanguage()) ?? []);
      if (isStaleVersion(error)) {
        const fresh = await reload().catch(() => null);
        setDialog((d) => (d ? { ...d, promotion: fresh?.find((p) => p.promotionId === d.promotion.promotionId) ?? d.promotion } : d));
        setView((v) => (v.kind === "form" && v.promotion ? { kind: "form", promotion: fresh?.find((p) => p.promotionId === v.promotion!.promotionId) ?? v.promotion } : v));
      }
    } finally {
      setBusy(false);
    }
  }
  const saveOf = (draft: PromotionDraft, base: Promotion | null) => {
    const input = inputOfDraft(draft, market, { base, rideTypeIds, keepHome: hidden.includes("home") });
    return base ? editPromotion(http, base.promotionId, base.version, input) : createPromotion(http, input);
  };
  const toList = () => { setView({ kind: "list" }); setDialog(null); setServerOverlaps([]); };
  /** The fast preview of the overlap rule from the list (the server decides in the end). */
  const previewOf = (draft: PromotionDraft, base: Promotion | null) => (!draft.dates.start || !draft.dates.end) ? [] : overlapsOf({ ...inputOfDraft(draft, market, { base, rideTypeIds, keepHome: hidden.includes("home") }), promotionId: base?.promotionId ?? null }, promotions ?? [], currentLanguage());
  const openPromotion = (promotionId: string) => {
    const found = promotions?.find((p) => p.promotionId === promotionId);
    if (found) { setDialog(null); setFailure(""); setServerOverlaps([]); setView({ kind: "form", promotion: found }); }
  };

  function onAction(action: ListAction, promotion: Promotion) {
    setFailure("");
    setNotice("");
    setServerOverlaps([]);
    if (action === "edit") setView({ kind: "form", promotion });
    else if (action === "results") setView({ kind: "results", promotion });
    else setDialog({ action, promotion });
  }
  function confirm(budgetMinor?: number) {
    if (!dialog) return;
    const { action, promotion } = dialog;
    void run(async () => {
      if (action === "budget") {
        await changePromotionBudget(http, promotion.promotionId, promotion.version, budgetMinor!);
        return tr("Budget saved.");
      }
      await promotionStep(http, promotion.promotionId, action, promotion.version);
      return action === "start" ? tr("Promotion started.") : action === "pause" ? tr("Promotion paused.") : tr("Promotion ended.");
    }, toList);
  }

  if (!promotions) return <p role={failure ? "alert" : "status"}>{failure || tr("Loading…")}</p>;
  if (view.kind === "results") return <PromotionResultsView http={http} promotion={view.promotion} onClose={toList} />;
  if (view.kind === "form") {
    const base = view.promotion;
    return (
      <PromotionForm
        key={`${base?.promotionId ?? "new"}-${base?.version ?? 0}`}
        market={market}
        initial={base ? draftOfPromotion(base, rideTypeIds) : { ...newPromotionDraft(country), who: { kind: "picked", riderIds: [] } }}
        role={role}
        countryOn={countryOn !== false}
        usedCodes={FIXTURE_USED_CODES}
        status={base?.status ?? "draft"}
        hidden={hidden}
        rideTypes={rideTypes}
        groups={groups}
        riders={riders}
        cards={{ cards, src: cardSrc, upload: (file, fields) => uploadCard(http, file, fields, file.name), onUploaded: (card) => setCards((list) => [...list, card]) }}
        busy={busy}
        failure={failure}
        onClose={toList}
        overlapsOf={(draft) => previewOf(draft, base)}
        serverOverlaps={serverOverlaps}
        onOpenPromotion={openPromotion}
        onSaveDraft={(draft) => void run(async () => { await saveOf(draft, base); return tr("Saved."); }, toList)}
        onStart={(draft) => void run(async () => {
          const saved = await saveOf(draft, base);
          // Saved first, so a refused Start leaves the draft with the admin's changes; the form reopens on the saved version.
          setView({ kind: "form", promotion: saved });
          await promotionStep(http, saved.promotionId, "start", saved.version);
          return tr("Promotion started.");
        }, toList)}
      />
    );
  }
  return (
    <section className="pf-card" data-testid="promotions-tab">
      <div className="pm-head">
        <h2>{tr("Promotions")} · {market.name}</h2>
        {promoCan(role, "saveDraft") ? <button data-command="admin.riders.promoCreate" type="button" className="pf-button primary" onClick={() => { setFailure(""); setNotice(""); setView({ kind: "form", promotion: null }); }}>{tr("New promotion")}</button> : null}
      </div>
      {countryOn === false ? <p className="pf-badge pm-off" data-testid="promotions-country-off">{tr("Promotions are off in {0}. No rider sees or gets any promotion. You can prepare drafts. Turn them on in Settings › Promotions in this country.", [market.name])}</p> : null}
      <p className="pf-note">{tr("Movera pays the discount. Riders pay in the car; the driver earns the full price.")}</p>
      <p role="status" className="pf-hint">{notice}</p>
      {failure && !dialog ? <p className="pf-error" role="alert">{failure}</p> : null}
      <PromotionsListView promotions={promotions} role={role} onAction={onAction} />
      {dialog ? <PromotionActionDialog key={`${dialog.action}-${dialog.promotion.promotionId}-${dialog.promotion.version}`} action={dialog.action} promotion={dialog.promotion} countryName={market.name} busy={busy} failure={failure} onClose={() => { setDialog(null); setFailure(""); setServerOverlaps([]); }} onConfirm={confirm}
        overlaps={dialog.action === "start" ? (serverOverlaps.length ? serverOverlaps : overlapsOf(dialog.promotion, promotions, currentLanguage())) : []} riders={riders} onOpenPromotion={openPromotion} /> : null}
    </section>
  );
}
