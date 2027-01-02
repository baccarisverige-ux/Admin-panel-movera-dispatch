import { clearWorkingDraft } from "../dispatch/workingDraft";
import { clearAnswerDrafts } from "../support/chatDock/answerDrafts";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SessionContext, type SessionValue } from "../auth/SessionContext";
import type { Agent } from "../auth/permissions";
import { adminCan, agentFromAdmin, liveBaseUrl, signInErrorText } from "./format";
import { createLiveClient, idleExpired, type LiveClient } from "./session";
import { enrolTokenOf, twoFactorErrorText } from "./twoFactor";
import { ApiError } from "../api/httpClient";
import type { AdminMe } from "./types";
import { adminTrace, type TraceSwitchState } from "../errors/adminTrace";
import { setSentryAdmin } from "../errors/sentry";

export type LiveSessionValue = {
  admin: AdminMe | null;
  client: LiveClient;
  error: string | null;
  busy: boolean;
  signIn: (email: string, password: string, second?: { totpCode?: string; recoveryCode?: string }) => Promise<AdminMe | null>;
  /**
   * v0.18.226 (contract.json#adminTwoFactor.signIn): the second step the server asked for after a right password —
   * "code" (enter the authenticator code or a recovery code) or "enrol" (forced set-up, with the in-memory enrol token).
   */
  twoStep: { kind: "code" } | { kind: "enrol"; token: string } | null;
  cancelTwoStep: () => void;
  /** After a sign-in with a recovery code: how many are left (the shell shows it once). */
  recoveryCodesLeft: number | null;
  clearRecoveryCodesLeft: () => void;
  signOut: () => void;
  /** The server's expanded permission list decides, never the panel's role tables. */
  can: (permission: string) => boolean;
  /**
   * Owner G1-D2: why the admin is on the sign-in page without having pressed Sign out — "idle" after
   * idleTimeoutSeconds without use, "ended" when the server ended the session. null after the admin's own Sign out.
   */
  signedOut: "idle" | "ended" | null;
};

const LiveSessionContext = createContext<LiveSessionValue | null>(null);

/**
 * The live session (api.kind === "http"): holds the server's AdminMe, signs in and out through /admin/auth/*, signs
 * out after idleTimeoutSeconds without use, and also provides the legacy SessionContext with an Agent built from
 * AdminMe so the shell, the menu and the language picker keep working unchanged.
 */
export function LiveSessionProvider({ children, baseUrl = liveBaseUrl(import.meta.env.VITE_ADMIN_API) }: { children: ReactNode; baseUrl?: string }) {
  const queryClient = useQueryClient();
  const signedOutBy = useRef<((reason: "refresh_failed" | "sign_out") => void) | null>(null);
  const [client] = useState(() => createLiveClient({ baseUrl, onSignedOut: (reason) => signedOutBy.current?.(reason) }));
  // ORDER 29: what the pages hold belongs to one sign-in and ends with it (session.ts `bound`).
  const [page, setPage] = useState(() => client.bound());
  const [admin, setAdmin] = useState<AdminMe | null>(() => client.admin());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signedOut, setSignedOut] = useState<"idle" | "ended" | null>(null);
  const [twoStep, setTwoStep] = useState<LiveSessionValue["twoStep"]>(null);
  const [recoveryCodesLeft, setRecoveryCodesLeft] = useState<number | null>(null);
  const idleSignOut = useRef(false);
  // In live mode "agents" is the signed-in admin alone, built from the server's AdminMe.
  const [agents, setAgentsState] = useState<Agent[]>(() => (admin ? [agentFromAdmin(admin)] : []));
  const lastActivity = useRef(Date.now());

  useEffect(() => client.subscribe((state) => {
    setPage(client.bound());
    setAdmin(state?.admin ?? null);
    // The server's AdminMe decides, the language too (contract v0.16.1: PATCH /admin/auth/me saves it there).
    setAgentsState(state ? [agentFromAdmin(state.admin)] : []);
  }), [client]);

  // v0.18.193 (contract.json#diagnosticTrace.admin_panel): the panel's bug log goes with the signed-in admin's token;
  // the switch (global, admin panel, this admin) is read at sign-in and every 30 min. Signed out: nothing leaves the tab.
  // v0.18.196 (contract.json#sentry): Sentry gets the admin's internal id only (never the name or e-mail).
  useEffect(() => setSentryAdmin(admin?.adminId ?? null), [admin]);

  useEffect(() => {
    if (!admin) {
      adminTrace.sender = null;
      return;
    }
    adminTrace.sender = (body) => page.fetch("/telemetry/traces", { method: "POST", body: JSON.stringify(body) });
    const read = () => page.json<TraceSwitchState>("/telemetry/trace-switch").then((s) => adminTrace.applySwitch(s), () => undefined);
    void read();
    void adminTrace.flush();
    const timer = window.setInterval(read, 30 * 60_000);
    return () => window.clearInterval(timer);
  }, [admin, page]);

  useEffect(() => {
    signedOutBy.current = (reason) => {
      queryClient.clear();
      // Checker fix (PR #200): any sign-out (own, idle, ended by the server) drops the unpublished Dispatch edits.
      clearWorkingDraft({ signOut: true });
      clearAnswerDrafts();
      setError(null);
      setSignedOut(reason === "refresh_failed" ? "ended" : idleSignOut.current ? "idle" : null);
      idleSignOut.current = false;
    };
  }, [queryClient]);

  // Idle sign-out after idleTimeoutSeconds without a pointer or key event (contract §9: default 900 s).
  useEffect(() => {
    if (!admin) return;
    const mark = () => { lastActivity.current = Date.now(); };
    mark();
    const events = ["pointerdown", "keydown"] as const;
    events.forEach((name) => window.addEventListener(name, mark));
    const timer = window.setInterval(() => {
      if (idleExpired(lastActivity.current, Date.now(), admin.idleTimeoutSeconds)) {
        idleSignOut.current = true;
        void client.signOut();
      }
    }, 15_000);
    return () => {
      events.forEach((name) => window.removeEventListener(name, mark));
      window.clearInterval(timer);
    };
  }, [admin, client]);

  const signIn = useCallback(async (email: string, password: string, second?: { totpCode?: string; recoveryCode?: string }) => {
    setBusy(true);
    setError(null);
    setSignedOut(null);
    try {
      const me = await client.signIn(email, password, second);
      lastActivity.current = Date.now();
      setTwoStep(null);
      setRecoveryCodesLeft(typeof me.recoveryCodesLeft === "number" ? me.recoveryCodesLeft : null);
      return me;
    } catch (caught) {
      // v0.18.226: the server asks for the second step (no error text for the first ask), or for the forced set-up.
      const token = enrolTokenOf(caught);
      if (token) {
        setTwoStep({ kind: "enrol", token });
      } else if (caught instanceof ApiError && caught.reason === "totp_required") {
        setTwoStep({ kind: "code" });
        if (second) setError(twoFactorErrorText(caught));
      } else {
        setError(twoFactorErrorText(caught) ?? signInErrorText(caught));
      }
      return null;
    } finally {
      setBusy(false);
    }
  }, [client]);
  const cancelTwoStep = useCallback(() => {
    setTwoStep(null);
    setError(null);
  }, []);
  const clearRecoveryCodesLeft = useCallback(() => setRecoveryCodesLeft(null), []);

  const signOut = useCallback(() => { clearWorkingDraft({ signOut: true }); clearAnswerDrafts(); void client.signOut(); }, [client]);

  const live = useMemo<LiveSessionValue>(() => ({
    admin,
    client: page,
    error,
    busy,
    signIn,
    signOut,
    can: (permission) => adminCan(admin, permission),
    signedOut,
    twoStep,
    cancelTwoStep,
    recoveryCodesLeft,
    clearRecoveryCodesLeft,
  }), [admin, page, error, busy, signIn, signOut, signedOut, twoStep, cancelTwoStep, recoveryCodesLeft, clearRecoveryCodesLeft]);

  const agent = agents[0] ?? null;
  const legacy = useMemo<SessionValue>(() => ({
    agent,
    agents,
    error,
    // The live sign-in is asynchronous and lives in useLiveSession().signIn; the legacy form is not shown in live mode.
    signInWith: () => null,
    signOut,
    setAgents: (next) => setAgentsState(next),
  }), [agent, agents, error, signOut]);

  return (
    <LiveSessionContext.Provider value={live}>
      <SessionContext.Provider value={legacy}>{children}</SessionContext.Provider>
    </LiveSessionContext.Provider>
  );
}

export function useLiveSession(): LiveSessionValue {
  const value = useContext(LiveSessionContext);
  if (!value) throw new Error("Live session is missing.");
  return value;
}

/** The live session when the app runs against the server, null in demo mode. */
export function useLiveSessionMaybe(): LiveSessionValue | null {
  return useContext(LiveSessionContext);
}
