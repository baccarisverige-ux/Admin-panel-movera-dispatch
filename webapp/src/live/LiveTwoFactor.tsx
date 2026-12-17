import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { tr, uiLocale } from "../i18n";
import { useLiveSessionMaybe } from "./LiveSessionContext";
import { shortDateTime } from "./format";
import { errorText } from "./format";
import { ApiError } from "../api/httpClient";
import { codeOf, enrolConfirm, enrolStart, loadTotpState, loadTwoFactorSetting, qrSvgPath, resetTotp, saveTwoFactorSetting, secretGroups, switchCodeOf, twoFactorErrorText, type EnrolStart } from "./twoFactor";

/**
 * v0.18.226 (contract.json#adminTwoFactor.adminScreens): the set-up (QR, secret, first code, then the recovery codes
 * once), Settings › Security (my two-step sign-in; super admin: the switch) and Team's reset of another admin.
 */
const errText = (error: unknown) =>
  error instanceof ApiError && error.reason === "invalid_credentials" ? tr("Wrong password.") : twoFactorErrorText(error) ?? errorText(error);

export function TotpQr({ text, size = 176 }: { text: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={tr("QR code for your authenticator app")} data-testid="totp-qr" style={{ background: "#fff", padding: 8 }}>
      <path d={qrSvgPath(text, size)} fill="#000" />
    </svg>
  );
}

/** The 10 recovery codes, shown ONCE; the admin confirms he saved them. */
export function RecoveryCodesBox({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="fd-box" data-testid="totp-recovery-codes">
      <h3>{tr("Your recovery codes")}</h3>
      <p>{tr("Save these 10 codes somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.")}</p>
      <ol className="rd-owed-trips">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
      <button type="button" className="primary-btn" data-command="admin.server.totpCodesSaved" onClick={onDone}>{tr("I saved my recovery codes")}</button>
    </div>
  );
}

/** Start → QR + secret → first code → recovery codes. `start` / `confirm` go with the enrol token or the session. */
export function TotpEnrolFlow({ start, confirm, onDone, onCancel, askPassword = false }: { start: (password: string) => Promise<EnrolStart | null>; confirm: (code: string) => Promise<string[]>; onDone: (codes: string[]) => void; onCancel?: () => void; askPassword?: boolean }) {
  const [setup, setSetup] = useState<EnrolStart | null>(null);
  // Fable F3: set up through a signed-in session = the password again (the forced set-up just checked it).
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const run = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await work();
    } catch (error) {
      setNotice(errText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  if (codes) return <RecoveryCodesBox codes={codes} onDone={() => onDone(codes)} />;
  return (
    <div className="fd-box" data-testid="totp-enrol">
      <h3><ShieldCheck size={15} aria-hidden="true" /> {tr("Set up two-step sign-in")}</h3>
      {!setup ? (
        <>
          <p>{tr("You need an authenticator app on your phone (for example Google Authenticator, Microsoft Authenticator or 1Password).")}</p>
          {askPassword ? <label className="field"><span>{tr("Password")}</span><input type="password" aria-label={tr("Password")} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label> : null}
          <button type="button" className="primary-btn" data-command="admin.server.totpEnrolStart" disabled={busy || (askPassword && !password)} onClick={() => void run(async () => setSetup(await start(password)))}>{tr("Start")}</button>
        </>
      ) : (
        <>
          <p>{tr("Scan this QR code with your authenticator app, or type the key by hand.")}</p>
          <TotpQr text={setup.otpauthUrl} />
          <p><code data-testid="totp-secret">{secretGroups(setup.secret)}</code></p>
          <label className="field"><span>{tr("6-digit code from the app")}</span><input aria-label={tr("6-digit code from the app")} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button type="button" className="primary-btn" data-command="admin.server.totpEnrolConfirm" disabled={busy || codeOf(code) === null} onClick={() => void run(async () => setCodes(await confirm(codeOf(code)!)))}>{tr("Finish set-up")}</button>
        </>
      )}
      {onCancel ? <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" onClick={onCancel}>{tr("Cancel")}</button> : null}
      {notice ? <p role="alert">{notice}</p> : null}
    </div>
  );
}

/** Settings › Security: my two-step sign-in, and (super admin) "required for every admin". */
export function LiveTwoFactorSecurity() {
  const session = useLiveSessionMaybe();
  const queries = useQueryClient();
  const isSuper = session?.admin?.role === "super";
  const mine = useQuery({ queryKey: ["live", "totp-state"], enabled: Boolean(session), queryFn: () => loadTotpState(session!.client) });
  const setting = useQuery({ queryKey: ["live", "two-factor"], enabled: Boolean(session), queryFn: () => loadTwoFactorSetting(session!.client) });
  const [enrolling, setEnrolling] = useState(false);
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  if (!session) return null;
  const state = mine.data;
  const required = setting.data?.required === true;
  const refresh = () => Promise.all([queries.invalidateQueries({ queryKey: ["live", "totp-state"] }), queries.invalidateQueries({ queryKey: ["live", "two-factor"] })]);
  const toggle = async () => {
    if (!switchCodeOf(code, !required) || busy) return;
    setBusy(true);
    setNotice("");
    try {
      await saveTwoFactorSetting(session.client, !required, code, reason);
      setNotice(!required ? tr("Two-step sign-in is now required for every admin.") : tr("Two-step sign-in is no longer required."));
      setCode("");
      setReason("");
    } catch (error) {
      setNotice(errText(error));
    } finally {
      await refresh();
      setBusy(false);
    }
  };
  return (
    <section className="fd-box" data-testid="two-factor-security">
      <h3><ShieldCheck size={15} aria-hidden="true" /> {tr("Two-step sign-in")}</h3>
      {state ? (
        state.enrolled ? (
          <p data-testid="totp-mine">{tr("Set up on {0}. Recovery codes left: {1}.", [state.enrolledAt ? shortDateTime(state.enrolledAt, uiLocale()) : "—", String(state.recoveryCodesLeft)])}</p>
        ) : enrolling ? (
          <TotpEnrolFlow askPassword start={(pw) => enrolStart(session.client, pw)} confirm={(c) => enrolConfirm(session.client, c)} onDone={() => { setEnrolling(false); void refresh(); }} onCancel={() => setEnrolling(false)} />
        ) : (
          <>
            <p data-testid="totp-mine">{tr("Not set up. Sign-in asks only for your password.")}</p>
            <button type="button" className="primary-btn" data-command="admin.server.totpEnrolStart" onClick={() => setEnrolling(true)}>{tr("Set up two-step sign-in")}</button>
          </>
        )
      ) : null}
      <p data-testid="two-factor-required">{required ? tr("Required for every admin.") : tr("Not required: each admin may set it up.")}</p>
      {isSuper ? (
        state?.enrolled ? (
          <>
            <label className="field"><span>{required ? tr("Your 6-digit code or a recovery code") : tr("Your 6-digit code")}</span><input aria-label={tr("Your 6-digit code")} autoComplete="one-time-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></label>
            {required ? <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label> : null}
            <button type="button" className="dash-btn small" data-command="admin.server.twoFactorRequired" disabled={busy || switchCodeOf(code, !required) === null || (required && reason.trim().length < 3)} onClick={() => void toggle()}>
              {required ? tr("Stop requiring two-step sign-in") : tr("Require two-step sign-in for every admin")}
            </button>
          </>
        ) : (
          <p>{tr("Set up two-step sign-in for your own account first.")}</p>
        )
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}

/** Team: a super admin resets another admin's two-step sign-in (his own code + a reason). */
export function LiveTotpReset({ adminId }: { adminId: string }) {
  const session = useLiveSessionMaybe();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  if (!session || session.admin?.role !== "super" || session.admin.adminId === adminId) return null;
  const reset = async () => {
    const c = codeOf(code);
    if (!c || busy) return;
    setBusy(true);
    setNotice("");
    try {
      await resetTotp(session.client, adminId, c, reason);
      setNotice(tr("Two-step sign-in was reset. They set it up again at their next sign-in."));
      setOpen(false);
      setCode("");
      setReason("");
    } catch (error) {
      setNotice(errText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span data-testid="totp-reset">
      {open ? (
        <>
          <label className="field"><span>{tr("Your 6-digit code")}</span><input aria-label={tr("Your 6-digit code")} inputMode="numeric" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <label className="field"><span>{tr("Reason")}</span><input aria-label={tr("Reason")} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <button type="button" className="dash-btn small" data-command="admin.server.totpReset" disabled={busy || codeOf(code) === null || reason.trim().length < 3} onClick={() => void reset()}>{tr("Reset two-step sign-in")}</button>
          <button type="button" className="dash-btn small ghost" data-command="admin.confirm.cancel" onClick={() => setOpen(false)}>{tr("Cancel")}</button>
        </>
      ) : (
        <button type="button" className="dash-btn small ghost" data-command="admin.server.totpReset" onClick={() => setOpen(true)}>{tr("Reset two-step sign-in")}</button>
      )}
      {notice ? <span role="status"> {notice}</span> : null}
    </span>
  );
}
