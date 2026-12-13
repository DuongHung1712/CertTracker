/** Longest signature we check (WebP needs bytes 0–11). */
export const EVIDENCE_SNIFF_BYTES = 16;
export const MAX_EVIDENCE_BYTES = 4 * 1024 * 1024;
export const EVIDENCE_TOO_LARGE_MESSAGE = "That file is larger than 4 MB. Compress it or choose a smaller file, then try again.";
export const EVIDENCE_EMPTY_MESSAGE = "That file is empty. Choose another file.";
export const EVIDENCE_WRONG_TYPE_MESSAGE = "Only PDF, JPG, PNG or WebP files are accepted.";
export const EVIDENCE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";

export type EvidenceMime = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

const EXTENSION: Record<EvidenceMime, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((byte, i) => bytes[offset + i] === byte);

/** Decide the type from the file's first bytes. `File.type` is whatever the browser (or an attacker) says. */
export function sniffEvidenceType(bytes: Uint8Array): EvidenceMime | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** The user's file name is deliberately not part of the key: no sanitising, no traversal, no collisions. */
export function evidencePath(memberId: string, recordId: string, mime: EvidenceMime, now: number): string {
  return `${memberId}/${recordId}/${now}.${EXTENSION[mime]}`;
}

/** True only when `path` lives directly under `${memberId}/${recordId}/` with no traversal segments. */
export function isOwnEvidencePath(
  memberId: string | null | undefined,
  recordId: string | null | undefined,
  path: string | null | undefined,
): path is string {
  if (!memberId || !recordId || !path) return false;
  const prefix = `${memberId}/${recordId}/`;
  if (!path.startsWith(prefix)) return false;
  const filename = path.slice(prefix.length);
  return filename.length > 0 && !filename.includes("/") && !filename.includes("\\") && filename !== "." && filename !== "..";
}
