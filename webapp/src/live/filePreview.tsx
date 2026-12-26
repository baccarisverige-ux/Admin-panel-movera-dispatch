import { tr } from "../i18n";
import type { LiveClient } from "./session";
import { viewableMediaType } from "./format";
import { ErrorLine } from "./ui";

/** An uploaded file on the screen: fetched with the bearer token into a blob URL (the token never goes in a URL). */
export type FileView = { url: string | null; mediaType: string; error: unknown; loading: boolean };
export const LOADING_FILE: FileView = { url: null, mediaType: "", error: null, loading: true };

export async function loadFile(client: LiveClient, documentId: string): Promise<FileView> {
  try {
    const { blob, mediaType } = await client.blob(`/admin/documents/${encodeURIComponent(documentId)}/file`);
    return { url: URL.createObjectURL(blob), mediaType: mediaType || blob.type, error: null, loading: false };
  } catch (error) {
    return { url: null, mediaType: "", error, loading: false };
  }
}

/** One file in the window: a picture, a PDF, or a download link for anything else. */
export function FilePreview({ view, name, type }: { view: FileView; name: string; type: string }) {
  if (view.loading) return <p className="state-line">{tr("Loading the file.")}</p>;
  if (view.error) return <ErrorLine error={view.error} />;
  if (!view.url) return null;
  const kind = viewableMediaType(view.mediaType);
  if (kind === "image") return <img className="live-file" src={view.url} alt={name} />;
  if (kind === "pdf") return <iframe className="live-file live-pdf" src={view.url} title={name} />;
  return (
    <p className="state-line">
      {tr("This file type cannot be shown here.")}{" "}
      <a className="link-action" href={view.url} download={type}>{tr("Download")}</a>
    </p>
  );
}
