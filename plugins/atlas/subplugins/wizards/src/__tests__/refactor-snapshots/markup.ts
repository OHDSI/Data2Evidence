function normalizeAttributes(root: Element): void {
  for (const element of [root, ...root.querySelectorAll("*")]) {
    if (element.tagName === "INPUT" || element.tagName === "SELECT") element.removeAttribute("value");
    const attributes = [...element.attributes].map(({ name, value }) => [name, value] as const);
    attributes.forEach(([name]) => element.removeAttribute(name));
    attributes.sort(([a], [b]) => a.localeCompare(b)).forEach(([name, value]) => element.setAttribute(name, value));
  }
}

function removeComments(html: string): string {
  let previous: string;
  do {
    previous = html;
    html = html.replace(/<!--[\s\S]*?-->/g, "");
  } while (html !== previous);
  return html;
}

export function markup(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  normalizeAttributes(copy);
  return removeComments(copy.innerHTML).replace(
    /class="\s*([^"]*?)\s*"/g,
    (_match, classes: string) => `class="${classes.replace(/\s+/g, " ")}"`,
  );
}
