export function buildBundleQrValue(bundleId: string): string {
  return `BLANKETRUN:BUNDLE:${bundleId}`;
}

export function parseBundleQrValue(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('BLANKETRUN:BUNDLE:')) {
    return trimmed.slice('BLANKETRUN:BUNDLE:'.length).trim() || null;
  }
  return trimmed;
}
