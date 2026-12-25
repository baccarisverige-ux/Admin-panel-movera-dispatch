import { ApiError } from "../api/httpClient.ts";

/**
 * R4 + R5: a document or bank review refused because the driver sent a new file after the admin opened the old one:
 * 409 version_mismatch whose projection is the document as it is now (it carries documentId). Every other
 * version_mismatch carries another record, or none, and is not this.
 */
export function isNewFile(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409 || error.code !== "version_mismatch") return false;
  const documentId = (error.projection as { documentId?: unknown } | null | undefined)?.documentId;
  return typeof documentId === "string" && documentId !== "";
}
