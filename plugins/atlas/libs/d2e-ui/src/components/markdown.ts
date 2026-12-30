import MarkdownIt from "markdown-it";

export type D2eMarkdownSize = "small" | "medium" | "large";

const TASK_MARKER = /^\[([ xX])\](?:\s+|$)/;

function taskLists(md: MarkdownIt): void {
  md.core.ruler.push("task_lists", (state) => {
    state.tokens.forEach((token, index) => {
      const item = state.tokens[index - 2];
      const text = token.children?.[0];
      if (token.type !== "inline" || item?.type !== "list_item_open") return;
      if (text?.type !== "text") return;

      const marker = TASK_MARKER.exec(text.content);
      if (!marker) return;

      text.content = text.content.slice(marker[0].length);
      const checkbox = new state.Token("task_checkbox", "input", 0);
      checkbox.attrSet("type", "checkbox");
      checkbox.attrSet("disabled", "");
      if (marker[1] !== " ") checkbox.attrSet("checked", "");
      token.children!.unshift(checkbox);
      item.attrJoin("class", "d2e-markdown__task");
    });
  });
}

function createRenderer(breaks: boolean): MarkdownIt {
  const md = new MarkdownIt({ html: false, linkify: true, breaks }).use(
    taskLists,
  );
  md.linkify.set({ fuzzyLink: false });
  return md;
}

const renderers = new Map<boolean, MarkdownIt>();

export function renderMarkdown(source: string, breaks = true): string {
  let renderer = renderers.get(breaks);
  if (!renderer) {
    renderer = createRenderer(breaks);
    renderers.set(breaks, renderer);
  }
  return renderer.render(source);
}
