import MarkdownIt from 'markdown-it';

const TASK_MARKER = /^\[([ xX])\](?:\s+|$)/;

function taskLists(md: MarkdownIt): void {
  md.core.ruler.push('task_lists', (state) => {
    state.tokens.forEach((token, index) => {
      const item = state.tokens[index - 2];
      const text = token.children?.[0];
      if (token.type !== 'inline' || item?.type !== 'list_item_open') return;
      if (text?.type !== 'text') return;

      const marker = TASK_MARKER.exec(text.content);
      if (!marker) return;

      text.content = text.content.slice(marker[0].length);
      const checkbox = new state.Token('task_checkbox', 'input', 0);
      checkbox.attrSet('type', 'checkbox');
      checkbox.attrSet('disabled', '');
      if (marker[1] !== ' ') checkbox.attrSet('checked', '');
      token.children!.unshift(checkbox);
      item.attrJoin('class', 'dq-task');
    });
  });
}

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true }).use(taskLists);
markdown.linkify.set({ fuzzyLink: false });

export function renderMarkdown(source: string): string {
  return markdown.render(source);
}
