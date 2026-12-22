import { useMemo } from "react";
import { useLiveSession } from "../../live/LiveSessionContext";
import { AutoMessages } from "./AutoMessages";
import { liveAdapter } from "./liveAdapter";
import type { Country } from "./model";

/** The page in Admin > Support > Settings, with the signed-in admin's rights and the real server. */
export function LiveAutoMessages({ country }: { country: Country }) {
  const { client, admin, can } = useLiveSession();
  const adapter = useMemo(() => liveAdapter(client), [client]);
  if (!admin) return null;
  return <AutoMessages country={country} adapter={adapter} adminId={admin.adminId} editable={can("settings.edit")} isSuper={admin.role === "super"} />;
}
