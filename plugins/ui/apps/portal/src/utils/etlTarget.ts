/** Map bookmarks from both embedded editors to same-origin paths. */
export function etlTarget({ pathname, search, hash }: Pick<Location, "pathname" | "search" | "hash">) {
  const admin = /^\/systemadmin\/etl(?:\/|$)/.test(pathname);
  const suffix = pathname.replace(/^\/(?:systemadmin\/etl|etl(?:\/etl)?)(?=\/|$)/, "");
  const path = !admin && /^\/(flow|concepts|account)(?:\/|$)/.test(suffix) ? suffix : "/flow" + suffix;
  const query = new URLSearchParams(search);
  if (admin) query.set("source", "admin");
  return "/etl" + path + (query.size ? "?" + query.toString() : "") + hash;
}
