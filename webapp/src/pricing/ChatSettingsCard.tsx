import { MessagesSquare, Plus, Trash2 } from "lucide-react";
import {
  CHAT_FIELDS,
  AWAY_PUSH_LABEL,
  CHAT_LANGS,
  CHAT_RANGES,
  QUICK_REPLIES_MAX,
  QUICK_REPLY_TEXT_MAX,
  AUTO_ARRIVED_TEXT_MAX,
  chatAutoOpenText,
  newQuickReply,
  optionalQuickReplies,
  type ChatLang,
  type ChatSettings,
  type ChatSide,
  type ChatText,
} from "../config/chatSettings";
import { NumberField } from "./NumberField";
import { tr, trn } from "../i18n";
import { currentLanguage } from "../i18n/core";
import { SettingInfo } from "../ui/SettingInfo";

/**
 * v0.18.56 §78 (G9 part 2, owner Q79–Q85 2026-11-10, rule 16): Admin › Pricing › Tips & limits per country › Chat
 * (CountryRules.chat). Saved with Save tips & limits like Calls; the apps get it through GET /trips/{tripId}/messages/options.
 */
/** The admin's own language for an optional entry's button; English for any other admin language. */
const chatLangOf = (lang: string): ChatLang => (lang === "sv" || lang === "fr" ? lang : "en");

const LANG_LABEL: Record<ChatLang, string> = { sv: "Svenska", fr: "Français", en: "English" };

type Props = { shown: ChatSettings; saved: ChatSettings; canEdit: boolean; onChange: (chat: ChatSettings) => void };

function Toggle({ label, testId, on, disabled, onChange, info }: { label: string; testId: string; on: boolean; disabled: boolean; onChange: (on: boolean) => void; info?: string }) {
  return (
    <span className="setting-info-line">
    <label className="mini-switch">
      {/* info-skip: the switch itself; each use passes its info id */}
      <input type="checkbox" aria-label={label} data-testid={testId} checked={on} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden="true"><i /></span>
      {label}: {on ? tr("On") : tr("Off")}
    </label>
    {info ? <SettingInfo id={info} label={label} /> : null}
    </span>
  );
}

function Texts({ label, text, max, disabled, testId, onChange, info }: { label: string; text: ChatText; max: number; disabled: boolean; testId: string; onChange: (text: ChatText) => void; info?: string }) {
  return (
    <div className="rd-form-grid" role="group" aria-label={label}>
      {info ? <SettingInfo id={info} label={label} /> : null}
      {CHAT_LANGS.map((lang) => (
        <label key={lang} className="field"><span>{LANG_LABEL[lang]}</span>
          {/* info-skip: one language of the text; the group's i explains it */}
          <input aria-label={`${label} (${LANG_LABEL[lang]})`} data-testid={`${testId}-${lang}`} value={text[lang]} maxLength={max} disabled={disabled} onChange={(event) => onChange({ ...text, [lang]: event.target.value })} />
        </label>
      ))}
    </div>
  );
}

export function ChatSettingsCard({ shown, saved, canEdit, onChange }: Props) {
  const set = (patch: Partial<ChatSettings>) => onChange({ ...shown, ...patch });
  const setSide = (side: ChatSide, list: ChatSettings["quickReplies"][ChatSide]) => set({ quickReplies: { ...shown.quickReplies, [side]: list } });
  return (
    <div id="extras-chat" className="cx-anchor">
      <div className="fee-card" data-testid="chat-settings">
        <div>
          <strong>{trn("{0} Chat", <MessagesSquare size={14} aria-hidden="true" />)}</strong>
          <small>{tr("The trip chat between rider and driver in this country. Nobody sees a phone number. Messages of a trip with a safety case stay with the case.")}</small>
        </div>
        {CHAT_FIELDS.map((field) => (
          <label key={field.key} className="field"><span>{tr(field.label)}</span><NumberField info={`tips.chat.${field.key}`} label={tr(field.label)} value={shown[field.key]} step={1} min={CHAT_RANGES[field.key][0]} max={CHAT_RANGES[field.key][1]} disabled={!canEdit} changed={shown[field.key] !== saved[field.key]} onChange={(value) => set({ [field.key]: value })} /></label>
        ))}
        <Toggle info="tips.chat.sound" label={tr("Sound on a new message")} testId="chat-sound" on={shown.sound} disabled={!canEdit} onChange={(sound) => set({ sound })} />
        <label className="check-row">{tr("Folded trip sheet opens by itself")}{" "}
          <select data-testid="chat-sheet-auto-open" value={shown.sheetAutoOpen} disabled={!canEdit} onChange={(event) => set({ sheetAutoOpen: event.target.value === "off" ? "off" : "new_message" })}>
            <option value="new_message">{chatAutoOpenText("new_message")}</option>
            <option value="off">{chatAutoOpenText("off")}</option>
          </select><SettingInfo id="tips.chat.sheetAutoOpen" />
        </label>
        <Toggle info="tips.chat.readAloudDefault" label={tr("Read new messages aloud (driver, start value)")} testId="chat-read-aloud" on={shown.readAloudDefault} disabled={!canEdit} onChange={(readAloudDefault) => set({ readAloudDefault })} />
        <Toggle info="tips.chat.translation" label={tr("Translate link under messages")} testId="chat-translation" on={shown.translation} disabled={!canEdit} onChange={(translation) => set({ translation })} />
        <small className="dx-note">{tr("The link translates into the reader's own app language, with \"See original\" under a translated message. Until a translation service is set on the server the apps show \"Translation coming soon\".")}</small>
        <Toggle info="tips.chat.autoTranslate" label={tr("Translate messages automatically")} testId="chat-auto-translate" on={shown.translation && shown.autoTranslate} disabled={!canEdit || !shown.translation} onChange={(autoTranslate) => set({ autoTranslate })} />
        <small className="dx-note">{tr("Messages arrive translated into the receiver's language. \"See original\" shows the text as it was written.")}</small>
        {/* Q41 (contract 0.18.246 chat.awayPush): off for both. Decision 122 repair: the server has no push yet and refuses On
            (awayPushNotBuilt.ts), so both are locked, say so, and the save never sends them (configDocs.ts countryRulesOf). */}
        <Toggle info="tips.chat.awayPush" label={tr(AWAY_PUSH_LABEL.driver)} testId="chat-away-push-driver" on={false} disabled={true} onChange={() => undefined} />
        <Toggle info="tips.chat.awayPush" label={tr(AWAY_PUSH_LABEL.rider)} testId="chat-away-push-rider" on={false} disabled={true} onChange={() => undefined} />
        <small className="dx-note" data-testid="chat-away-push-soon">{tr("Coming soon")}</small>
        <Toggle info="tips.chat.quickRepliesOn" label={tr("Quick replies")} testId="chat-quick-replies-on" on={shown.quickRepliesOn} disabled={!canEdit} onChange={(quickRepliesOn) => set({ quickRepliesOn })} />
        {(["driver", "rider"] as const).map((side) => {
          const list = shown.quickReplies[side];
          const title = side === "driver" ? tr("Quick replies the driver sees") : tr("Quick replies the rider sees");
          return (
            <section key={side} className="cx-list" aria-label={title} data-testid={`chat-quick-replies-${side}`}>
              <strong>{title}<SettingInfo id="tips.chat.quickReplies" label={title} /></strong>
              <small>{tr("Up to {0} replies, each 1 to {1} characters in every language. A tap sends it in the reader's language.", [QUICK_REPLIES_MAX, QUICK_REPLY_TEXT_MAX])}</small>
              <ol>
                {list.map((item, index) => (
                  <li key={index}>
                    {/* info-skip: the id of one quick reply; the list title i explains it */}
                    <label className="field"><span>{tr("Id")}</span><input aria-label={tr("Quick reply {0} id", [index + 1])} value={item.id} disabled={!canEdit || !shown.quickRepliesOn} onChange={(event) => setSide(side, list.map((old, i) => (i === index ? { ...old, id: event.target.value.trim() } : old)))} /></label>
                    {/* info-skip: the text of one quick reply; the list title i explains it */}
                    <Texts label={tr("Quick reply {0}", [index + 1])} testId={`chat-qr-${side}-${index}`} text={item.text} max={QUICK_REPLY_TEXT_MAX} disabled={!canEdit || !shown.quickRepliesOn} onChange={(text) => setSide(side, list.map((old, i) => (i === index ? { ...old, text } : old)))} />
                    <button type="button" data-command="admin.pricing.edit" className="dash-btn ghost small" aria-label={tr("Remove quick reply {0}", [index + 1])} disabled={!canEdit || !shown.quickRepliesOn} onClick={() => setSide(side, list.filter((_, i) => i !== index))}><Trash2 size={13} aria-hidden="true" /></button>
                  </li>
                ))}
              </ol>
              <button type="button" data-command="admin.pricing.edit" className="dash-btn small" data-testid={`chat-qr-add-${side}`} disabled={!canEdit || !shown.quickRepliesOn || list.length >= QUICK_REPLIES_MAX} onClick={() => setSide(side, [...list, newQuickReply(list)])}>{trn("{0} Add quick reply", <Plus size={13} aria-hidden="true" />)}</button>
              {/* v0.18.265: an optional entry of the contract (e.g. "I'm here, outside"), added as an ordinary entry. */}
              {optionalQuickReplies(side, list).map((item) => (
                <button key={item.id} type="button" data-command="admin.pricing.edit" className="dash-btn ghost small" data-testid={`chat-qr-add-${side}-${item.id}`} disabled={!canEdit || !shown.quickRepliesOn} onClick={() => setSide(side, [...list, item])}>{trn("{0} Add \"{1}\"", <Plus size={13} aria-hidden="true" />, item.text[chatLangOf(currentLanguage())])}</button>
              ))}
            </section>
          );
        })}
        <Toggle info="tips.chat.autoArrived" label={tr("Automatic \"I've arrived\" message")} testId="chat-auto-arrived" on={shown.autoArrived.on} disabled={!canEdit} onChange={(on) => set({ autoArrived: { ...shown.autoArrived, on } })} />
        <small className="dx-note">{tr("When the driver arrives (tap or automatic), the rider gets this message once, in the rider's app language.")}</small>
        <Texts info="tips.chat.autoArrivedText" label={tr("\"I've arrived\" text")} testId="chat-auto-arrived-text" text={shown.autoArrived.text} max={AUTO_ARRIVED_TEXT_MAX} disabled={!canEdit || !shown.autoArrived.on} onChange={(text) => set({ autoArrived: { ...shown.autoArrived, text } })} />
      </div>
    </div>
  );
}
