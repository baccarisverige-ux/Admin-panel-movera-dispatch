import { withMinVersion, type MinVersionFields } from "../config/appUpdateMin.ts";
import { changeOf, writeChange, type AppDoc } from "./appDocs.ts";
import { savePublish, SettingsChanged, standardMoved, type ConfigHttp, type Published } from "./configDocs.ts";

/**
 * Settings › Minimum app version: only appUpdate of the PUBLISHED document changes. An app document may hold other saved
 * settings nobody published yet: like every other change of it (appDocs.ts) this one is refused then, never sent along.
 */
export async function saveMinVersion(http: ConfigHttp, doc: AppDoc, id: string, copy: Published | null, fields: MinVersionFields, note?: string): Promise<void> {
  // Nothing published for the scope, or a server that does not say what is live: the document as it was read.
  if (!copy || (!copy.usesStandard && !copy.liveDocument)) return void (await savePublish(http, doc, id, copy, withMinVersion(copy?.document ?? { zoneId: id }, fields), note));
  if (await standardMoved(http, doc, id, copy)) throw new SettingsChanged();
  const change = changeOf(doc, id, { current: { ...copy, document: copy.leftover ?? copy.document }, live: copy.document }, (document) => withMinVersion(document, fields));
  if (change) await writeChange(http, change, note);
}
