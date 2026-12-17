/**
 * Rendered markup for the markup snapshots, without the parts that change
 * without changing the page: Vue's placeholder comments, attribute order,
 * value attributes and spacing inside class lists.
 */

/** Attributes in name order, and no value attribute on form controls. */
function normalizeAttributes(root: Element): void {
  for (const element of [root, ...root.querySelectorAll("*")]) {
    // A control's value is a property; the attribute only holds its initial
    // value. The behaviour scenarios check values.
    if (element.tagName === "INPUT" || element.tagName === "SELECT") element.removeAttribute("value");
    const attributes = [...element.attributes].map(({ name, value }) => [name, value] as const);
    attributes.forEach(([name]) => element.removeAttribute(name));
    attributes.sort(([a], [b]) => a.localeCompare(b)).forEach(([name, value]) => element.setAttribute(name, value));
  }
}

/** Vue's <!--v-if--> and fragment placeholders, removed until none is left. */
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
