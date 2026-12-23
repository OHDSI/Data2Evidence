/**
 * Whether a file matches an `accept` string, using the same rules as the
 * browser's file picker: a comma-separated list of extensions (".csv"),
 * MIME types ("text/csv") or MIME wildcards ("text/*").
 *
 * The picker applies `accept` on its own, but dropped files bypass it, so
 * FileUpload checks both paths with this one rule.
 */
export function fileMatchesAccept(file: Pick<File, "name" | "type">, accept?: string): boolean {
  const tokens = (accept ?? "")
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();

  return tokens.some((token) => {
    if (token.startsWith(".")) return name.endsWith(token);
    if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
    return type === token;
  });
}
