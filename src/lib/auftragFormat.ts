export function isVideoFormat(format: string | null | undefined): boolean {
  return (format ?? "").trim().toLowerCase() === "video";
}

export function normalizeProjectName(name: string | null | undefined): string {
  return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function isSameProjectName(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = normalizeProjectName(left);
  const b = normalizeProjectName(right);
  return a !== "" && a === b;
}

export function isProjectVideoIdentity(
  _docType: string | null | undefined,
  format: string | null | undefined,
  video?: boolean | null,
): boolean {
  return isVideoFormat(format) || video === true;
}
