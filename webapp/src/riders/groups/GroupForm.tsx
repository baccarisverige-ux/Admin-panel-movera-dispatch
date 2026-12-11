import { useEffect, useMemo, useRef, useState } from "react";
import { tr } from "../../i18n/core.ts";
import { currentLanguage } from "../../i18n";
import { useLiveZoneList } from "../../live/LiveZones";
import { zoneName, type ServerZone } from "../../zones/live";
import { groupErrorText, groupPath, heldLines, parseGroup, parsePreview, previewPath, RIDER_GROUPS_PATH, type GroupPreview, type RiderGroup } from "./api/riderGroups.ts";
import type { DemoZone, GroupsHttp } from "./api/riderGroupsDemo.ts";
import { bodyOf, formOf, GroupFormView, type FormState } from "./GroupFormView";

/**
 * v0.18.210 (contract.json#riderGroups; mockup riders-groups-new-v4.png): New / Edit rider group. Group name, City,
 * "Who is in (all must be true)" with one row per rule, "+ Add rule" (the menu of riders-groups-filters.png by RIDES /
 * MONEY / ACTIVITY / QUALITY / PLACE / APP; no age, gender or private data), Max riders + When full: wait list, the
 * live preview from the server (POST /admin/rider-groups/preview), Save. No promotion and no dates on a group.
 */

const zoneLabelOf = (zone: ServerZone) => zoneName(zone.names, currentLanguage());

/** The form: the country's zones, the live preview (debounced), Save (live: the server; demo: in memory, demoZones). */
export function GroupForm({ country, group, http, demoZones, onClose }: { country: string; group: RiderGroup | null; http: GroupsHttp; demoZones?: readonly DemoZone[]; onClose: (notice: string) => void }) {
  const client = http;
  const zoneList = useLiveZoneList();
  const zones = useMemo(() => demoZones ? [...demoZones] : (zoneList ?? []).filter((z) => z.country === country && z.kind === "operating").map((z) => ({ zoneId: z.zoneId, label: zoneLabelOf(z), currency: z.currency })), [demoZones, zoneList, country]);
  const currency = zones[0]?.currency ?? (country === "SE" ? "SEK" : country === "TN" ? "TND" : "EUR");
  const [form, setForm] = useState<FormState>(() => formOf(group));
  const [menuOpen, setMenuOpen] = useState(false);
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [previewNote, setPreviewNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const [held, setHeld] = useState<string[]>([]);

  // v0.18.213: the group's own read (GET /admin/rider-groups/{groupId}) carries heldByPromotions; the list does not.
  useEffect(() => {
    if (!group) return;
    let alive = true;
    client.json(groupPath(group.groupId)).then((answer) => { if (alive) setHeld(heldLines(parseGroup(answer)?.heldByPromotions)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [group, client]);

  // The live "N riders match": asked 700 ms after the last change, only for a complete form (5 a minute per admin).
  useEffect(() => {
    const made = bodyOf({ ...form, name: form.name || "preview" }, country);
    if ("error" in made) { setPreviewNote(made.error); return; }
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      client.post(previewPath, { country, rules: made.body.rules, maxRiders: made.body.maxRiders })
        .then((answer) => { if (mine === seq.current) { setPreview(parsePreview(answer)); setPreviewNote(""); } })
        .catch((failure: unknown) => { if (mine === seq.current) setPreviewNote(groupErrorText(failure)); });
    }, 700);
    return () => clearTimeout(timer);
  }, [form, country, client]);

  async function save() {
    const made = bodyOf(form, country);
    if ("error" in made) { setError(made.error); return; }
    setBusy(true);
    setError("");
    try {
      if (group) await client.put(groupPath(group.groupId), { expectedVersion: group.version, name: made.body.name, rules: made.body.rules, maxRiders: made.body.maxRiders });
      else await client.post(RIDER_GROUPS_PATH, made.body);
      onClose(tr("Group saved. The numbers change after the recount."));
    } catch (failure) {
      setError(groupErrorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return <GroupFormView form={form} zones={zones} currency={currency} preview={preview} previewNote={previewNote} menuOpen={menuOpen} error={error} busy={busy} isNew={group === null} held={held}
    onChange={setForm} onMenu={setMenuOpen} onSave={() => void save()} onCancel={() => onClose("")} />;
}
