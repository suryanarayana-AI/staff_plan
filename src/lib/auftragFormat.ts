export function isVideoFormat(format: string | null | undefined): boolean {
  return (format ?? "").trim().toLowerCase() === "video";
}
