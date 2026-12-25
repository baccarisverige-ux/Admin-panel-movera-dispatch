import { useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { currentLanguage, tr } from "../../i18n";
import { ErrorLine } from "../../live/ui";
import { draftKey, draftOf, draftSaved, setDraft, subscribeDrafts } from "./drafts";
import {
  AutoMessagesConflict, FREE_AFTER_PRESETS, FREE_LIMITS, MESSAGES_MAX, MESSAGE_LANGS, REOPENED, REOPENED_MESSAGE, SECTIONS, TEXT_MAX, WAIT_LIMITS, isAdded, isReopened, isTimed, issueOf, minutesOf, newMessage, sameValue, saveBody, timeOf, withWhen,
  type AutoMessage, type AutoMessagesAdapter, type AutoMessagesValue, type Country, type Issue, type Limits, type MessageLang, type Time, type Unit, type When,
} from "./model";
import { LANG_NAMES, say, timeText, whenText } from "./texts";
import "./autoMessages.css";

type Props = {
  country: Country;
  adapter: AutoMessagesAdapter;
  /** Unsaved changes belong to this admin. */
  adminId: string;
  /** May change the messages (settings.edit). */
  editable: boolean;
  /** Only a Super admin may change after how long a chat is freed. */
  isSuper: boolean;
};

/** Admin > Support > Settings: "Automatic messages" (owner 2026-12-22, picture job-19-admin-automatic-messages.png). */
export function AutoMessages(props: Props) {
  return <AutoMessagesPanel key={draftKey(props.adminId, props.country)} {...props} />;
}

function AutoMessagesPanel({ country, adapter, adminId, editable, isSuper }: Props) {
  const queryClient = useQueryClient();
  // Under the key of the other support settings: a save there reads this again too, so its new rev is known here.
  const settingsKey = ["live", "supportSettings", country];
  const queryKey = [...settingsKey, "autoMessages"];
  const loaded = useQuery({ queryKey, queryFn: () => adapter.load(country) });
  const key = draftKey(adminId, country);
  const draft = useSyncExternalStore(subscribeDrafts, () => draftOf(key));
  const [lang, setLang] = useState<MessageLang>(currentLanguage());
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [undone, setUndone] = useState(0);

  const saved = loaded.data;
  if (loaded.isLoading) return <p className="state-line">{say("loading")}</p>;
  if (!saved) return <ErrorLine error={loaded.error} onRetry={() => void loaded.refetch()} />;
  const value: AutoMessagesValue = draft ?? saved;
  const issue = tried ? issueOf(value) : null;

  const change = (next: Partial<AutoMessagesValue>) => {
    const changed = { messages: value.messages, autoFreeMinutes: value.autoFreeMinutes, ...next, rev: draft?.rev ?? saved.rev };
    setNotice("");
    setDraft(key, sameValue(changed, saved) && changed.rev === saved.rev ? undefined : changed);
  };
  const changeMessage = (id: string, next: (message: AutoMessage) => AutoMessage) => change({ messages: value.messages.map((item) => (item.id === id ? next(item) : item)) });

  function undo() {
    setDraft(key, undefined);
    setError(null);
    setNotice("");
    setTried(false);
    setUndone((count) => count + 1);
    void loaded.refetch();
  }

  async function save() {
    setNotice("");
    setError(null);
    if (!draft) return setNotice(say("nothing"));
    const found = issueOf(draft);
    setTried(true);
    if (found) {
      if (found.kind === "text") setLang(found.lang);
      return;
    }
    setBusy(true);
    try {
      const next = await adapter.save(saveBody(country, draft.rev, draft, isSuper));
      queryClient.setQueryData(queryKey, next);
      draftSaved(key, draft, next.rev);
      void queryClient.invalidateQueries({ queryKey: settingsKey });
      setTried(false);
      setNotice(say("saved"));
    } catch (failure) {
      setError(failure instanceof AutoMessagesConflict ? new Error(say("conflict")) : failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel am-panel" data-testid="auto-messages" aria-labelledby="am-heading">
      <header className="am-top">
        <div>
          <h3 id="am-heading">{say("heading")}</h3>
          <p className="am-intro">{say("intro")}</p>
        </div>
        <div className="am-langs" role="group" aria-label={say("languages")}>
          {MESSAGE_LANGS.map((code) => (
            <button key={code} type="button" data-command="admin.ticket.view" lang={code} aria-pressed={code === lang} onClick={() => setLang(code)}>{LANG_NAMES[code]}</button>
          ))}
        </div>
      </header>
      {!editable ? <p className="dx-readonly">{say("readOnly")}</p> : null}
      <fieldset className="am-fields" disabled={!editable || busy}>
        {SECTIONS.map((section) => (
          <div key={section.id} className="am-section" role="group" aria-labelledby={`am-${section.id}`}>
            <h4 id={`am-${section.id}`}>{say(section.id)}</h4>
            {value.messages.filter((message) => (section.whens as readonly When[]).includes(message.when)).map((message) => (
              <MessageBox
                key={message.id}
                message={message}
                lang={lang}
                whens={section.whens}
                added={isAdded(message)}
                editable={editable}
                onChange={(next) => changeMessage(message.id, next)}
                onRemove={() => change({ messages: value.messages.filter((item) => item.id !== message.id) })}
              />
            ))}
            {section.id === "end" ? value.messages.filter(isReopened).map((message) => <MessageBox key={message.id} message={message} lang={lang} whens={[REOPENED]} added editable={editable} onChange={(next) => changeMessage(message.id, next)} onRemove={() => change({ messages: value.messages.filter((item) => item.id !== message.id) })} />) : null}
            {section.id === "end" && !value.messages.some(isReopened) ? (
              <div className="am-box" data-when={REOPENED} data-testid="am-reopened-off">
                <div className="am-box-head"><b>{say(REOPENED)}</b><span className="am-box-tools">{tr("Off")}</span></div>
                {editable && value.messages.length < MESSAGES_MAX ? <button type="button" className="am-add" data-command="admin.ticket.view" onClick={() => change({ messages: [...value.messages, REOPENED_MESSAGE] })}>+ {say("add")}</button> : null}
              </div>
            ) : null}
            {editable && value.messages.length >= MESSAGES_MAX ? <p className="am-intro">{say("full", { n: String(MESSAGES_MAX) })}</p> : null}
            {editable && value.messages.length < MESSAGES_MAX ? <button type="button" className="am-add" data-command="admin.ticket.view" onClick={() => change({ messages: [...value.messages, newMessage(`new-${Date.now().toString(36)}-${value.messages.length}`, section.whens[0])] })}>+ {say("add")}</button> : null}
          </div>
        ))}
        <FreeAfter key={undone} minutes={value.autoFreeMinutes} locked={!isSuper || !editable} onChange={(autoFreeMinutes) => change({ autoFreeMinutes })} />
      </fieldset>
      {issue ? <p className="error-line" role="alert">{issueText(issue)}</p> : null}
      {error ? <ErrorLine error={error} /> : null}
      {editable ? (
        <footer className="am-foot">
          <span role="status">{draft ? say("unsaved") : notice}</span>
          {draft ? <button type="button" className="am-undo" data-command="admin.ticket.view" disabled={busy} onClick={undo}>{say("undo")}</button> : null}
          <button type="button" className="am-save" data-command="admin.ticket.settings" disabled={busy} onClick={() => void save()}>{say("save")}</button>
        </footer>
      ) : null}
    </section>
  );
}

function issueText(issue: Issue): string {
  if (issue.kind === "free") return say("badFree", { message: say("free") });
  const message = whenText(issue.message.when, issue.message.minutes);
  if (issue.kind === "text") return say("missingText", { language: LANG_NAMES[issue.lang], message });
  return issue.kind === "name" ? say("noName", { placeholder: "{name}", message }) : say("badTime", { message });
}

function MessageBox({ message, lang, whens, added, editable, onChange, onRemove }: {
  message: AutoMessage; lang: MessageLang; whens: readonly When[]; added: boolean; editable: boolean;
  onChange: (next: (message: AutoMessage) => AutoMessage) => void; onRemove: () => void;
}) {
  const heading = whenText(message.when, message.minutes);
  const text = message.text[lang];
  return (
    <div className="am-box" role="group" aria-label={heading} data-when={message.when}>
      <div className="am-box-head">
        {added && editable && whens.length > 1 ? (
          <select className="am-when" aria-label={say("whenChoice")} value={message.when} onChange={(event) => { const when = event.target.value as When; onChange((item) => withWhen(item, when)); }}>
            {whens.map((when) => <option key={when} value={when}>{when === "support_silent" || when === "person_silent" ? say(`${when}_choice`) : say(when)}</option>)}
          </select>
        ) : <b>{heading}</b>}
        <span className="am-box-tools">
          {isTimed(message.when) ? <TimeField of={heading} limits={WAIT_LIMITS} minutes={message.minutes} readOnly={!editable} onChange={(minutes) => onChange((item) => ({ ...item, minutes }))} /> : null}
          <input className="am-switch" type="checkbox" role="switch" aria-label={heading} checked={message.on} onChange={(event) => { const on = event.target.checked; onChange((item) => ({ ...item, on })); }} />
        </span>
      </div>
      <textarea
        aria-label={`${heading} (${LANG_NAMES[lang]})`} lang={lang} rows={Math.max(1, Math.ceil(text.length / 110))} maxLength={TEXT_MAX} value={text}
        onChange={(event) => { const next = event.target.value; onChange((item) => ({ ...item, text: { ...item.text, [lang]: next } })); }}
      />
      {added && editable ? <button type="button" className="am-add am-remove" data-command="admin.ticket.view" onClick={onRemove}>{say("remove")}</button> : null}
    </div>
  );
}

/** A number and "min" or "h". What is typed stays as typed (60 min does not jump to 1 h) as long as it means the value. */
function TimeField({ of, limits, minutes, readOnly, onChange }: { of: string; limits: Limits; minutes: number | null | undefined; readOnly?: boolean; onChange: (minutes: number | null) => void }) {
  const [typed, setTyped] = useState<Time>(() => timeOf(minutes));
  const shown = minutesOf(typed, limits) === (minutes ?? null) ? typed : timeOf(minutes);
  if (readOnly) return <span className="am-time">{shown.amount} {say(shown.unit === "h" ? "hours" : "minutes")}</span>;
  const change = (next: Time) => {
    setTyped(next);
    onChange(minutesOf(next, limits));
  };
  return (
    <span className="am-time">
      <input type="text" inputMode="numeric" maxLength={5} aria-label={`${say("time")}: ${of}`} aria-invalid={!minutes} value={shown.amount} onChange={(event) => change({ ...shown, amount: event.target.value })} />
      <select aria-label={`${say("unit")}: ${of}`} value={shown.unit} onChange={(event) => change({ ...shown, unit: event.target.value as Unit })}>
        <option value="min">{say("minutes")}</option>
        <option value="h">{say("hours")}</option>
      </select>
    </span>
  );
}

function FreeAfter({ minutes, locked, onChange }: { minutes: number | null; locked: boolean; onChange: (minutes: number | null) => void }) {
  const preset = minutes !== null && FREE_AFTER_PRESETS.includes(minutes);
  const [own, setOwn] = useState(false);
  const showOwn = own || !preset;
  return (
    <div className="am-box am-free" role="group" aria-label={say("free")} data-testid="free-after">
      <div className="am-box-head">
        <span><b>{say("free")}</b><small>{say("freeHelp")}{locked ? ` ${say("freeLocked")}` : ""}</small></span>
        <span className="am-box-tools">
          {locked ? <span className="am-time" data-testid="free-after-locked">{timeText(minutes)}</span> : (
            <>
              <select aria-label={say("free")} value={showOwn ? "own" : String(minutes)} onChange={(event) => { const next = event.target.value; setOwn(next === "own"); if (next !== "own") onChange(Number(next)); }}>
                {FREE_AFTER_PRESETS.map((item) => <option key={item} value={item}>{timeText(item)}</option>)}
                <option value="own">{say("own")}</option>
              </select>
              {showOwn ? <TimeField of={say("free")} limits={FREE_LIMITS} minutes={minutes} onChange={onChange} /> : null}
            </>
          )}
        </span>
      </div>
    </div>
  );
}
