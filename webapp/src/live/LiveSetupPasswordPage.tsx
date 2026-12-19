import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { tr } from "../i18n";
import { SignInLanguageGlobe } from "../i18n/SignInLanguageGlobe";
import { errorText } from "./format";
import { ApiError } from "../api/httpClient";
import { useLiveSession } from "./LiveSessionContext";
import { TotpEnrolFlow } from "./LiveTwoFactor";
import { enrolStartOf, enrolTokenOf } from "./twoFactor";
import type { AdminSession } from "./types";

/** The token from the setup link's fragment (#token=…): a fragment never reaches a web server's logs. */
export function setupTokenFrom(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  return token && token.length >= 16 ? token : null;
}

/**
 * The first password (contract §9): the link `npm run admin -- create` prints opens this page; the server answers
 * the chosen password with a session, so the admin lands in the panel signed in.
 */
export function LiveSetupPasswordPage() {
  const live = useLiveSession();
  const navigate = useNavigate();
  const [token] = useState(() => setupTokenFrom(window.location.hash));
  const [who, setWho] = useState<{ email: string; name: string } | null>(null);
  const [linkError, setLinkError] = useState<string | null>(token ? null : tr("This link is not valid any more. Ask for a new one."));
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enrolToken, setEnrolToken] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const enrolled = useRef<AdminSession | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    let gone = false;
    live.client.checkSetupLink(token).then(
      (link) => { if (!gone) setWho({ email: link.email, name: link.name }); },
      () => { if (!gone) setLinkError(tr("This link is not valid any more. Ask for a new one.")); },
    );
    return () => { gone = true; };
  }, [live.client, token]);

  return (
    passwordSaved ? (
      <main className="login-screen">
        <div className="login-card" data-testid="password-saved-code-next">
          <p className="crumb">Movera Admin</p>
          <p role="status">{tr("Password saved. Sign in with it and the code from your authenticator app.")}</p>
          <button type="button" className="primary-btn" data-command="admin.server.signIn" onClick={() => navigate("/", { replace: true })}>{tr("Sign in")}</button>
        </div>
      </main>
    ) : enrolToken ? (
      <main className="login-screen">
        <div className="login-card">
          <p className="crumb">Movera Admin</p>
          <p>{tr("Two-step sign-in is required for every admin. Set it up now to continue.")}</p>
          <TotpEnrolFlow
            start={async () => enrolStartOf(await live.client.enrolStartWithToken(enrolToken))}
            confirm={async (first) => {
              const done = await live.client.enrolConfirmWithToken(enrolToken, first);
              enrolled.current = done.session;
              return done.recoveryCodes;
            }}
            onDone={() => {
              if (enrolled.current) live.client.adoptSession(enrolled.current);
              navigate("/", { replace: true });
            }}
          />
        </div>
      </main>
    ) : (
    <main className="login-screen">
      <form
        className="login-card"
        onSubmit={(event) => {
          event.preventDefault();
          if (!token || busy) return;
          if (password !== repeat) {
            setError(tr("The two passwords differ."));
            return;
          }
          setBusy(true);
          setError(null);
          live.client.setupPassword(token, password).then(
            () => {
              window.history.replaceState(null, "", window.location.pathname);
              navigate("/", { replace: true });
            },
            (caught: unknown) => {
              // v0.18.226 (adminTwoFactor.newAdmin): the password is saved; two-step sign-in is required, so the
              // set-up comes before any session (the enrol token stays in memory only).
              const enrol = enrolTokenOf(caught);
              if (enrol) {
                window.history.replaceState(null, "", window.location.pathname);
                setEnrolToken(enrol);
              } else if (caught instanceof ApiError && caught.reason === "totp_required") {
                // Fable F1: two-step sign-in is set up: the password is saved, no session opened; sign in with the code.
                window.history.replaceState(null, "", window.location.pathname);
                setPasswordSaved(true);
              } else {
                setError(errorText(caught));
              }
              setBusy(false);
            },
          );
        }}
      >
        <div className="login-top">
          <p className="crumb">Movera Admin</p>
          <SignInLanguageGlobe />
        </div>
        <h1>{tr("Choose your password")}</h1>
        {linkError ? (
          <p className="state-line" role="alert">{linkError}</p>
        ) : who === null ? (
          <p className="state-line">{tr("Checking the link.")}</p>
        ) : (
          <>
            <p>{tr("For {0} ({1}). At least 10 characters.", [who.name, who.email])}</p>
            <label>
              {tr("Password")}
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength={10} required />
            </label>
            <label>
              {tr("Repeat the password")}
              <input type="password" value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" minLength={10} required />
            </label>
            {error ? <p className="state-line" role="alert">{error}</p> : null}
            <button className="primary-btn" type="submit" data-command="admin.server.setupPassword" disabled={busy}>
              {busy ? tr("Saving.") : tr("Save password")}
            </button>
          </>
        )}
      </form>
    </main>
    )
  );
}
