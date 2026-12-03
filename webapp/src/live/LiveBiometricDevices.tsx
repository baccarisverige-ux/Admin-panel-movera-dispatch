import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ScanFace } from "lucide-react";
import { ApiError } from "../api/httpClient";
import { CommandButton } from "../ui/CommandButton";
import { tr, uiLocale } from "../i18n/core";
import { shortDateTime } from "./format";
import { useLiveSession } from "./LiveSessionContext";
import { ErrorLine } from "./ui";
import { BIOMETRIC_PERMISSIONS, biometricDevicesPath, biometricLine, biometricRevokeDetails, type AdminBiometricDevice } from "./biometricDevices.ts";

/**
 * Contract v0.18.189 (contract.json#biometricSignIn.admin; owner 2026-11-29 "Build now"): the Face ID card on the rider and
 * driver page. The phones that sign in with Face ID / Touch ID / fingerprint (platform, method, turned on, last used,
 * last SMS; never the key), each with Revoke, and Revoke all, with the reason in the confirm step (kept in the audit).
 * GET /admin/{riders|drivers}/{id}/biometric-devices (riders.read / drivers.read); revoke is
 * admin.rider.biometricRevoke / admin.driver.biometricRevoke (riders.block / drivers.activate), as Sessions.
 */
export function LiveBiometricDevices({ kind, id }: { kind: "rider" | "driver"; id: string }) {
  const { client, can } = useLiveSession();
  const rights = BIOMETRIC_PERMISSIONS[kind];
  const [notice, setNotice] = useState("");
  const q = useQuery({ queryKey: ["live", "biometric-devices", kind, id], queryFn: () => client.json<{ items: AdminBiometricDevice[] }>(biometricDevicesPath(kind, id)), enabled: can(rights.read) });
  const canRevoke = can(rights.revoke);
  const items = q.data?.items ?? [];
  const locale = uiLocale();
  const revoked = (text: string) => { setNotice(text); void q.refetch(); };
  return (
    <section className="fd-box" data-testid={`${kind}-biometric-devices`}>
      <h3><ScanFace size={15} aria-hidden="true" /> {tr("Face ID sign-in")}</h3>
      <p className="fine">{tr("Phones that sign in with Face ID, Touch ID or a fingerprint, with no SMS. Revoke one if a phone is lost or shared. Signing a person out also turns Face ID off on their phones.")}</p>
      {!can(rights.read) ? <p className="op-help">{tr("Your role cannot see this.")}</p>
        : q.isLoading ? <p className="state-line">{tr("Loading.")}</p>
        : q.error ? (q.error instanceof ApiError && q.error.status === 403 ? <p className="op-help">{tr("Your role cannot see this.")}</p> : <ErrorLine error={q.error} onRetry={() => void q.refetch()} />)
        : items.length === 0 ? <p className="op-help" data-testid="biometric-none">{tr("Face ID is not on for any phone.")}</p>
        : (
          <ul className="rd-ledger" aria-label={tr("Face ID phones")}>
            {items.map((device) => (
              <li key={device.deviceId} data-testid="biometric-row">
                <b>{biometricLine(device)}</b>
                <span>{tr("Turned on {0}", [shortDateTime(device.createdAt, locale)])} · {device.lastUsedAt ? tr("Last used {0}", [shortDateTime(device.lastUsedAt, locale)]) : tr("Not used yet")} · {tr("Last SMS {0}", [shortDateTime(device.lastSmsAt, locale)])}</span>
                <CommandButton
                  command={rights.command}
                  className="dash-btn small ghost"
                  targetId={id}
                  confirmTarget={false}
                  before={tr("Face ID on")}
                  after={tr("Face ID off")}
                  value={{ deviceId: device.deviceId }}
                  summary={tr("Revoke Face ID on {0}", [biometricLine(device)])}
                  details={biometricRevokeDetails()}
                  disabled={!canRevoke}
                  title={canRevoke ? undefined : tr("Your role cannot do that.")}
                  onDone={() => revoked(tr("Face ID revoked on {0}.", [biometricLine(device)]))}
                >
                  {tr("Revoke")}
                </CommandButton>
              </li>
            ))}
          </ul>
        )}
      {items.length > 0 ? (
        <CommandButton
          command={rights.command}
          className="dash-btn small danger"
          targetId={id}
          confirmTarget={false}
          before={tr("Face ID on {0} phones", [String(items.length)])}
          after={tr("Face ID off")}
          value={{ all: true }}
          summary={tr("Revoke Face ID on every phone ({0})", [String(items.length)])}
          details={biometricRevokeDetails()}
          sure
          disabled={!canRevoke}
          title={canRevoke ? undefined : tr("Your role cannot do that.")}
          onDone={() => revoked(tr("Face ID revoked on every phone."))}
        >
          {tr("Revoke all")}
        </CommandButton>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}
