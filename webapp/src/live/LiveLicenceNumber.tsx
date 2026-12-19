import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { tr } from "../i18n";
import { Field } from "../fleet/ui";
import { useLiveSession, useLiveSessionMaybe } from "./LiveSessionContext";
import { LicenceNumberDialog } from "./LicenceNumberDialog";

/**
 * v0.18.226 (contract.json#documentNumbers.read / adminEdit): a company's licence number with Add / Edit (a reason,
 * drivers.activate), for the onboarding company card and the fleet owner page. Live builds only; all of it lives here so
 * those pages carry one line each.
 */
export function LiveLicenceNumber({ fleetId, value, layout }: { fleetId: string | undefined; value: string | undefined; layout: "line" | "field" }) {
  const live = useLiveSessionMaybe();
  if (!live || !fleetId) return null;
  return <LicenceNumber fleetId={fleetId} value={value} layout={layout} />;
}

function LicenceNumber({ fleetId, value, layout }: { fleetId: string; value: string | undefined; layout: "line" | "field" }) {
  const { can } = useLiveSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const edit = can("drivers.activate") ? (
    <>{" · "}<button data-command="admin.server.licenceNumber" type="button" className="link-action" onClick={() => setOpen(true)}>{value ? tr("Edit licence number") : tr("Add licence number")}</button></>
  ) : null;
  const dialog = (
    <LicenceNumberDialog
      open={open}
      fleetId={fleetId}
      current={value}
      onClose={() => setOpen(false)}
      onSaved={() => {
        void queryClient.invalidateQueries({ queryKey: ["live", "fleet", fleetId] });
        void queryClient.invalidateQueries({ queryKey: ["records"] });
        void queryClient.invalidateQueries({ queryKey: ["live", "documentNumbers"] });
      }}
    />
  );
  if (layout === "field") {
    return (
      <>
        <Field label={tr("Licence number")}><span data-testid="owner-licence-number">{value ?? tr("No licence number yet")}</span>{edit}</Field>
        {dialog}
      </>
    );
  }
  return (
    <p className="fd-sub" data-testid="company-licence-number">
      <strong>{value ? tr("Licence number {0}", [value]) : tr("No licence number yet")}</strong>{edit}
      {dialog}
    </p>
  );
}
