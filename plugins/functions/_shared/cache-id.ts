// Convert a UUID into a valid SQL/DuckDB identifier:
//   * hyphens -> underscores
//   * leading digit -> underscore prefix
export function sanitizeIdForCacheId(id: string): string {
  const cleaned = id.replace(/-/g, "_");
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}
